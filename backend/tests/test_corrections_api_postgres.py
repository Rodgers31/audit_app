"""Exercise the mounted API using a local, migrated, synthetic-only database."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import os
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, func, select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from config.settings import settings
from database import get_db
from models import Audit, Country, DocumentType, Entity, EntityType, Extraction, FiscalPeriod, Severity, SourceDocument
from routers.corrections import register_corrections_routes
from scripts.corrections_operations import main as run_corrections_operations
from services import corrections
from supabase_auth import AdminUser, get_current_user


ROOT = "/api/v1/corrections"
ADMIN = "/api/v1/admin/corrections"
ADMIN_AUTH = {"Authorization": "Bearer synthetic-admin"}
EDITOR_AUTH = {"Authorization": "Bearer synthetic-editor"}
NOW = datetime(2026, 12, 2, 22, tzinfo=timezone.utc)
PRIVATE = "synthetic-privately-submitted-content"
MAILBOX = "maintainer@example.com"


@pytest.fixture(scope="module")
def corrections_database():
    configured = os.getenv("TEST_CORRECTIONS_DATABASE_URL")
    if not configured:
        pytest.skip("Set TEST_CORRECTIONS_DATABASE_URL to a migrated disposable PostgreSQL database")
    url = make_url(configured)
    host = url.query.get("host", url.host)
    if (url.get_backend_name() != "postgresql"
            or not (url.database or "").startswith("corrections_disposable")
            or not (isinstance(host, str) and (host in {"127.0.0.1", "localhost"} or host.startswith("/")))):
        pytest.fail("The corrections API test needs an explicitly local disposable database")
    engine = create_engine(url, hide_parameters=True)
    with Session(engine) as db, db.begin():
        country = db.scalar(select(Country).where(Country.iso_code == "KEN"))
        if country is None:
            country = Country(iso_code="KEN", name="Kenya", currency="KES",
                              timezone="Africa/Nairobi", default_locale="en")
            db.add(country)
            db.flush()
        slug = "bomet-private-corrections-test-" + uuid4().hex[:8]
        county = Entity(country_id=country.id, type=EntityType.COUNTY, canonical_name="Bomet", slug=slug)
        period = FiscalPeriod(country_id=country.id, label="FY2024/25 " + slug[-8:],
                              start_date=datetime(2024, 7, 1), end_date=datetime(2025, 6, 30))
        document = SourceDocument(country_id=country.id, doc_type=DocumentType.AUDIT, fetch_date=NOW,
                                  title="Synthetic OAG report", publisher="Example Audit Office",
                                  url="https://example.com/synthetic-audit.pdf")
        db.add_all([county, period, document])
        db.flush()
        excerpt = "Unaccounted for stationery. The report requested an explanation."
        extraction = Extraction(source_document_id=document.id, extractor="fixture", page_number=2,
                                extracted_json={"title": "Unaccounted for stationery", "finding_text": excerpt})
        db.add(extraction)
        db.flush()
        base = dict(entity_id=county.id, period_id=period.id, source_document_id=document.id,
                    severity=Severity.WARNING, status="published_report")
        findings = [
            Audit(**base, finding_text=excerpt, extraction_id=extraction.id, page_ref="p.2"),
            Audit(**base, finding_text="Public accounting example", page_ref="p.3"),
            Audit(**base, finding_text="Withheld from the public list.", page_ref=None),
        ]
        db.add_all(findings)
        db.flush()
        ids = [finding.id for finding in findings]
    try:
        yield engine, slug, ids
    finally:
        engine.dispose()


@pytest.fixture
def api(corrections_database, monkeypatch):
    engine, slug, ids = corrections_database
    monkeypatch.setenv("AUDITGAVA_CORRECTIONS_ENABLED", "true")
    monkeypatch.setitem(settings.__dict__, "SECRET_KEY", "synthetic-corrections-test-key")
    with engine.begin() as conn:
        conn.execute(delete(corrections.corrections))
        conn.execute(delete(corrections.rate_buckets))
    app = FastAPI()
    register_corrections_routes(app)

    def session():
        with Session(engine) as db:
            yield db

    def current_user(request: Request):
        token = request.headers.get("authorization")
        if token not in {*ADMIN_AUTH.values(), *EDITOR_AUTH.values()}:
            raise HTTPException(401, PRIVATE)
        return AdminUser(id=str(uuid4()), email=None, roles=["admin" if token in ADMIN_AUTH.values() else "editor"])

    app.dependency_overrides[get_db] = session
    app.dependency_overrides[get_current_user] = current_user
    with TestClient(app) as client:
        yield client, engine, slug, ids


def submission(*, index, page="/about", finding=None, kind="error"):
    return {
        "name": "Synthetic Private Contact", "email": f"sample-{index}@example.com", "page": page,
        "findingId": finding, "kind": kind, "message": PRIVATE, "evidence": "https://example.com/private-evidence",
    }


def post(client, body, key=None):
    return client.post(ROOT + "/submissions", json=body, headers={"Idempotency-Key": key or uuid4().hex * 2})


def test_disabled_and_old_schema_are_safe(api, monkeypatch, caplog):
    client, _, _, _ = api
    monkeypatch.delenv("AUDITGAVA_CORRECTIONS_ENABLED")
    assert client.get(ROOT + "/availability").status_code == 404
    assert client.get(ROOT + "/log").status_code == 404
    assert post(client, submission(index=1)).status_code == 404
    monkeypatch.setenv("AUDITGAVA_CORRECTIONS_ENABLED", "true")
    engine = create_engine("sqlite://")
    app = client.app

    def old_schema():
        with Session(engine) as db:
            yield db

    app.dependency_overrides[get_db] = old_schema
    assert client.get(ROOT + "/availability").status_code == 503
    response = post(client, submission(index=1))
    assert response.status_code == 503
    assert "no-store" in response.headers["cache-control"]
    assert PRIVATE not in response.text + caplog.text


def test_real_resolver_and_publication(api):
    client, engine, slug, (unaccounted, ordinary, withheld) = api
    capability = client.get(ROOT + "/availability")
    assert capability.json() == {"available": True}
    assert "no-store" in capability.headers["cache-control"]
    for page, finding in [
        ("/missing", None), ("/audits#", unaccounted), ("/audits?token=hidden", unaccounted),
        ("/audits", withheld), ("/about", unaccounted), ("/county/missing", unaccounted),
        ("/counties/wrong?tab=audit", unaccounted), (f"/counties/{slug}?tab=budget", unaccounted),
        ("/accountability/unaccounted-funds", ordinary), ("/sources/figures/loans/2147483647", None),
    ]:
        response = post(client, submission(index=2, page=page, finding=finding))
        assert response.status_code == 422, (page, response.text)
        assert PRIVATE not in response.text
    named = submission(index=2, page=f"/counties/{slug}?tab=audit", finding=unaccounted, kind="reply")
    key = uuid4().hex * 2
    result = post(client, named, key)
    assert result.status_code == 201, result.text
    assert set(result.json()) == {"outcome", "receiptId"}
    receipt = result.json()["receiptId"]
    assert post(client, named, key).json() == {"outcome": "duplicate", "receiptId": receipt}
    assert post(client, {**named, "message": "Different synthetic text"}, key).json() != result.json()
    assert PRIVATE not in result.text
    assert client.get(ADMIN).status_code == 401
    assert client.get(ADMIN, headers=EDITOR_AUTH).status_code == 403
    response = client.get(ADMIN, headers=ADMIN_AUTH)
    assert "no-store" in response.headers["cache-control"] and response.json()[0]["message"] == PRIVATE
    assert client.get(ROOT + "/findings/" + str(unaccounted) + "/replies").json() == []
    method = ADMIN + "/" + receipt
    published = {"action": "publish", "revision": 2, "summary": "The reconciliation was supplied.",
                 "namedBody": "Public Test County"}
    assert client.post(method, json=published, headers=ADMIN_AUTH).status_code == 409
    assert client.post(method, json={"action": "accept", "revision": 1}, headers=ADMIN_AUTH).json() == {
        "id": receipt, "revision": 2, "status": "accepted",
    }
    assert client.post(method, json={**published, "summary": f"Contact {named['email']}"},
                       headers=ADMIN_AUTH).status_code == 409
    assert client.post(method, json=published, headers=ADMIN_AUTH).json() == {
        "id": receipt, "revision": 3, "status": "published",
    }
    log = client.get(ROOT + "/log")
    entries = log.json()
    assert len(entries) == 1 and "no-store" in log.headers["cache-control"]
    assert set(entries[0]) == {"id", "date", "path", "summary", "kind", "status", "namedBody", "findingId"}
    assert entries[0]["summary"] == published["summary"]
    assert entries == client.get(ROOT + "/findings/" + str(unaccounted) + "/replies").json()
    assert client.get(ROOT + "/findings/" + str(ordinary) + "/replies").json() == []
    with Session(engine) as db, db.begin():
        row = db.get(Audit, unaccounted)
        page_ref, row.page_ref = row.page_ref, None
    assert client.get(ROOT + "/log").json() == []
    assert post(client, named, key).json() == {"outcome": "duplicate", "receiptId": receipt}
    with Session(engine) as db, db.begin():
        db.get(Audit, unaccounted).page_ref = page_ref


def test_rate_limit_rollback_and_concurrent_retry(api):
    client, engine, _, _ = api
    draft = submission(index=3)
    key = uuid4().hex * 2
    boundary = Barrier(2)

    def same_submission():
        boundary.wait(timeout=3)
        return post(client, draft, key)

    with ThreadPoolExecutor(2) as pool:
        first, second = pool.submit(same_submission), pool.submit(same_submission)
        results = [first.result(), second.result()]
    assert {result.status_code for result in results} == {201, 409}
    assert len({result.json()["receiptId"] for result in results}) == 1
    for stage in ("two", "three"):
        assert post(client, {**draft, "message": stage}).status_code == 201
    assert post(client, {**draft, "message": "over limit"}).status_code == 429
    assert post(client, {**draft, "website": "robot"}).status_code == 422
    with Session(engine) as db:
        table = corrections.corrections
        assert db.scalar(select(func.count()).select_from(table).where(table.c.email == draft["email"])) == 3


def test_delivery_claim_and_retention(api):
    client, engine, _, _ = api
    accepted = post(client, submission(index=4)).json()["receiptId"]
    url = ADMIN + "/" + accepted
    assert client.post(url, json={"action": "accept", "revision": 1}, headers=ADMIN_AUTH).status_code == 200
    assert client.post(url, json={"action": "publish", "revision": 2, "summary": "The figure was corrected."},
                       headers=ADMIN_AUTH).status_code == 200
    assert post(client, submission(index=5)).status_code == 201
    calls = []

    def ambiguous(address, subject, body):
        calls.append((address, subject, body))
        assert PRIVATE not in subject + body
        raise RuntimeError(PRIVATE)

    def delivered(address, subject, body):
        calls.append((address, subject, body))
        return True

    with Session(engine) as db:
        assert corrections.deliver_next_notification(db, NOW, MAILBOX, ambiguous) == "unconfirmed"
        for _ in range(3):
            assert corrections.deliver_next_notification(db, NOW, MAILBOX, delivered) == "sent"
        assert corrections.deliver_next_notification(db, NOW, MAILBOX, delivered) == "empty"
        assert len(calls) == 4 and sum(call[0] == MAILBOX for call in calls) == 2
        assert all(PRIVATE not in subject + body for _, subject, body in calls)
        with db.begin():
            tomorrow = datetime.now(timezone.utc) + timedelta(days=1)
            corrections.expire_private_corrections(db, received_before=tomorrow, buckets_before=tomorrow, now=tomorrow)
            table = corrections.corrections
            public = db.execute(select(table)).mappings().one()
            assert public["status"] == "published"
            assert all(public[key] is None for key in (
                "name", "email", "organisation", "message", "evidence", "request_key", "request_digest",
            ))
            assert db.scalar(select(func.count()).select_from(corrections.notifications)) == 0
            assert db.scalar(select(func.count()).select_from(corrections.rate_buckets)) == 0


def test_deliver_command_stops_for_operator_review(api, monkeypatch, capsys):
    client, engine, _, _ = api
    assert post(client, submission(index=6)).status_code == 201
    monkeypatch.setenv("AUDITGAVA_CORRECTIONS_MAINTAINER_EMAIL", MAILBOX)
    settings = {"session_factory": lambda: Session(engine), "clock": lambda: NOW}
    calls = []

    def unconfirmed(address, subject, body):
        calls.append(address)
        raise RuntimeError(PRIVATE)

    def successful(address, subject, body):
        calls.append(address)
        return True

    assert run_corrections_operations(["deliver", "--apply"], send=unconfirmed, **settings) == 2
    assert run_corrections_operations(["deliver", "--apply"], send=successful, **settings) == 2
    assert calls == [MAILBOX]
    reviewed = ["deliver", "--apply", "--continue-after-review"]
    assert run_corrections_operations(reviewed, send=successful, **settings) == 0
    assert calls == [MAILBOX, "sample-6@example.com"]
    output = capsys.readouterr()
    assert all(secret not in output.out + output.err for secret in [PRIVATE, *calls])
