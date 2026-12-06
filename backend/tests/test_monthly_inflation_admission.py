"""Native monthly inflation writes through the disposable PostgreSQL fixture."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from threading import Barrier
from types import SimpleNamespace
import json

import httpx
import pytest
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from models import Base, Country, EconomicIndicator, Entity, Extraction, SourceDocument
from seeding.config import SeedingSettings
from seeding.domains.economic_indicators import cbk_inflation, parser, writer
from seeding.types import DomainRunContext
from services.figure_qualification import qualify_rows
from services.receipt_store import LocalReceiptStore
from services.response_receipts import response_receipt
from tests.acceptance_owned_pg import owned_schema


CBK_FIXTURE = Path(__file__).parent / "fixtures" / "cbk"
WIDGET = (CBK_FIXTURE / "inflation_widget_2026-12-05.json").read_bytes()
CBK_WIDGET_URL = "https://centralbank.go.ke/wp-admin/admin-ajax.php"


@pytest.fixture(scope="module")
def monthly_pg():
    with owned_schema() as (engine, _):
        Base.metadata.create_all(engine, tables=[Country.__table__, Entity.__table__, SourceDocument.__table__,
                                                 Extraction.__table__, EconomicIndicator.__table__])
        yield engine


@pytest.fixture
def cohort(monthly_pg):
    with Session(monthly_pg) as db, db.begin():
        for model in (EconomicIndicator, Extraction, SourceDocument, Country):
            db.execute(model.__table__.delete())
        db.add(Country(iso_code="KEN", name="Kenya", currency="KES", timezone="Africa/Nairobi",
                       default_locale="en_KE"))
    return monthly_pg


def _widget_record(monkeypatch, store, *, body=WIDGET, period="2026-10"):
    response = httpx.Response(200, content=body, headers={"content-type": "application/json"},
                              request=httpx.Request("POST", CBK_WIDGET_URL))
    monkeypatch.setattr(cbk_inflation, "fetch_inflation_response", lambda: response)
    fetched = cbk_inflation.fetch_cbk_inflation(SimpleNamespace(receipt_store=store))
    return parser.parse_economic_payload([r for r in fetched.records if r["reference_month"] == period])[0]


def _legacy_record(store):
    body = (CBK_FIXTURE / "inflation_rates_2026-09-26.html").read_bytes()
    response = httpx.Response(200, content=body, headers={"content-type": "text/html"},
                              request=httpx.Request("GET", cbk_inflation.CBK_INFLATION_URL))
    captured = response_receipt(response, store, source_kind="web")
    result = cbk_inflation.parse_cbk_inflation(response.text, captured, source_bytes=body)
    return parser.parse_economic_payload([r for r in result.records if r["reference_month"] == "2026-08"])[0]


def _persist(session, record):
    return writer.persist_economic_records(session, [record], SeedingSettings(),
                                           DomainRunContext(since=None, dry_run=False))


def _snapshot(session):
    return [session.execute(select(model.__table__).order_by(model.id)).mappings().all()
            for model in (EconomicIndicator, SourceDocument, Extraction)]


@pytest.mark.parametrize("legacy, date, rate", [
    (False, datetime(2026, 10, 31), Decimal("7.32")),
    (True, datetime(2026, 8, 31), Decimal("6.59")),
])
def test_admit_legacy_and_current_cbk_at_utc_month_end(cohort, monkeypatch, tmp_path, legacy, date, rate):
    store = LocalReceiptStore(tmp_path)
    record = _legacy_record(store) if legacy else _widget_record(monkeypatch, store)
    with Session(cohort) as db, db.begin():
        db.execute(text("SET LOCAL TIME ZONE 'America/Chicago'"))
        result = _persist(db, record)
        assert result.created == 1 and result.errors == []
    with Session(cohort) as db:
        row = db.scalars(select(EconomicIndicator)).one()
        assert row.indicator_date == date and row.value == rate
        assert qualify_rows(db, "economic_indicators", [row])[row.id][row.indicator_type]["status"] == "verified"


def test_refuses_relabelled_or_corrupted_cells_without_changing_rate_or_receipt(cohort, monkeypatch, tmp_path):
    store = LocalReceiptStore(tmp_path)
    with Session(cohort) as db, db.begin():
        result = _persist(db, _widget_record(monkeypatch, store))
        assert result.created == 1 and result.errors == []

    changed_month = _widget_record(monkeypatch, store)
    changed_month.indicator_date = datetime(2026, 11, 30, tzinfo=timezone.utc)
    changed_month.metadata["reference_month"] = "2026-11"
    wrong_basis = _widget_record(monkeypatch, store)
    wrong_basis.metadata["observation_basis"] = "modelled"
    wrong_frequency = _widget_record(monkeypatch, store)
    wrong_frequency.metadata["frequency"] = "annual"
    changed_digest = _widget_record(monkeypatch, store)
    changed_digest.metadata["source_evidence"][0]["_response_receipt"]["digest"] = "0" * 64
    changed_value = _widget_record(monkeypatch, store)
    changed_value.value = Decimal("0.40")
    wrong_series = _widget_record(monkeypatch, store)
    wrong_series.indicator_type = "inflation_rate"
    changed_locator = _widget_record(monkeypatch, store)
    changed_locator.metadata["source_evidence"][0]["locator"]["json_pointer"] = "/data/0/2"

    with Session(cohort) as db, db.begin():
        before = _snapshot(db)
        for candidate in (changed_month, wrong_basis, wrong_frequency, changed_digest, changed_value, wrong_series,
                          changed_locator):
            result = _persist(db, candidate)
            assert result.skipped == 1 and result.created == result.updated == 0 and result.errors
            assert _snapshot(db) == before
    with Session(cohort) as db:
        assert _snapshot(db) == before


def test_reissued_cbk_table_is_a_noop_for_same_value_but_conflict_for_change(cohort, monkeypatch, tmp_path):
    store = LocalReceiptStore(tmp_path)
    with Session(cohort) as db, db.begin():
        assert _persist(db, _widget_record(monkeypatch, store)).created == 1

    table = json.loads(WIDGET)
    table["data"][0][2] = "5.68"  # A digest change outside the monthly rate cell.
    same = _widget_record(monkeypatch, store, body=json.dumps(table).encode())
    table["data"][0][3] = "7.33"  # A qualifying new acquisition with a changed cell, not a raw tamper.
    different = _widget_record(monkeypatch, store, body=json.dumps(table).encode())
    with Session(cohort) as db, db.begin():
        before = _snapshot(db)
        unchanged = _persist(db, same)
        assert unchanged.errors == [] and unchanged.created == unchanged.updated == 0
        conflict = _persist(db, different)
        assert conflict.errors and "conflicts with the stored month" in conflict.errors[0]
        assert _snapshot(db) == before


def test_equal_replay_keeps_evidence_attached_by_another_transaction(cohort, monkeypatch, tmp_path):
    store = LocalReceiptStore(tmp_path)
    with Session(cohort) as peer, peer.begin():
        assert _persist(peer, _widget_record(monkeypatch, store)).created == 1
        row = peer.scalar(select(EconomicIndicator))
        row_id = row.id
        row.meta = {key: value for key, value in row.meta.items() if key != "source_evidence"}

    with Session(cohort) as replay:
        held = replay.get(EconomicIndicator, row_id)
        assert "source_evidence" not in held.meta
        with Session(cohort) as peer, peer.begin():
            assert _persist(peer, _widget_record(monkeypatch, store)).updated == 1
        with Session(cohort) as peer:
            accepted = _snapshot(peer)

        table = json.loads(WIDGET)
        table["data"][0][2] = "5.68"
        candidate = _widget_record(monkeypatch, store, body=json.dumps(table).encode())
        assert candidate.value == Decimal("7.32")
        result = _persist(replay, candidate)
        replay.commit()

    with Session(cohort) as peer:
        assert _snapshot(peer) == accepted
    assert result.errors == [] and result.created == result.updated == result.skipped == 0


@pytest.mark.parametrize("model, attribute, stale_value", [
    (SourceDocument, "publisher", "Unreviewed publisher"),
    (Extraction, "extracted_json", {}),
])
def test_equal_replay_reads_current_publisher_and_receipt_context(
    cohort, monkeypatch, tmp_path, model, attribute, stale_value,
):
    store = LocalReceiptStore(tmp_path)
    with Session(cohort) as peer, peer.begin():
        assert _persist(peer, _widget_record(monkeypatch, store)).created == 1
        # Model a session that loaded outdated context before a repair. This
        # changes only the disposable fixture, not the writer's receipt policy.
        context = peer.scalar(select(model))
        context_id, original = context.id, getattr(context, attribute)
        setattr(context, attribute, stale_value)

    with Session(cohort) as replay:
        held = replay.get(model, context_id)
        assert getattr(held, attribute) == stale_value
        with Session(cohort) as peer, peer.begin():
            setattr(peer.get(model, context_id), attribute, original)
        with Session(cohort) as peer:
            accepted = _snapshot(peer)

        result = _persist(replay, _widget_record(monkeypatch, store))
        replay.commit()

    with Session(cohort) as peer:
        assert _snapshot(peer) == accepted
    assert result.errors == [] and result.created == result.updated == result.skipped == 0


def test_historically_shifted_but_verified_month_preserves_original_row(cohort, monkeypatch, tmp_path):
    store = LocalReceiptStore(tmp_path)
    with Session(cohort) as db, db.begin():
        assert _persist(db, _widget_record(monkeypatch, store)).created == 1
        row = db.scalars(select(EconomicIndicator)).one()
        # Mirror a historical non-UTC database timestamp cast. Replaying the
        # verified month must neither create a duplicate nor move the old row.
        row.indicator_date = datetime(2026, 10, 30, 19)
    with Session(cohort) as db, db.begin():
        before = _snapshot(db)
        result = _persist(db, _widget_record(monkeypatch, store))
        assert result.created == result.updated == 0 and result.errors == []
        assert _snapshot(db) == before


def test_retention_failure_during_write_rolls_back_new_source_and_extraction(cohort, monkeypatch, tmp_path):
    store = LocalReceiptStore(tmp_path)
    record = _widget_record(monkeypatch, store)

    def missing(_):
        raise FileNotFoundError("late retained-object failure")

    monkeypatch.setattr(store, "read", missing)
    with Session(cohort) as db, db.begin():
        result = _persist(db, record)
        assert result.skipped == 1 and "stored publisher cell failed qualification" in result.errors[0]
    with Session(cohort) as db:
        assert _snapshot(db) == [[], [], []]


def test_two_transactions_cannot_insert_the_same_national_month(cohort, monkeypatch, tmp_path):
    store = LocalReceiptStore(tmp_path)
    candidates = [_widget_record(monkeypatch, store) for _ in range(2)]
    ready = Barrier(2)

    def save(candidate):
        with Session(cohort) as db, db.begin():
            ready.wait(timeout=5)
            stats = _persist(db, candidate)
            assert stats.errors == []
            return stats.created, stats.updated

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(save, candidates)) == [(0, 0), (1, 0)]
    with Session(cohort) as db:
        assert [len(rows) for rows in _snapshot(db)] == [1, 1, 1]
