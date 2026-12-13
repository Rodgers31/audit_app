"""Replay the original KNBS bulletin and compare the persisted observations."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from decimal import Decimal
import json
import os
from pathlib import Path
from threading import Barrier

import httpx
import pytest
from sqlalchemy import select, text
from sqlalchemy.orm import Session, sessionmaker

from models import Base, Country, EconomicIndicator, Extraction, SourceDocument
from scripts import register_knbs_november_inflation as command
from seeding.config import SeedingSettings
from seeding.domains.economic_indicators.writer import persist_economic_records
from seeding.http_client import SeedingHttpClient
from seeding.knbs_november_inflation import (
    INDEX_TYPE, MOM_TYPE, NOVEMBER_SHA256, NOVEMBER_URL, YOY_TYPE, acquire_november_release,
)
from seeding.knbs_november_registration import persist_november_release
from seeding.types import DomainRunContext
from services.figure_qualification import qualify_rows
from services.receipt_store import LocalReceiptStore
from tests.acceptance_owned_pg import owned_schema
from tests.test_monthly_inflation_admission import WIDGET, _widget_record


@pytest.fixture
def review(tmp_path):
    pdf_path = os.environ.get("KNBS_NOVEMBER_TEST_PDF")
    if not pdf_path:
        pytest.skip("Set KNBS_NOVEMBER_TEST_PDF to the exact publisher PDF")
    publisher_pdf = Path(pdf_path).read_bytes()
    settings = SeedingSettings(http_cache_enabled=False)
    store = LocalReceiptStore(tmp_path)

    def deliver(request):
        assert request.method == "GET" and str(request.url) == NOVEMBER_URL
        return httpx.Response(200, headers={"content-type": "application/pdf"}, content=publisher_pdf)

    def acquire():
        with httpx.Client(transport=httpx.MockTransport(deliver)) as transport:
            with SeedingHttpClient(settings, client=transport, receipt_store=store) as client:
                return acquire_november_release(client)

    with owned_schema() as (engine, _):
        Base.metadata.create_all(engine)
        with Session(engine) as session, session.begin():
            session.add(Country(iso_code="KEN", name="Kenya", currency="KES", timezone="Africa/Nairobi",
                                default_locale="en_KE"))
        yield engine, settings, store, acquire


def _snapshot(engine):
    with Session(engine) as session:
        return tuple(session.execute(select(model.__table__).order_by(model.id)).mappings().all()
                     for model in (EconomicIndicator, SourceDocument, Extraction))


def _register(review, payload):
    engine, settings, _, _ = review
    with Session(engine) as session, session.begin():
        session.execute(text("SET LOCAL TimeZone = 'America/Chicago'"))
        return persist_november_release(session, payload, settings, DomainRunContext(since=None, dry_run=False))


def test_actual_november_publication_preserves_three_bases_and_replays(review):
    engine, _, _, acquire = review
    first = _register(review, acquire())
    assert first["created"] == 3
    with Session(engine) as session:
        rows = session.scalars(select(EconomicIndicator)).all()
        evidence = qualify_rows(session, "economic_indicators", rows)
        expected_values = {YOY_TYPE: Decimal("7.6"), MOM_TYPE: Decimal("0.4"), INDEX_TYPE: Decimal("158.30")}
        assert {row.indicator_type: row.value for row in rows} == expected_values
        assert all(row.indicator_date == datetime(2026, 11, 30) for row in rows)
        for row in rows:
            proof = evidence[row.id][row.indicator_type]
            assert (proof["status"], proof["source_url"], proof["digest"]) == ("verified", NOVEMBER_URL, NOVEMBER_SHA256)
            assert proof["identity"]["period"] == "2026-11"
            assert proof["locator"]["page"] == (4 if row.indicator_type == INDEX_TYPE else 5)
    snapshot = _snapshot(engine)
    assert [len(table) for table in snapshot] == [3, 1, 1]
    assert _register(review, acquire()) == {"created": 0, "observation_ids": first["observation_ids"]}
    assert _snapshot(engine) == snapshot


@pytest.mark.parametrize("damage", ["month", "basis", "rebase", "digest", "wrong_rate"])
def test_altered_publication_does_not_replace_any_accepted_observation(review, damage):
    engine, _, _, acquire = review
    _register(review, acquire())
    before = _snapshot(engine)
    records = acquire()
    by_kind = {r["indicator_type"]: r for r in records}
    if damage == "month":
        by_kind[YOY_TYPE]["date"] = "2026-12-31"
    elif damage == "basis":
        by_kind[MOM_TYPE]["observation_basis"] = "annual_average"
    elif damage == "rebase":
        by_kind[INDEX_TYPE]["base_period"] = "2010-01"
    elif damage == "digest":
        by_kind[INDEX_TYPE]["source_evidence"][0]["_response_receipt"]["digest"] = "0" * 64
    else:
        by_kind[YOY_TYPE]["value"] = by_kind[MOM_TYPE]["value"]
    with pytest.raises(ValueError, match="refused"):
        _register(review, records)
    assert _snapshot(engine) == before


def test_conflicting_month_and_lost_bytes_leave_previous_state(review):
    engine, _, store, acquire = review
    with Session(engine) as session, session.begin():
        existing = EconomicIndicator(indicator_type=YOY_TYPE, indicator_date=datetime(2026, 11, 30),
                                     value=Decimal("7.5"), unit="percent")
        session.add(existing)
    before = _snapshot(engine)
    with pytest.raises(ValueError, match="Existing November observation conflicts"):
        _register(review, acquire())
    assert _snapshot(engine) == before

    # Retry on a fresh register to exercise failure after the new rows have
    # been staged. The persistence adapter rechecks the retained bytes.
    with Session(engine) as session, session.begin():
        session.delete(session.scalar(select(EconomicIndicator)))
    records = acquire()
    store._path(NOVEMBER_SHA256).unlink()
    with pytest.raises(ValueError, match="refused|conflicts"):
        _register(review, records)
    assert [len(table) for table in _snapshot(engine)] == [0, 0, 0]


def test_concurrent_repeat_shares_one_publication(review):
    engine, _, _, acquire = review
    payloads = [acquire(), acquire()]
    start = Barrier(2, timeout=10)

    def ingest(payload):
        start.wait()
        return _register(review, payload)

    with ThreadPoolExecutor(max_workers=2) as pool:
        first, second = pool.map(ingest, payloads)
    assert sorted((first["created"], second["created"])) == [0, 3]
    assert first["observation_ids"] == second["observation_ids"]
    assert [len(table) for table in _snapshot(engine)] == [3, 1, 1]


@pytest.fixture
def operator(review, monkeypatch, tmp_path, capsys):
    engine, _, _, _ = review
    settings = SeedingSettings(http_cache_enabled=False, storage_path=tmp_path / "configured")
    store = command.configured_receipt_store(settings)
    receipt_reads = []
    publisher_requests = []
    read_only = []
    plan = command._plan
    pdf = Path(os.environ["KNBS_NOVEMBER_TEST_PDF"]).read_bytes()

    def deliver(request):
        assert request.method == "GET" and str(request.url) == NOVEMBER_URL
        publisher_requests.append(request.method)
        return httpx.Response(200, headers={"content-type": "application/pdf"}, content=pdf)

    def check_plan(session, settings):
        read_only.append(session.scalar(text("SHOW transaction_read_only")))
        return plan(session, settings)

    def store_for_apply(settings):
        receipt_reads.append(settings.receipt_storage_backend)
        return store

    monkeypatch.setattr(command, "SessionLocal", sessionmaker(bind=engine, autoflush=False))
    monkeypatch.setattr(command, "SeedingSettings", lambda: settings)
    monkeypatch.setattr(command, "_plan", check_plan)
    monkeypatch.setattr(command, "configured_receipt_store", store_for_apply)
    monkeypatch.setattr(command, "SeedingHttpClient", lambda settings, receipt_store: SeedingHttpClient(
        settings, client=httpx.Client(transport=httpx.MockTransport(deliver)), receipt_store=receipt_store))

    def record_october():
        original = _widget_record(monkeypatch, store)
        with Session(engine) as session, session.begin():
            stats = persist_economic_records(session, [original], settings, DomainRunContext(since=None, dry_run=False))
            assert stats.created == 1 and not stats.errors

    def invoke(*args, status=0):
        assert command.main(list(args)) == status
        return json.loads(capsys.readouterr().out)

    record_october()
    return engine, invoke, store, read_only, receipt_reads, publisher_requests, record_october


def test_operator_preview_apply_and_no_op_replay(operator):
    engine, invoke, _, read_only, receipt_reads, publisher_requests, _ = operator
    before = _snapshot(engine)
    preview = invoke()
    assert read_only == ["on"] and not receipt_reads
    assert _snapshot(engine) == before
    assert preview["plan"]["prior_comparator"]["value"] == "7.32"
    assert preview["plan"]["prior_comparator"]["receipt_id"] == before[2][0]["id"]
    assert [(row["measure"], row["date"], row["value"], row["locator"]["page"])
            for row in preview["plan"]["observations"]] == [
                (YOY_TYPE, "2026-11-30", "7.6", 5), (MOM_TYPE, "2026-11-30", "0.4", 5),
                (INDEX_TYPE, "2026-11-30", "158.30", 4),
            ]
    assert preview["plan"]["publication"]["sha256"] == NOVEMBER_SHA256
    assert preview["plan"]["publication"]["receipt_id"] is None

    applied = invoke("--apply", preview["preview_sha256"])
    assert applied["status"] == "applied" and applied["created"] == 3
    assert read_only == ["on", "off"] and receipt_reads == ["local"]
    assert publisher_requests == ["GET", "GET"]
    after = _snapshot(engine)
    assert [len(table) for table in after] == [4, 2, 2]
    assert all(table[:1] == original for table, original in zip(after, before, strict=True))
    assert applied["publication"]["source_document_id"] == after[1][-1]["id"]
    assert applied["publication"]["receipt_id"] == after[2][-1]["id"]

    assert invoke("--apply", preview["preview_sha256"], status=1)["status"] == "refused"
    replay = invoke()
    assert replay["plan"]["created_on_apply"] == 0
    repeated = invoke("--apply", replay["preview_sha256"])
    assert repeated["status"] == "unchanged" and repeated["created"] == 0
    assert repeated["publication"] == applied["publication"] and repeated["observations"] == applied["observations"]
    assert publisher_requests == ["GET", "GET", "GET"]
    assert _snapshot(engine) == after


def test_operator_refuses_a_changed_prior_receipt_identity(operator):
    engine, invoke, _, _, receipt_reads, publisher_requests, record_october = operator
    preview = invoke()
    with Session(engine) as session, session.begin():
        session.delete(session.scalar(select(EconomicIndicator)))
    record_october()
    changed = _snapshot(engine)
    actual = invoke()
    assert actual["plan"]["prior_comparator"]["value"] == "7.32"
    assert actual["plan"]["prior_comparator"]["receipt_id"] != preview["plan"]["prior_comparator"]["receipt_id"]
    assert invoke("--apply", preview["preview_sha256"], status=1) == {
        "status": "refused", "reason": "Approval fingerprint differs from the current preview",
    }
    assert not receipt_reads and publisher_requests == ["GET", "GET"]
    assert _snapshot(engine) == changed


def test_operator_rolls_back_on_late_custody_loss(operator, monkeypatch):
    engine, invoke, store, _, _, _, _ = operator
    preview = invoke()
    before = _snapshot(engine)
    retained_read = store.read
    november_reads = []

    def lose_after_capture(digest):
        if digest == NOVEMBER_SHA256:
            november_reads.append(digest)
            if len(november_reads) == 2:
                store._path(digest).unlink()
        return retained_read(digest)

    monkeypatch.setattr(store, "read", lose_after_capture)
    assert invoke("--apply", preview["preview_sha256"], status=1)["status"] in ("refused", "failed")
    assert len(november_reads) >= 2
    assert _snapshot(engine) == before



def test_cbk_november_rounding_replay_preserves_verified_direct_knbs(review, monkeypatch):
    engine, settings, store, acquire = review
    assert _register(review, acquire())["created"] == 3
    accepted = _snapshot(engine)
    table = json.loads(WIDGET)
    table["data"].insert(0, ["2026", "November", "5.93", "7.63"])
    table["recordsTotal"] = table["recordsFiltered"] = len(table["data"])
    cbk = _widget_record(monkeypatch, store, body=json.dumps(table).encode(), period="2026-11")
    assert cbk.value == Decimal("7.63")
    with Session(engine) as session, session.begin():
        stats = persist_economic_records(session, [cbk], settings, DomainRunContext(None, False))
        assert stats.errors == [] and stats.created == stats.updated == 0
    assert _snapshot(engine) == accepted

    table["data"][0][3] = "7.65"
    conflict = _widget_record(monkeypatch, store, body=json.dumps(table).encode(), period="2026-11")
    with Session(engine) as session, session.begin():
        stats = persist_economic_records(session, [conflict], settings, DomainRunContext(None, False))
        assert stats.errors and "conflicts with the stored month" in stats.errors[0]
    assert _snapshot(engine) == accepted
