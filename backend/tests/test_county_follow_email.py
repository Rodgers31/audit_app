"""County follow route, exact report admission and real loopback SMTP."""

from contextlib import contextmanager
from datetime import datetime, timezone
import os
import smtplib
import socketserver
from threading import Thread
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient
import httpx
import pytest
from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

import supabase_admin
from county_follow_models import CountyFollowEmailDelivery, CountyFollowEmailPreference, CountyFollowPublication
from database import get_db
from models import BudgetLine, Country, Entity, EntityType, IngestionJob, IngestionStatus
from routers.county_follow import router
from seeding.config import SeedingSettings
from seeding.domains.counties_budget.fetcher import convert_county_pdf_records
from seeding.domains.counties_budget.parser import parse_budget_payload
from seeding.domains.counties_budget.publication import capture_publication_date
from seeding.domains.counties_budget.writer import persist_budget_records
from seeding.parse_cache import parse_with_cache
from seeding.pdf_evidence import bind_parse_receipt
from seeding.pdf_parsers import CoBQuarterlyReportParser
from seeding.source_observations import SourceObservationUnavailable
from seeding.types import DomainRunContext
from services import county_follow_consent as consent
from services import county_follow_delivery as outbound
from services.county_follow_publications import accept_publication
from services.receipt_store import LocalReceiptStore
from services.response_receipts import capture_response
from supabase_auth import get_verified_account_id
from tests.test_cob_publication_producer import pdf_bytes

PUB = "2026-10-20"
WATCH_ID = 150_000_012_345
HISTORY = datetime(2026, 10, 1, tzinfo=timezone.utc)


@pytest.fixture
def fixture(monkeypatch):
    raw = os.environ.get("COUNTY_FOLLOW_TEST_PG")
    if not raw:
        pytest.skip("COUNTY_FOLLOW_TEST_PG requires owned loopback PostgreSQL")
    url = make_url(raw)
    if url.host != "127.0.0.1" or url.database != "county_follow_test" or url.username != "county_follow_fixture" or url.query:
        raise RuntimeError("Only the owned county email test database is allowed")
    engine = create_engine(url)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    tables = [CountyFollowEmailPreference.__table__, CountyFollowPublication.__table__, CountyFollowEmailDelivery.__table__]
    try:
        with engine.begin() as connection:
            for table in tables:
                table.create(connection, checkfirst=True)
            connection.execute(text("TRUNCATE countries RESTART IDENTITY CASCADE"))
        with factory.begin() as db:
            country = Country(iso_code="KEN", name="Kenya", currency="KES", timezone="Africa/Nairobi", default_locale="en")
            db.add(country)
            db.flush()
            counties = {name: Entity(country_id=country.id, type=EntityType.COUNTY, canonical_name=name, slug=name.split()[0].lower())
                        for name in ("Nairobi County", "Mombasa County", "Kisumu County")}
            db.add_all(counties.values())
            db.flush()
            ids = {name: county.id for name, county in counties.items()}
        account = uuid4()
        provider = {
            'auth': {'id': str(account), 'email': 'owner@example.com', 'email_confirmed_at': '2024-01-01T00:00:00+00:00'},
            'watch': WATCH_ID,
        }

        def watch(method, resource, *, params):
            assert method == "GET" and resource == "/watchlist_items"
            assert params["user_id"] == f"eq.{account}" and params["item_type"] == "eq.county" and params["limit"] == 2
            if provider['watch'] is None or params["item_id"] != "eq.001":
                return []
            return [{'user_id': str(account), 'id': provider['watch'], 'item_type': 'county', 'item_id': '001'}]

        monkeypatch.setattr(supabase_admin, "_raw_request", watch)
        monkeypatch.setattr(supabase_admin, "_rest_url", lambda resource: resource)
        monkeypatch.setattr(supabase_admin, "get_user", lambda key: provider['auth'])
        monkeypatch.setattr(consent, "_smtp_configured", lambda: True)
        monkeypatch.setattr(consent, "settings", type("Settings", (), {"SECRET_KEY": "owned-county-consent-key"})())
        monkeypatch.setattr(outbound, "settings", type("Settings", (), {"SMTP_FROM": "reports@example.com"})())
        monkeypatch.setenv("COUNTY_FOLLOW_EMAIL_ENABLED", "true")
        monkeypatch.setenv("COUNTY_FOLLOW_EMAIL_LAUNCH_DATE", "2026-10-01")
        api = FastAPI()
        api.include_router(router)

        def dependency():
            with factory() as db:
                yield db

        api.dependency_overrides[get_db] = dependency
        with TestClient(api) as client:
            unauthenticated = client.get("/api/v1/user/county-follow/001/email")
            assert unauthenticated.status_code == 401
            api.dependency_overrides[get_verified_account_id] = lambda: str(account)
            yield factory, client, provider, ids
    finally:
        engine.dispose()


