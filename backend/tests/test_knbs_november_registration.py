"""Replay the original KNBS bulletin and compare the persisted observations."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from decimal import Decimal
import os
from pathlib import Path
from threading import Barrier

import httpx
import pytest
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from models import Base, Country, EconomicIndicator, Extraction, SourceDocument
from seeding.config import SeedingSettings
from seeding.http_client import SeedingHttpClient
from seeding.knbs_november_inflation import (
    INDEX_TYPE, MOM_TYPE, NOVEMBER_SHA256, NOVEMBER_URL, YOY_TYPE, acquire_november_release,
)
from seeding.knbs_november_registration import persist_november_release
from seeding.types import DomainRunContext
from services.figure_qualification import qualify_rows
from services.receipt_store import LocalReceiptStore
from tests.acceptance_owned_pg import owned_schema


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
