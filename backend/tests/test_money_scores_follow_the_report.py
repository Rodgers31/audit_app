"""A county's money score comes out of the report readers see, and not from what the night wrote before the owner looked."""
import copy
import json
from datetime import datetime
from pathlib import Path

import pytest

from models import BudgetLine, Entity, EntityType, FiscalPeriod
from services import budget_records as records

LIVE = json.loads((Path(__file__).parent / "fixtures" / "money_scores_2027_01_02.json").read_text())
STORED = {"total_allocated": 1, "total_spent": 2, "pending_bills": 3, "own_source_target": 4, "own_source_actual": 5}


def test_all_47_scores_are_what_the_site_showed_on_2_january_2027():
    """Every part of every score, its figures and what it was worked out from."""
    from main import county_financial_health

    assert len(LIVE) == 47
    for name, was in LIVE.items():
        given = records.county_score(f"{name} County", None, **STORED)
        figures = given["figures"]
        score = county_financial_health(audit_status=was["parts"].get("audit_opinion", {}).get("observed"), **figures)
        assert (score["score"], score["letter"]) == (was["score"], was["letter"]), name
        assert {part["name"]: {"score": part["score"], "observed": part["observed"]} for part in score["components"]} == was["parts"], name
        assert (figures["total_allocated"], figures["total_spent"], figures["pending_bills"], given["basis"]) == (
            was["given"], was["spent"], was["unpaid_bills"], was["own_money_basis"]), name
        assert figures["own_source_actual"] == pytest.approx(was["own_money_received"], abs=0.001), name
        assert figures["own_source_target"] == pytest.approx(was["own_money_aim"], abs=0.001), name


def test_the_score_keeps_to_money_received_and_not_to_what_the_pages_call_raised():
    """Mombasa raised 251.9 of every 100 it aimed for, counting bills it sent out. It received 74.1."""
    row = records.newest_full_year("county")["tables"]["own_income"]["rows"]["mombasa"]
    figures = records.county_score("Mombasa County", None, **STORED)["figures"]
    assert round(100 * row["raised"] / row["target"], 1) == 251.9
    assert round(100 * figures["own_source_actual"] / figures["own_source_target"], 1) == 74.1


def test_an_older_year_comes_from_our_own_table_and_a_newer_one_has_no_score():
    newest = records.newest_full_year("county")["year"]
    assert records.county_score("Kisumu County", "2023/24", **STORED) == {"figures": STORED, "sources": {}, "basis": None}
    assert records.county_score("Kisumu County", newest, **STORED) == records.county_score("Kisumu County", None, **STORED)
    assert set(records.county_score("Kisumu County", "2027/28", **STORED)["figures"].values()) == {None}


def test_a_county_the_report_leaves_out_has_no_figures_of_our_own_in_its_place(monkeypatch):
    report = copy.deepcopy(records.newest_full_year("county"))
    del report["money_score"]["kisumu"]
    monkeypatch.setattr(records, "newest_full_year", lambda level: report)
    assert set(records.county_score("Kisumu County", None, **STORED)["figures"].values()) == {None}


# ── The three addresses that give a score ────────────────────────────────────

@pytest.fixture
def kisumu(db_session, seed_country, seed_source_doc):
    """Our own table has another budget for the newest year: what a night writes before the owner looked."""
    county = Entity(country_id=seed_country.id, type=EntityType.COUNTY, canonical_name="Kisumu County", slug="kisumu-county")
    period = FiscalPeriod(country_id=seed_country.id, label="FY2025/26", start_date=datetime(2025, 7, 1), end_date=datetime(2026, 6, 30))
    db_session.add_all([county, period])
    db_session.flush()
    for category, allocated, spent in (("Total", 10_000_000, 1_000_000), ("Own Source Revenue", 1_000_000, 10_000)):
        db_session.add(BudgetLine(entity_id=county.id, period_id=period.id, source_document_id=seed_source_doc.id, category=category,
                                  allocated_amount=allocated, actual_spent=spent, currency="KES", page_ref="p.1"))
    db_session.flush()
    return county


def health_of(client):
    found = client.get("/api/v1/counties/kisumu-county/comprehensive").json()
    return next(value for value in found.values() if isinstance(value, dict) and "unavailable_inputs" in value)


def test_the_list_the_county_and_its_page_all_go_by_the_report(client, db_session, kisumu):
    from main import clear_all_caches

    clear_all_caches()
    listed = next(row for row in client.get("/api/v1/counties").json() if row["name"] == "Kisumu")["financial_health_score"]
    one = client.get("/api/v1/counties/042").json()["financial_health_score"]
    health = health_of(client)
    assert listed == one == health["score"] == LIVE["Kisumu"]["score"]
    parts = {part["name"]: part for part in health["components"]}
    url = records.newest_full_year("county")["url"]
    assert all(parts[name]["source_url"] == url and parts[name]["source_period"] == "FY2025/26"
               for name in ("budget_absorption", "own_source_revenue", "pending_bills"))
    assert parts["pending_bills"]["as_at"] == "2026-06-30"


def test_another_report_on_the_site_changes_all_three_together(client, db_session, kisumu, monkeypatch):
    from main import clear_all_caches

    report = copy.deepcopy(records.newest_full_year("county"))
    report["tables"]["budget"]["rows"]["kisumu"]["spent"] //= 2
    monkeypatch.setattr(records, "newest_full_year", lambda level: report)
    clear_all_caches()
    listed = next(row for row in client.get("/api/v1/counties").json() if row["name"] == "Kisumu")["financial_health_score"]
    one = client.get("/api/v1/counties/042").json()["financial_health_score"]
    assert listed == one == health_of(client)["score"] < LIVE["Kisumu"]["score"]