def preference(client, *, enabled, digest=None):
    state = client.get("/api/v1/user/county-follow/001/email").json()
    return client.put("/api/v1/user/county-follow/001/email", json={
        "enabled": enabled, "notice_version": state["notice_version"],
        "notice_digest": state["notice_digest"] if digest is None else digest,
    })


def consent_before_publication(factory, client):
    assert preference(client, enabled=True).json()["state"] == "on"
    with factory.begin() as db:
        db.scalar(select(CountyFollowEmailPreference)).consented_at = HISTORY


def ingest(factory, directory, counties, *, year=2025, published=PUB, amount="0"):
    body = pdf_bytes(actual=amount, label="Publication date: " + published)
    body = body.replace(b"FY2025/26", f"FY{year}/{str(year + 1)[2:]}".encode())
    path = directory / "county.pdf"
    path.write_bytes(body)
    url = f"https://cob.go.ke/owned-county-follow-{year}.pdf"
    settings = SeedingSettings(cache_path=directory / "cache", storage_path=directory / "storage",
                               cob_verified_qualification_enabled=True)
    with factory.begin() as db:
        job = IngestionJob(domain="counties_budget", status=IngestionStatus.RUNNING, dry_run=False,
                           started_at=datetime.now(timezone.utc), meta={"source_mode": "live"}, errors=[])
        db.add(job)
        db.flush()
        receipt = capture_response(httpx.Response(200, content=body,
            headers={"content-type": "application/pdf"}, request=httpx.Request("GET", url)),
            LocalReceiptStore(directory / "receipts"), source_kind="pdf")
        parsed = parse_with_cache(path, cache_dir=settings.cache_path, kind="county-follow-test",
                                  parse_fn=CoBQuarterlyReportParser(path).parse, enabled=False)
        receipt = bind_parse_receipt(receipt, parsed)
        evidence, refusal = capture_publication_date(path, receipt)
        assert evidence and not refusal
        records = parse_budget_payload(convert_county_pdf_records(
            parsed, url, receipt["digest"], receipt=receipt, publication_evidence=evidence,
        ))
        result = persist_budget_records(db, records, settings, DomainRunContext(None, False, job.id))
        assert not result.errors, result.errors
        job.status = IngestionStatus.COMPLETED
        job.finished_at = datetime.now(timezone.utc)
        row = db.scalar(select(BudgetLine).where(BudgetLine.entity_id == counties["Nairobi County"])
                        .order_by(BudgetLine.period_id.desc()))
        return dict(county_id=row.entity_id, domain="counties_budget", document_id=row.source_document_id, record_id=row.id)


class MailSink(socketserver.StreamRequestHandler):
    def handle(self):
        self.wfile.write(b"220 owned mail sink\r\n")
        for command in self.rfile:
            code = command.split(b" ", 1)[0].strip().upper()
            if code == b"DATA":
                self.wfile.write(b"354 Finish with a dot\r\n")
                content = bytearray()
                for line in self.rfile:
                    if line == b".\r\n":
                        break
                    content.extend(line)
                choice = self.server.mode
                if choice in ("accept", "disconnect"):
                    self.server.messages.append(bytes(content))
                if choice == "disconnect":
                    return
                self.wfile.write(b"451 try later\r\n" if choice == "retry" else b"250 accepted\r\n")
            else:
                self.wfile.write(b"250 OK\r\n")


@contextmanager
def sink(mode):
    with socketserver.TCPServer(("127.0.0.1", 0), MailSink) as server:
        server.mode, server.messages = mode, []
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            yield server, lambda message: outbound.smtp_send(
                message, connect=lambda: smtplib.SMTP(*server.server_address, timeout=2),
            )
        finally:
            server.shutdown()
            worker.join(3)


def test_requires_new_explicit_consent_and_current_verified_watch(fixture, monkeypatch):
    factory, client, provider, _ = fixture
    one = client.get("/api/v1/user/county-follow/001/email")
    assert one.json()["state"] == "off" and "private" in one.headers["cache-control"]
    assert preference(client, enabled=True, digest="e" * 64).json()["state"] == "notice_changed"
    with factory() as db:
        assert db.scalar(select(CountyFollowEmailPreference)) is None
    assert preference(client, enabled=True).json()["state"] == "on"
    with factory() as db:
        saved = db.scalar(select(CountyFollowEmailPreference))
        assert saved.watchlist_id == WATCH_ID and saved.email_binding != provider['auth']['email']
        assert saved.notice_digest == one.json()["notice_digest"]
        agreed = saved.consented_at
    assert preference(client, enabled=True).json()["state"] == "on"
    with factory() as db:
        assert db.scalar(select(CountyFollowEmailPreference)).consented_at == agreed
    provider['watch'] += 1
    assert client.get("/api/v1/user/county-follow/001/email").json()["state"] == "off"
    provider['auth']['email_confirmed_at'] = None
    assert preference(client, enabled=True).json()["state"] == "email_unverified"
    monkeypatch.setenv("COUNTY_FOLLOW_EMAIL_ENABLED", "false")
    assert preference(client, enabled=False).json()["state"] == "off"
    with factory() as db:
        assert db.scalar(select(CountyFollowEmailPreference)).opted_out_at


