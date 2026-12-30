"""County "health budgets" made by a formula are deleted and cannot return (#1324, E9)."""

from __future__ import annotations

import json
from collections import defaultdict
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

import pytest
from models import BudgetLine, Entity, EntityType, FiscalPeriod, SourceDocument
from seeding import freshness
from seeding.config import SeedingSettings
from seeding.domains import counties_budget
from seeding.domains.counties_budget import fetcher, parser, writer
from seeding.types import DomainRunContext

BACKEND = Path(__file__).resolve().parents[1]
SPLIT = {"Health Services": 25, "Education": 20, "Roads and Public Works": 15, "Water and Sanitation": 10,
         "Agriculture": 8, "Administration": 7, "Trade and Industry": 5, "Environment": 4,
         "Social Services": 3, "Other": 3}


def _split(total):
    return {name: (Decimal(total) * share / 100).quantize(Decimal("0.01")) for name, share in SPLIT.items()}


@pytest.fixture()
def county(db_session, seed_country):
    entity = Entity(country_id=seed_country.id, type=EntityType.COUNTY, slug="baringo-county",
                    canonical_name="Baringo County")
    year = FiscalPeriod(country_id=seed_country.id, label="FY2023/24", start_date=datetime(2023, 7, 1),
                        end_date=datetime(2024, 6, 30))
    document = SourceDocument(country_id=seed_country.id, publisher="Controller of Budget", title="CBIRR", doc_type="BUDGET",
                              url="https://cob.go.ke/reports/consolidated-county-budget-implementation-review-reports/",
                              fetch_date=datetime.now(timezone.utc))
    db_session.add_all([entity, year, document])
    db_session.flush()

    def add(amounts, doc=document):
        for category, amount in amounts.items():
            db_session.add(BudgetLine(entity_id=entity.id, period_id=year.id, source_document_id=doc.id,
                                      category=category, allocated_amount=amount, currency="KES"))
        db_session.commit()

    return SimpleNamespace(add=add, entity=entity, year=year, document=document)


def _run(session, tmp_path, monkeypatch, *, dry_run=False):
    """The nightly domain on a night the publisher cannot be reached."""
    def unreachable(*_a, **_k):
        raise fetcher.CobSourceUnreachable("certificate has expired")

    monkeypatch.setattr(fetcher, "_fetch_from_cob_county_pdf", unreachable)
    freshness.reset("counties_budget")
    settings = SeedingSettings(cache_path=tmp_path, storage_path=tmp_path)
    return counties_budget.run(session, settings, DomainRunContext(since=None, dry_run=dry_run))


def test_the_repository_holds_no_formula_made_budgets():
    groups = defaultdict(dict)
    for row in json.loads((BACKEND / "seeding" / "real_data" / "budgets.json").read_text()):
        groups[(row["entity_slug"], row["fiscal_year"])][row["category"]] = Decimal(str(row["allocated_amount"]))
    made_up = [key for key, rows in groups.items() if set(rows) == set(SPLIT) and all(
        abs(rows[name] - sum(rows.values()) * share / 100) <= 1 for name, share in SPLIT.items())]
    assert made_up == []


def test_a_night_without_the_publisher_writes_no_county_budgets(db_session, county, tmp_path, monkeypatch):
    result = _run(db_session, tmp_path, monkeypatch)
    assert db_session.query(BudgetLine).count() == 0
    assert result.errors and "certificate has expired" in result.errors[0]
    state = freshness.get("counties_budget")
    assert (state["mode"], state["reason"]) == ("refused", "source_unreachable")


def test_the_stored_formula_rows_are_deleted_even_when_the_fetch_fails(db_session, county, tmp_path, monkeypatch):
    county.add(_split("6370000000.37"))
    county.add({"Total": 9_540_000_000, "Development": 3_100_000_000})
    result = _run(db_session, tmp_path, monkeypatch)
    assert {line.category for line in db_session.query(BudgetLine)} == {"Total", "Development"}
    assert result.metadata["formula_rows_removed"] == {"rows": 10, "counties": 1, "periods": 1, "dry_run": False}


def test_a_dry_run_counts_them_and_deletes_nothing(db_session, county, tmp_path, monkeypatch):
    county.add(_split(6_370_000_000))
    result = _run(db_session, tmp_path, monkeypatch, dry_run=True)
    assert db_session.query(BudgetLine).count() == 10
    assert result.metadata["formula_rows_removed"]["rows"] == 10


@pytest.mark.parametrize("change", [
    {"Health Services": Decimal("1592500002.00")},  # KES 2 from the formula: a report could have printed it
    {"Education": None},
    {"Tourism": Decimal(5)},
])
def test_rows_that_are_not_exactly_the_split_are_left_alone(db_session, county, tmp_path, monkeypatch, change):
    rows = {**_split(6_370_000_000), **change}
    if None in rows.values():
        rows = {k: v for k, v in rows.items() if v is not None}
    county.add(rows)
    _run(db_session, tmp_path, monkeypatch)
    kept = db_session.query(BudgetLine).count()
    # An extra category is its own reported row; the ten beside it are still the split.
    assert kept == (1 if "Tourism" in change else len(rows))


def test_the_split_is_refused_from_any_dataset(db_session, county, tmp_path):
    payload = [{"entity_slug": "baringo-county", "entity": "Baringo", "fiscal_year": "2027/28", "category": name,
                "start_date": "2027-07-01", "end_date": "2028-06-30", "allocated_amount": str(amount),
                "source_url": "https://example.org/budgets.json"} for name, amount in _split(7_000_000_000).items()]
    result = writer.persist_budget_records(
        db_session, parser.parse_budget_payload(payload), SeedingSettings(cache_path=tmp_path),
        DomainRunContext(since=None, dry_run=False))
    assert db_session.query(BudgetLine).count() == 0
    assert "split by a fixed formula" in result.errors[0]


def test_bootstrap_makes_no_county_budget(monkeypatch):
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import bootstrap
    from models import Base

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    make = sessionmaker(bind=engine)
    monkeypatch.setattr(bootstrap, "SessionLocal", make)
    bootstrap.initialize_reference_data()
    with make() as session:
        assert session.query(Entity).filter(Entity.type == EntityType.COUNTY).count() == 47
        lines = session.query(BudgetLine).join(Entity, Entity.id == BudgetLine.entity_id)
        assert lines.filter(Entity.type == EntityType.COUNTY).count() == 0
