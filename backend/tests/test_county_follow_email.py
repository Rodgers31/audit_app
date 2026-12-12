"""County follow route, exact report admission and real loopback SMTP."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime, timezone
import os
import smtplib
import socketserver
from threading import Event, Thread
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient
import httpx
import pytest
from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import sessionmaker

import supabase_admin
from county_follow_models import CountyFollowEmailDelivery, CountyFollowEmailPreference, CountyFollowErasureHold, CountyFollowPublication
from database import get_db
from models import BudgetLine, Country, Entity, EntityType, IngestionJob, IngestionStatus
from routers.county_follow import router
from routers import admin_users, user_features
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
from services import account_export, county_follow_erasure as erasure
from services import county_follow_consent as consent
from services import county_follow_delivery as outbound
from services.county_follow_publications import accept_publication
from services.receipt_store import LocalReceiptStore
from services.response_receipts import capture_response
from supabase_auth import AdminUser, get_verified_account_id, require_admin
from tests.test_cob_publication_producer import pdf_bytes

PUB = "2026-10-20"
WATCH_ID = 150_000_012_345
HISTORY = datetime(2026, 10, 1, tzinfo=timezone.utc)
ACCOUNT_ENDPOINT = "/api/v1/user/county-follow/account"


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
    tables = [CountyFollowEmailPreference.__table__, CountyFollowPublication.__table__, CountyFollowEmailDelivery.__table__, CountyFollowErasureHold.__table__]
    try:
        with engine.begin() as connection:
            for table in tables:
                table.create(connection, checkfirst=True)
            connection.execute(text("TRUNCATE countries RESTART IDENTITY CASCADE"))
            connection.execute(text("TRUNCATE county_follow_erasure_holds"))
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
            'account_id': account,
            'deletes': 0,
            'reads': [],
            'actor': uuid4(),
        }

        def watch(method, resource, *, params):
            assert method == "GET" and resource == "/watchlist_items"
            assert params["user_id"] == f"eq.{account}" and params["item_type"] == "eq.county" and params["limit"] == 2
            if provider['watch'] is None or params["item_id"] != "eq.001":
                return []
            return [{'user_id': str(account), 'id': provider['watch'], 'item_type': 'county', 'item_id': '001'}]

        monkeypatch.setattr(supabase_admin, "_raw_request", watch)
        monkeypatch.setattr(supabase_admin, "_rest_url", lambda resource: resource)
        def auth_lookup(key):
            assert key == str(account)
            provider['reads'].append(key)
            if provider.get('read_error'):
                raise supabase_admin.SupabaseAdminError(provider['read_error'], None)
            if provider['auth'] is None:
                raise supabase_admin.SupabaseAdminError(404, None, user_not_found=True)
            return provider['auth']

        def auth_delete(key):
            assert key == str(account)
            provider['deletes'] += 1
            if "before_delete" in provider:
                provider["before_delete"]()
            if provider.get('delete_error'):
                raise supabase_admin.SupabaseAdminError(provider['delete_error'], None)
            provider['auth'] = None
            if provider.get('lost_ack'):
                raise supabase_admin.SupabaseAdminError(503, None)
            return {}

        monkeypatch.setattr(supabase_admin, "get_user", auth_lookup)
        monkeypatch.setattr(supabase_admin, "delete_user", auth_delete)
        monkeypatch.setattr(admin_users.supabase_admin, "get_user", auth_lookup)
        monkeypatch.setattr(admin_users.supabase_admin, "delete_user", auth_delete)
        monkeypatch.setattr(admin_users, "record_admin_action", lambda *args, **kwargs: True)
        monkeypatch.setattr(account_export, "get_account_records", lambda key: (
            {"id": key, "created_at": "2024-01-01T00:00:00Z"}, None, [], [],
        ))
        monkeypatch.setattr(consent, "_smtp_configured", lambda: True)
        monkeypatch.setattr(consent, "settings", type("Settings", (), {"SECRET_KEY": "owned-county-consent-key"})())
        monkeypatch.setattr(outbound, "settings", type("Settings", (), {"SMTP_FROM": "reports@example.com"})())
        monkeypatch.setenv("COUNTY_FOLLOW_EMAIL_ENABLED", "true")
        monkeypatch.setenv("COUNTY_FOLLOW_ACCOUNT_ERASURE_ENABLED", "true")
        monkeypatch.setenv("COUNTY_FOLLOW_EMAIL_LAUNCH_DATE", "2026-10-01")
        api = FastAPI()
        api.include_router(router)
        api.include_router(admin_users.router)
        api.include_router(user_features.router)

        def dependency():
            with factory() as db:
                yield db

        api.dependency_overrides[get_db] = dependency
        with TestClient(api) as client:
            unauthenticated = client.get("/api/v1/user/county-follow/001/email")
            assert unauthenticated.status_code == 401
            assert client.delete(ACCOUNT_ENDPOINT, headers={"X-AuditGava-Account-Id": str(account)}).status_code == 401
            assert client.delete(f"/api/v1/admin/users/{account}").status_code == 401
            api.dependency_overrides[get_verified_account_id] = lambda: str(account)
            api.dependency_overrides[require_admin] = lambda: AdminUser(str(provider['actor']), None, ["admin"])
            yield factory, client, provider, ids
    finally:
        engine.dispose()


def preference(client, *, enabled, digest=None):
    state = client.get("/api/v1/user/county-follow/001/email").json()
    return client.put("/api/v1/user/county-follow/001/email", json={
        "enabled": enabled, "notice_version": state["notice_version"],
        "notice_digest": state["notice_digest"] if digest is None else digest,
    })


def delete_account(client, provider, channel="self-service"):
    account = str(provider['account_id'])
    if channel == "admin":
        return client.delete(f"/api/v1/admin/users/{account}")
    return client.delete(ACCOUNT_ENDPOINT, headers={"X-AuditGava-Account-Id": account})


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


def ingest_audit(factory, tmp_path):
    from models import DocumentStatus, DocumentType, SourceDocument
    from seeding.native_report_authority import capture_pdf_report, persist_native_report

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
        return doc.id


def test_independent_published_audit_binds_the_county_cover(fixture, tmp_path):
    factory, client, _, counties = fixture
    consent_before_publication(factory, client)
    document_id = ingest_audit(factory, tmp_path)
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



@pytest.mark.parametrize("broken_binding", ["missing_id", "bad_route", "bad_container"])
def test_malformed_audit_binding_can_retry_after_its_source_is_repaired(fixture, tmp_path, broken_binding):
    from models import SourceDocument
    from seeding.native_report_authority import KEY

    factory, client, _, counties = fixture
    consent_before_publication(factory, client)
    document_id = ingest_audit(factory, tmp_path)
    with factory.begin() as db:
        assert accept_publication(db, county_id=counties["Nairobi County"], domain="audits", document_id=document_id) == ("accepted", 1)
        doc = db.get(SourceDocument, document_id)
        original = doc.meta
        missing_id = dict(original[KEY]["audits"])
        del missing_id["ingestion_id"]
        broken = {"missing_id": {"audits": missing_id}, "bad_route": {"audits": []}, "bad_container": []}
        doc.meta = {**original, KEY: broken[broken_binding]}
    with sink("accept") as (mail, send):
        assert outbound.deliver_next(factory, send=send) == "queued"
        assert not mail.messages
        with factory.begin() as db:
            pending = db.scalar(select(CountyFollowEmailDelivery))
            assert pending.last_result == "publication_unavailable" and pending.claim is None
            pending.available_at = datetime.now(timezone.utc)
            db.get(SourceDocument, document_id).meta = original
        assert outbound.deliver_next(factory, send=send) == "sent"
        assert len(mail.messages) == 1


def expect_county_rows(factory, owner, *, preference_present, held, delivery=None):
    with factory() as db:
        preference_row = db.scalar(select(CountyFollowEmailPreference).where(
            CountyFollowEmailPreference.account_id == owner,
        ))
        assert (preference_row is not None) == preference_present
        assert (db.get(CountyFollowErasureHold, owner) is not None) == held
        delivery_status = db.scalar(select(CountyFollowEmailDelivery.status).join(
            CountyFollowEmailPreference, CountyFollowEmailPreference.id == CountyFollowEmailDelivery.preference_id,
        ).where(CountyFollowEmailPreference.account_id == owner))
        assert delivery_status == delivery


@pytest.mark.parametrize("channel", ["self-service", "admin"])
def test_account_deletion_erases_only_its_county_preference_and_queue(fixture, tmp_path, channel, monkeypatch):
    factory, client, provider, counties = fixture
    assert client.delete(ACCOUNT_ENDPOINT, headers={"X-AuditGava-Account-Id": str(uuid4())}).status_code == 409
    assert client.delete(f"/api/v1/admin/users/{provider['actor']}").status_code == 400
    assert provider['deletes'] == 0
    consent_before_publication(factory, client)
    owner, other = provider['account_id'], uuid4()
    with factory.begin() as db:
        existing = db.scalar(select(CountyFollowEmailPreference))
        values = {column.name: getattr(existing, column.name) for column in existing.__table__.columns
                  if column.name not in {"id", "account_id"}}
        db.add(CountyFollowEmailPreference(account_id=other, **values))
    report = ingest(factory, tmp_path, counties)
    with factory.begin() as db:
        assert accept_publication(db, **report) == ("accepted", 2)
    monkeypatch.setenv("COUNTY_FOLLOW_EMAIL_ENABLED", "false")
    response = delete_account(client, provider, channel)
    assert response.status_code == 200 and response.json()["ok"] is True
    assert "no-store" in response.headers["cache-control"]
    assert provider['deletes'] == 1
    expect_county_rows(factory, owner, preference_present=False, held=False)
    expect_county_rows(factory, other, preference_present=True, held=False, delivery="queued")
    with factory() as db:
        assert len(db.scalars(select(CountyFollowPublication)).all()) == 1
        assert len(db.scalars(select(CountyFollowEmailDelivery)).all()) == 1


def test_export_keeps_default_and_shows_only_owner_readable_consent_and_history(fixture, tmp_path):
    factory, client, provider, counties = fixture
    export_path = "/api/v1/user/export"
    before = client.get(export_path)
    assert before.status_code == 200
    assert set(before.json()) == {"profile", "watchlist", "alerts", "newsletter_status"}
    consent_before_publication(factory, client)
    other = uuid4()
    with factory.begin() as db:
        existing = db.scalar(select(CountyFollowEmailPreference))
        copy_values = {column.name: getattr(existing, column.name) for column in existing.__table__.columns
                       if column.name not in {"id", "account_id", "county_id"}}
        db.add(CountyFollowEmailPreference(account_id=other, county_id=counties['Mombasa County'], **copy_values))
    report = ingest(factory, tmp_path, counties)
    with factory.begin() as db:
        assert accept_publication(db, **report) == ("accepted", 1)
    assert preference(client, enabled=False).json()["state"] == "off"
    response = client.get(f"{export_path}?user_id={other}")
    assert response.status_code == 200 and response.headers["cache-control"] == "private, no-store"
    (row,) = response.json()["county_follow_email"]
    assert set(row) == {"county", "notice_version", "notice_language", "consented_at", "opted_out_at", "opted_out", "deliveries"}
    assert (row['county'], row['notice_version'], row['notice_language']) == ("Nairobi County", consent.NOTICE_VERSION, "en")
    assert row['opted_out'] is True and row['opted_out_at']
    assert datetime.fromisoformat(row["consented_at"]) == HISTORY
    (delivery,) = row['deliveries']
    assert set(delivery) == {"report_type", "published_on", "period_start", "period_end", "report_accepted_at", "status"}
    assert (delivery["report_type"], delivery["status"], delivery["published_on"]) == ("County budget", "queued", PUB)
    assert str(other) not in response.text and "Mombasa County" not in response.text


def test_pending_erasure_pauses_sends_and_resumes_only_with_exact_auth_absence(fixture, tmp_path, monkeypatch, capsys):
    from scripts import county_follow_operations as cli

    factory, client, provider, counties = fixture
    owner = provider['account_id']
    consent_before_publication(factory, client)
    report = ingest(factory, tmp_path, counties)
    with factory.begin() as db:
        assert accept_publication(db, **report) == ("accepted", 1)
    provider['delete_error'] = 503
    assert delete_account(client, provider).status_code == 503
    expect_county_rows(factory, owner, preference_present=True, held=True, delivery="queued")
    assert preference(client, enabled=True).json()["state"] == "unavailable"
    assert outbound.deliver_next(factory, send=lambda _message: pytest.fail("SMTP admitted with hold")) == "empty"
    monkeypatch.setattr(cli, "SessionLocal", factory)
    monkeypatch.setattr(cli, "get_user", supabase_admin.get_user)
    read_count = len(provider['reads'])
    assert cli.main(["resume-erasure", "--account-id", str(uuid4())]) == 1
    assert "no_hold" in capsys.readouterr().out and len(provider['reads']) == read_count
    assert cli.main(["resume-erasure", "--account-id", str(owner)]) == 1
    assert "auth_account_present" in capsys.readouterr().out
    for status in (503, 404):
        provider['read_error'] = status
        assert cli.main(["resume-erasure", "--account-id", str(owner)]) == 1
        assert "auth_lookup_unavailable" in capsys.readouterr().out
        expect_county_rows(factory, owner, preference_present=True, held=True, delivery="queued")
    del provider['read_error']
    provider['auth'] = None
    assert cli.main(["resume-erasure", "--account-id", str(owner)]) == 0
    output = capsys.readouterr().out
    assert "erased" in output and str(owner) not in output
    assert provider['deletes'] == 1
    expect_county_rows(factory, owner, preference_present=False, held=False)


def test_definitive_provider_refusal_releases_hold_and_preserves_queue(fixture, tmp_path):
    factory, client, provider, counties = fixture
    consent_before_publication(factory, client)
    provider['delete_error'] = 503
    assert delete_account(client, provider).status_code == 503
    report = ingest(factory, tmp_path, counties)
    with factory.begin() as db:
        assert accept_publication(db, **report) == ("accepted", 1)
    assert outbound.deliver_next(factory, send=lambda _: pytest.fail("held SMTP submission")) == "empty"
    provider['delete_error'] = 429
    assert delete_account(client, provider, "admin").status_code == 429
    expect_county_rows(factory, provider['account_id'], preference_present=True, held=False, delivery="queued")
    assert preference(client, enabled=True).json()["state"] == "on"
    with sink("accept") as (mail, send):
        assert outbound.deliver_next(factory, send=send) == "sent"
        assert len(mail.messages) == 1


def test_lost_provider_ack_can_complete_with_authoritative_absence(fixture):
    factory, client, provider, _ = fixture
    consent_before_publication(factory, client)
    provider['lost_ack'] = True
    assert delete_account(client, provider).status_code == 200 and provider['deletes'] == 1
    expect_county_rows(factory, provider['account_id'], preference_present=False, held=False)


def test_admin_retry_finishes_after_auth_deletes_and_local_cleanup_fails(fixture, monkeypatch):
    factory, client, provider, _ = fixture
    consent_before_publication(factory, client)
    real_cleanup = erasure._erase_local

    def fail_cleanup(*_):
        raise SQLAlchemyError("owned cleanup fixture")

    monkeypatch.setattr(erasure, "_erase_local", fail_cleanup)
    assert delete_account(client, provider).status_code == 503
    assert provider['auth'] is None and provider['deletes'] == 1
    expect_county_rows(factory, provider['account_id'], preference_present=True, held=True)
    monkeypatch.setattr(erasure, "_erase_local", real_cleanup)
    assert delete_account(client, provider, "admin").json() == {"ok": True, "audit_recorded": True}
    assert provider['deletes'] == 1
    expect_county_rows(factory, provider['account_id'], preference_present=False, held=False)
    assert delete_account(client, provider, "admin").status_code == 404


def test_first_optin_waits_for_account_deletion_without_creating_preference(fixture, monkeypatch):
    factory, client, provider, _ = fixture
    owner = provider['account_id']
    entered, release, awaiting_lock = Event(), Event(), Event()
    lock = consent.lock_account

    def before_delete():
        entered.set()
        assert release.wait(5)

    def note_lock(db, account_id):
        awaiting_lock.set()
        return lock(db, account_id)

    provider['before_delete'] = before_delete
    monkeypatch.setattr(consent, "lock_account", note_lock)
    receipt = client.get("/api/v1/user/county-follow/001/email").json()
    with ThreadPoolExecutor(max_workers=2) as workers:
        removal = workers.submit(delete_account, client, provider)
        assert entered.wait(5)
        subscription = workers.submit(client.put, "/api/v1/user/county-follow/001/email", json={
            "enabled": True, "notice_version": receipt["notice_version"], "notice_digest": receipt["notice_digest"],
        })
        try:
            assert awaiting_lock.wait(5)
            assert not subscription.done()
        finally:
            release.set()
        assert removal.result(timeout=5).status_code == 200
        assert subscription.result(timeout=5).status_code == 503
    expect_county_rows(factory, owner, preference_present=False, held=False)


def test_erasure_and_inflight_smtp_share_lock_order(fixture, tmp_path, monkeypatch):
    factory, client, provider, counties = fixture
    owner = provider['account_id']
    consent_before_publication(factory, client)
    report = ingest(factory, tmp_path, counties)
    with factory.begin() as db:
        assert accept_publication(db, **report) == ("accepted", 1)
    entered, release, awaiting_lock = Event(), Event(), Event()
    lock = erasure.lock_account

    def note_lock(db, account_id):
        awaiting_lock.set()
        return lock(db, account_id)

    monkeypatch.setattr(erasure, "lock_account", note_lock)
    with sink("accept") as (server, send), ThreadPoolExecutor(max_workers=2) as workers:
        def controlled_send(message):
            entered.set()
            assert release.wait(5)
            return send(message)

        worker = workers.submit(outbound.deliver_next, factory, send=controlled_send)
        assert entered.wait(5)
        removal = workers.submit(delete_account, client, provider)
        try:
            assert awaiting_lock.wait(5)
            assert not removal.done() and provider['deletes'] == 0
        finally:
            release.set()
        assert worker.result(timeout=5) == "sent"
        assert removal.result(timeout=5).status_code == 200
        assert len(server.messages) == 1
    expect_county_rows(factory, owner, preference_present=False, held=False)
    assert outbound.deliver_next(factory, send=lambda _: pytest.fail("deleted queue replayed")) == "empty"


def test_consent_requires_erasure_capability_and_refuses_partial_schema(fixture, monkeypatch):
    factory, client, provider, _ = fixture
    monkeypatch.delenv("COUNTY_FOLLOW_ACCOUNT_ERASURE_ENABLED")
    assert preference(client, enabled=True).json()["state"] == "unavailable"
    monkeypatch.setenv("COUNTY_FOLLOW_ACCOUNT_ERASURE_ENABLED", "true")
    consent_before_publication(factory, client)
    hold_table = CountyFollowErasureHold.__table__
    with factory.begin() as db:
        hold_table.drop(db.connection())
    try:
        assert delete_account(client, provider).status_code == 503 and provider['deletes'] == 0
        assert preference(client, enabled=True).json()["state"] == "unavailable"
        assert preference(client, enabled=False).json()["state"] == "off"
    finally:
        with factory.begin() as db:
            hold_table.create(db.connection())


def test_existing_claim_pauses_without_spending_an_attempt_during_erasure(fixture, tmp_path):
    factory, client, provider, counties = fixture
    consent_before_publication(factory, client)
    report = ingest(factory, tmp_path, counties)
    with factory.begin() as db:
        assert accept_publication(db, **report) == ("accepted", 1)
        claim = outbound.claim_next(db)
        assert claim is not None
    provider['delete_error'] = 503
    assert delete_account(client, provider).status_code == 503
    with factory.begin() as db:
        assert outbound._process_claim(db, claim, lambda _: pytest.fail("held SMTP submission")) == "paused"
        delivery = db.get(CountyFollowEmailDelivery, claim[0])
        assert (delivery.status, delivery.attempts, delivery.claim) == ("queued", 0, None)


def test_delivery_pause_after_claim_preserves_the_last_attempt(fixture, tmp_path, monkeypatch):
    factory, client, _, counties = fixture
    consent_before_publication(factory, client)
    report = ingest(factory, tmp_path, counties)
    with factory.begin() as db:
        assert accept_publication(db, **report) == ("accepted", 1)
        db.scalar(select(CountyFollowEmailDelivery)).attempts = outbound.MAX_ATTEMPTS - 1
        db.flush()
        claim = outbound.claim_next(db)
        assert claim is not None

    monkeypatch.setenv("COUNTY_FOLLOW_EMAIL_ENABLED", "false")
    with sink("accept") as (mail, send):
        with factory.begin() as db:
            assert outbound._process_claim(db, claim, send) == "paused"
            row = db.get(CountyFollowEmailDelivery, claim[0])
            assert (row.status, row.attempts, row.claim) == ("queued", outbound.MAX_ATTEMPTS - 1, None)
            assert accept_publication(db, **report) == ("disabled", 0)
        assert outbound.deliver_next(factory, send=send) == "disabled"
        assert not mail.messages
        monkeypatch.setenv("COUNTY_FOLLOW_EMAIL_ENABLED", "true")
        assert outbound.deliver_next(factory, send=send) == "sent"
        assert outbound.deliver_next(factory, send=send) == "empty"
        assert len(mail.messages) == 1


def test_late_worker_cannot_submit_an_expired_claim(fixture, tmp_path):
    factory, client, _, counties = fixture
    consent_before_publication(factory, client)
    report = ingest(factory, tmp_path, counties)
    with factory.begin() as db:
        assert accept_publication(db, **report) == ("accepted", 1)
        claim = outbound.claim_next(db)
        assert claim is not None
    with factory.begin() as db:
        db.execute(text("UPDATE county_follow_email_deliveries SET available_at=clock_timestamp()"))
    with sink("accept") as (mail, send):
        with factory.begin() as db:
            assert outbound._process_claim(db, claim, send) == "uncertain"
            row = db.get(CountyFollowEmailDelivery, claim[0])
            assert (row.status, row.claim, row.last_result) == ("uncertain", None, "claim_expired")
        assert outbound.deliver_next(factory, send=send) == "empty"
        assert not mail.messages


def test_claim_that_expires_during_watch_lookup_never_reaches_smtp(fixture, tmp_path, monkeypatch):
    factory, client, _, counties = fixture
    consent_before_publication(factory, client)
    report = ingest(factory, tmp_path, counties)
    with factory.begin() as db:
        assert accept_publication(db, **report) == ("accepted", 1)
        claim = outbound.claim_next(db)
        assert claim is not None
        row = db.get(CountyFollowEmailDelivery, claim[0])
        deadline = db.scalar(text("SELECT clock_timestamp() + interval '3 seconds'"))
        row.available_at = deadline

    original_lookup = outbound.current_watch_id

    def watch_lookup_crossing_deadline(**kwargs):
        watch_id = original_lookup(**kwargs)
        assert watch_id == WATCH_ID
        with factory() as clock:
            assert clock.scalar(text("SELECT clock_timestamp()")) < deadline
            clock.execute(text("""
                SELECT pg_sleep(GREATEST(0, EXTRACT(EPOCH FROM
                    CAST(:deadline AS timestamptz) - clock_timestamp()))::double precision)
            """), {"deadline": deadline})
            assert clock.scalar(text("SELECT clock_timestamp()")) >= deadline
        return watch_id

    monkeypatch.setattr(outbound, "current_watch_id", watch_lookup_crossing_deadline)
    with sink("accept") as (mail, send):
        with factory.begin() as db:
            assert outbound._process_claim(db, claim, send) == "uncertain"
            row = db.get(CountyFollowEmailDelivery, claim[0])
            assert (row.status, row.claim, row.last_result) == ("uncertain", None, "claim_expired")
        assert outbound.deliver_next(factory, send=send) == "empty"
        assert not mail.messages


def test_changed_launch_date_suppresses_prelaunch_queue(fixture, tmp_path, monkeypatch):
    factory, client, _, counties = fixture
    consent_before_publication(factory, client)
    report = ingest(factory, tmp_path, counties)
    with factory.begin() as db:
        assert accept_publication(db, **report) == ("accepted", 1)
    monkeypatch.setenv("COUNTY_FOLLOW_EMAIL_LAUNCH_DATE", "2026-10-21")
    with factory.begin() as db:
        assert accept_publication(db, **report) == ("backfill", 0)
    with sink("accept") as (mail, send):
        assert outbound.deliver_next(factory, send=send) == "suppressed"
        assert outbound.deliver_next(factory, send=send) == "empty"
        assert not mail.messages


def test_resume_does_not_erase_when_auth_substitutes_an_identity(fixture):
    factory, client, provider, _ = fixture
    owner = provider['account_id']
    consent_before_publication(factory, client)
    provider['delete_error'] = 503
    assert delete_account(client, provider).status_code == 503
    provider['auth'] = {**provider['auth'], 'id': str(uuid4())}
    with factory() as db:
        assert erasure.resume_confirmed_erasure(db, owner, lookup_auth=supabase_admin.get_user) == "auth_lookup_unavailable"
    expect_county_rows(factory, owner, preference_present=True, held=True)


def test_old_postgres_schema_keeps_direct_auth_deletion_and_legacy_export(fixture):
    factory, client, provider, _ = fixture
    removed = (CountyFollowEmailDelivery.__table__, CountyFollowEmailPreference.__table__,
               CountyFollowErasureHold.__table__)
    with factory.begin() as db:
        for table in removed:
            table.drop(db.connection())
    try:
        export = client.get("/api/v1/user/export")
        assert export.status_code == 200
        assert set(export.json()) == {"profile", "watchlist", "alerts", "newsletter_status"}
        assert preference(client, enabled=True).json()["state"] == "unavailable"
        response = delete_account(client, provider, "admin")
        assert response.json() == {"ok": True, "audit_recorded": True} and provider['deletes'] == 1
    finally:
        with factory.begin() as db:
            for table in reversed(removed):
                table.create(db.connection())