@pytest.mark.parametrize("stale_field", ["notice_version", "notice_digest", "notice_language"])
def test_explicit_reconsent_replaces_stale_receipt(fixture, stale_field):
    factory, client, _, _ = fixture
    consent_before_publication(factory, client)
    with factory.begin() as db:
        row = db.scalar(select(CountyFollowEmailPreference))
        setattr(row, stale_field, {"notice_version": "earlier", "notice_digest": "0" * 64,
                                  "notice_language": "other"}[stale_field])
    status = client.get("/api/v1/user/county-follow/001/email").json()
    assert status["state"] == "notice_changed"
    assert preference(client, enabled=True).json()["state"] == "on"
    with factory() as db:
        row = db.scalar(select(CountyFollowEmailPreference))
        assert row.notice_version == status["notice_version"]
        assert row.notice_digest == status["notice_digest"]
        assert row.notice_language == "en"
        assert row.consented_at > HISTORY


@pytest.mark.parametrize("control", ["replay", "optout", "unfollow", "changed_mailbox", "transient", "ambiguous"])
def test_exact_source_admission_and_mail_sink(fixture, tmp_path, control):
    factory, client, provider, counties = fixture
    consent_before_publication(factory, client)
    candidate = ingest(factory, tmp_path, counties)
    with factory.begin() as db, pytest.raises(SourceObservationUnavailable):
        accept_publication(db, **{**candidate, "county_id": counties["Mombasa County"]})
    with factory.begin() as db:
        assert accept_publication(db, **candidate) == ("accepted", 1)
        assert accept_publication(db, **candidate) == ("replay", 0)
        event = db.scalar(select(CountyFollowPublication))
        assert event.report_url.startswith("https://www.auditgava.com/reports/counties_budget/")
    if control == "optout":
        assert preference(client, enabled=False).json()["state"] == "off"
    if control == "unfollow":
        provider['watch'] = None
    if control == "changed_mailbox":
        provider['auth']['email'] = 'different@example.com'
    mode = {"transient": "retry", "ambiguous": "disconnect"}.get(control, "accept")
    with sink(mode) as (mail, send):
        result = outbound.deliver_next(factory, send=send)
        if control == "transient":
            assert result == "queued" and not mail.messages
            assert outbound.deliver_next(factory, send=send) == "empty"
            with factory.begin() as db:
                db.execute(text("UPDATE county_follow_email_deliveries SET available_at=clock_timestamp()"))
            mail.mode = "accept"
            assert outbound.deliver_next(factory, send=send) == "sent"
        elif control in ("optout", "unfollow", "changed_mailbox"):
            assert result == "suppressed" and not mail.messages
        else:
            assert result == ("uncertain" if control == "ambiguous" else "sent")
        if control in ("replay", "transient", "ambiguous"):
            assert len(mail.messages) == 1
            assert b"New Nairobi County budget report" in mail.messages[0]
            assert b"To: owner@example.com" in mail.messages[0]
        assert outbound.deliver_next(factory, send=send) == "empty"


def test_published_backfill_and_same_period_correction_do_not_send(fixture, tmp_path):
    factory, client, _, counties = fixture
    consent_before_publication(factory, client)
    older = ingest(factory, tmp_path, counties, year=2024, published="2025-10-20")
    with factory.begin() as db:
        assert accept_publication(db, **older) == ("backfill", 0)
    first = ingest(factory, tmp_path, counties)
    with factory.begin() as db:
        assert accept_publication(db, **first) == ("accepted", 1)
    corrected = ingest(factory, tmp_path, counties, amount="2.0")
    with factory.begin() as db:
        assert accept_publication(db, **corrected) == ("correction", 0)
        assert len(db.scalars(select(CountyFollowEmailDelivery)).all()) == 1
        assert db.scalar(select(CountyFollowPublication)).withdrawn_at
    with sink("accept") as (mail, send):
        assert outbound.deliver_next(factory, send=send) == "suppressed"
        assert not mail.messages


def _oag_pdf(*lines):
    commands = "\n".join(f"BT /F1 10 Tf 15 {750 - index * 20} Td ({line}) Tj ET" for index, line in enumerate(lines))
    stream = commands.encode("ascii")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 800 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
    ]
    body, offsets = bytearray(b"%PDF-1.4\n"), []
    for number, obj in enumerate(objects, 1):
        offsets.append(len(body))
        body.extend(f"{number} 0 obj\n".encode() + obj + b"\nendobj\n")
    xref = len(body)
    body.extend(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode())
    for offset in offsets:
        body.extend(f"{offset:010d} 00000 n \n".encode())
    body.extend(f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return bytes(body)


def test_independent_published_audit_binds_the_county_cover(fixture, tmp_path):
    from models import DocumentStatus, DocumentType, SourceDocument
    from seeding.native_report_authority import capture_pdf_report, persist_native_report

    factory, client, _, counties = fixture
    consent_before_publication(factory, client)
    body = _oag_pdf("REPORT OF THE AUDITOR-GENERAL ON COUNTY EXECUTIVE OF NAIROBI FOR THE YEAR ENDED 30 JUNE 2026",
                    "Publication date: " + PUB)
    path = tmp_path / "individual-audit.pdf"
    path.write_bytes(body)
    url = "https://www.oagkenya.go.ke/owned-individual-audit.pdf"
    with factory.begin() as db:
        now = datetime.now(timezone.utc)
        job = IngestionJob(domain="audits", status=IngestionStatus.RUNNING, dry_run=False,
                           started_at=now, meta={"source_mode": "live"}, errors=[])
        doc = SourceDocument(country_id=1, title="Synthetic Nairobi Executive audit", url=url,
                             publisher="Office of the Auditor-General", doc_type=DocumentType.REPORT,
                             status=DocumentStatus.AVAILABLE, fetch_date=now, content_type="application/pdf", http_status=200)
        db.add_all([job, doc])
        db.flush()
        acquired = capture_response(httpx.Response(200, content=body,
            headers={"content-type": "application/pdf"}, request=httpx.Request("GET", url)),
            LocalReceiptStore(tmp_path / "audit-receipts"), source_kind="pdf")
        authority, refusal = capture_pdf_report(path, acquired, domain="audits")
        assert authority and not refusal
        persist_native_report(db, doc, authority, context=DomainRunContext(None, False, job.id), domain="audits")
        job.status = IngestionStatus.COMPLETED
        job.finished_at = datetime.now(timezone.utc)
        document_id = doc.id
    with factory.begin() as db, pytest.raises(SourceObservationUnavailable, match="Exact county auditee"):
        accept_publication(db, county_id=counties["Mombasa County"], domain="audits", document_id=document_id)
    with factory.begin() as db:
        assert accept_publication(db, county_id=counties["Nairobi County"], domain="audits", document_id=document_id) == ("accepted", 1)
    with sink("accept") as (mail, send):
        assert outbound.deliver_next(factory, send=send) == "sent"
        assert b"New Nairobi County audit report" in mail.messages[0]


def test_expired_send_claim_is_never_replayed(fixture, tmp_path):
    factory, client, _, counties = fixture
    consent_before_publication(factory, client)
    candidate = ingest(factory, tmp_path, counties)
    with factory.begin() as db:
        assert accept_publication(db, **candidate) == ("accepted", 1)
        assert outbound.claim_next(db)
    with factory.begin() as db:
        db.execute(text("UPDATE county_follow_email_deliveries SET available_at=clock_timestamp()"))
    with sink("accept") as (mail, send):
        assert outbound.deliver_next(factory, send=send) == "empty"
        assert not mail.messages
    with factory() as db:
        assert db.scalar(select(CountyFollowEmailDelivery)).status == "uncertain"



def test_operator_commands_use_the_same_queue_entry_points(fixture, tmp_path, monkeypatch, capsys):
    from scripts import county_follow_operations as operation

    factory, client, _, counties = fixture
    consent_before_publication(factory, client)
    candidate = ingest(factory, tmp_path, counties)
    monkeypatch.setattr(operation, "SessionLocal", factory)
    assert operation.main([
        "accept", "--county-id", str(candidate["county_id"]), "--domain", candidate["domain"],
        "--document-id", str(candidate["document_id"]), "--record-id", str(candidate["record_id"]),
    ]) == 0
    assert '"queued": 1' in capsys.readouterr().out
    with sink("accept") as (mail, send):
        monkeypatch.setattr(operation, "deliver_next", lambda bound: outbound.deliver_next(bound, send=send))
        assert operation.main(["deliver"]) == 0
        assert capsys.readouterr().out.strip() == '{"status": "sent"}'
        assert len(mail.messages) == 1
