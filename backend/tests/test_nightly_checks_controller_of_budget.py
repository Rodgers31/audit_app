"""The two nightly checks for the Controller of Budget's figures (#1324)."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

import httpx
import pytest
import yaml
from models import (
    BudgetLine, DebtCategory, Entity, EntityType, FiscalPeriod, Loan, SourceDocument,
)
from seeding.nightly_checks import Gap
from seeding.nightly_checks import check_not_published_is_true as blanks
from seeding.nightly_checks import check_tables_add_up as sums
from services import budget_records

REPORT = budget_records.load("county_2025_26")
LINK = '<a onclick="location.href=\'https://cob.go.ke/download/{}/?wpdmdl={}\'">Download</a>'
COUNTY_Q1 = LINK.format("county-governments-budget-implementation-review-report-first-quarter-of-fy-2026-27-october-2026", 16495)
COUNTY_YEAR = LINK.format("county-governments-budget-implementation-review-report-for-the-financial-year-2025-26", 16482)
NATIONAL_Q1 = LINK.format("national-government-budget-implementation-review-report-first-three-months-fy-2026-27", 16492)


def _site(county, national=NATIONAL_Q1):
    return lambda url: national if "national" in url else county


@pytest.fixture()
def stored(db_session, seed_country):
    """The report's 47 counties, stored the way the nightly stores them."""
    now = datetime(2026, 12, 22, tzinfo=timezone.utc)
    year = FiscalPeriod(country_id=seed_country.id, label="FY2025/26", start_date=datetime(2025, 7, 1), end_date=datetime(2026, 6, 30))
    document = SourceDocument(country_id=seed_country.id, publisher="Office of the Controller of Budget (OCOB)",
                              title="Controller of Budget County BIRR FY2025/26", url=REPORT["url"], fetch_date=now, doc_type="BUDGET")
    db_session.add_all([year, document])
    db_session.flush()
    for slug, row in REPORT["tables"]["budget"]["rows"].items():
        county = Entity(country_id=seed_country.id, type=EntityType.COUNTY, slug=f"{slug}-county",
                        canonical_name=f"{budget_records.county_name(slug)} County")
        db_session.add(county)
        db_session.flush()
        db_session.add(BudgetLine(entity_id=county.id, period_id=year.id, source_document_id=document.id, category="Total",
                                  allocated_amount=row["budget"], actual_spent=row["spent"], currency="KES", page_ref="p.43"))
        owed = REPORT["tables"]["unpaid_bills"]["rows"][slug]["total"]
        if owed is not None:
            db_session.add(Loan(entity_id=county.id, lender="Suppliers", debt_category=DebtCategory.PENDING_BILLS,
                                principal=owed, outstanding=owed, issue_date=now, currency="KES", source_document_id=document.id,
                                provenance={"category": "county", "publication": "cob_cbirr_year_end", "as_at": "2026-06-30",
                                            "fiscal_year": "2025/26", "table": "Table 2.10", "source_url": REPORT["url"]}))
    db_session.commit()
    return db_session


# ── "Not published" is true ─────────────────────────────────────────────────

def test_nothing_is_reported_when_the_site_shows_what_the_report_prints(stored):
    assert blanks.dropped_figures(stored) == []


def test_figures_the_report_prints_and_the_site_drops_are_named(stored):
    line = stored.query(BudgetLine).join(Entity, Entity.id == BudgetLine.entity_id).filter(Entity.slug == "baringo-county").one()
    line.actual_spent = None
    loan = stored.query(Loan).join(Entity, Entity.id == Loan.entity_id).filter(Entity.slug == "siaya-county").one()
    stored.delete(loan)
    stored.commit()
    rate, bills = blanks.dropped_figures(stored)
    assert "spending rate: missing on the site for 1 county (Baringo)" in rate and "Table 2.5, PDF page 43" in rate
    assert "unpaid bills: missing on the site for 1 county (Siaya)" in bills and "Table 2.10, PDF page 51" in bills


def test_the_blank_that_hid_all_47_rates_is_caught(stored, monkeypatch):
    """What readers saw: every rate stored, none shown, because of the publisher's name."""
    from services import entity_financials

    monkeypatch.setattr(entity_financials, "is_controller_of_budget", lambda name: name == "Controller of Budget County")
    assert "missing on the site for 47 counties (Baringo, Bomet, Bungoma and 44 more)" in blanks.dropped_figures(stored)[0]


def test_nandi_really_has_no_total_so_its_blank_is_no_problem(stored):
    assert REPORT["tables"]["unpaid_bills"]["rows"]["nandi"]["total"] is None
    assert not any("Nandi" in p for p in blanks.dropped_figures(stored))


def test_an_empty_database_is_not_a_pass(db_session, seed_country):
    assert blanks.dropped_figures(db_session) == [
        "The database holds no counties, so nothing could be compared with the report."]


def test_a_newer_report_is_reported_and_ours_is_not():
    assert blanks.newer_reports(_site(COUNTY_Q1 + COUNTY_YEAR)) == []
    half = LINK.format("county-governments-budget-implementation-review-report-first-half-of-fy-2026-27", 16700)
    found = blanks.newer_reports(_site(COUNTY_Q1 + half))
    assert found == ["The Controller of Budget has a newer county report, for the first half of 2026/27. "
                     "Read it before saying a figure isn't published."]


def test_a_list_that_cannot_be_read_is_not_a_pass():
    def down(_url):
        raise ConnectionError("connection timed out")

    assert len(blanks.newer_reports(down)) == 2
    # What cob.go.ke really answered on 23 December 2026: 200, and nothing in it.
    assert len(blanks.newer_reports(lambda _url: "")) == 2


@pytest.mark.parametrize("status,text,gap", [
    (403, "Forbidden", True), (502, "Bad gateway", True),
    (200, "", True), (200, "<title>One moment, please...</title>", True),
    (404, "Not found", False), (200, "<title>County Reports - Office of the Controller of Budget</title>", False),
])
def test_only_a_list_the_site_did_not_serve_us_is_a_gap(monkeypatch, status, text, gap):
    monkeypatch.setattr(httpx, "get", lambda url, **_: httpx.Response(
        status, request=httpx.Request("GET", url), text=text))
    found = blanks.newer_reports()
    assert len(found) == 2 and all(isinstance(line, Gap) is gap for line in found)


def test_one_address_that_answered_badly_is_enough_for_a_problem(monkeypatch):
    def get(url, **_):
        return httpx.Response(404 if "/reports/" in url else 502, request=httpx.Request("GET", url))
    monkeypatch.setattr(httpx, "get", get)
    assert not any(isinstance(line, Gap) for line in blanks.newer_reports())


def test_a_slow_site_is_waited_for_inside_the_steps_own_limit(monkeypatch):
    """26 December 2026: 27 seconds to connect and 33 to answer, and the check gave up at 15."""
    waits = []

    def slow(url, *, timeout, **_):
        waits.append(timeout)
        if timeout < 45:
            raise httpx.ConnectTimeout("_ssl.c:994: The handshake operation timed out")
        return httpx.Response(200, request=httpx.Request("GET", url), text=NATIONAL_Q1 if "national" in url else COUNTY_Q1)

    monkeypatch.setattr(httpx, "get", slow)
    assert blanks.newer_reports() == []
    # The county and national lists are read side by side, and each may try both its addresses.
    workflow = yaml.safe_load((Path(__file__).parents[2] / ".github/workflows/seed.yml").read_text())
    [step] = [s for job in workflow["jobs"].values() for s in job.get("steps", []) if s.get("id") == "nightly_checks"]
    addresses = max(map(len, blanks._LISTS.values()))
    assert max(waits) * addresses + 60 <= step["timeout-minutes"] * 60


@pytest.mark.parametrize("slug,expected", [
    ("county-governments-budget-implementation-review-report-for-the-financial-year-2025-26", (2025, 12)),
    ("national-government-budget-implementation-review-report-fy-2025-2026", (2025, 12)),
    ("county-governments-budget-implementation-review-report-for-the-first-nine-months-of-fy-2025-26", (2025, 9)),
    ("national-government-budget-implementation-review-report-first-three-months-fy-2026-27", (2026, 3)),
    ("county-governments-budget-implementation-review-report", None),
])
def test_what_a_report_covers_is_read_from_its_address(slug, expected):
    assert blanks.covers(slug) == expected


# ── Tables add up ───────────────────────────────────────────────────────────

def test_the_stored_rows_add_up_to_the_report(stored):
    assert sums.stored_budgets(stored) == [] and sums.stored_unpaid_bills(stored) == []


def test_a_county_that_drops_out_breaks_the_total(stored):
    county = stored.query(Entity).filter(Entity.slug == "nairobi-county").one()
    stored.query(BudgetLine).filter(BudgetLine.entity_id == county.id).delete()
    stored.query(Loan).filter(Loan.entity_id == county.id).delete()
    stored.commit()
    given, spent = sums.stored_budgets(stored)
    assert given.startswith("Money given for counties, 2025/26") and "KES 648.23B" in given and "KES 496.58B" in spent
    assert "KES 172.53B" in sums.stored_unpaid_bills(stored)[0]


def test_a_short_bond_list_and_a_short_loan_list_are_reported(db_session, seed_country, monkeypatch):
    kenya = Entity(country_id=seed_country.id, type=EntityType.NATIONAL, slug="national-government", canonical_name="National Government")
    now = datetime(2026, 12, 22, tzinfo=timezone.utc)
    document = SourceDocument(country_id=seed_country.id, publisher="Central Bank of Kenya", title="Bulletin", url="https://centralbank.go.ke/b.pdf",
                              fetch_date=now, doc_type="LOAN")
    db_session.add_all([kenya, document])
    db_session.flush()
    for kind, amount in ((DebtCategory.DOMESTIC_BONDS, 6_021_154_100_000), (DebtCategory.EXTERNAL_BILATERAL, 5_000_000_000_000)):
        db_session.add(Loan(entity_id=kenya.id, lender=kind.value, debt_category=kind, principal=amount, outstanding=amount,
                            issue_date=now, currency="KES", source_document_id=document.id))
    db_session.commit()
    monkeypatch.setattr("services.national_debt_headline.national_debt_headline", lambda _s: {"external_debt_kes": 5_748_155_450_000})
    monkeypatch.setattr(sums, "_bond_list", lambda _s: [3_425_767_941_000.0])
    loans, bonds = sums.stored_debt(db_session)
    assert "KES 5,000.00B" in loans and "KES 5,748.16B" in loans
    assert "which is 57%" in bonds and "at least 95%" in bonds
    monkeypatch.setattr(sums, "_bond_list", lambda _s: [5_900_000_000_000.0])
    assert len(sums.stored_debt(db_session)) == 1


def test_each_check_says_in_one_sentence_what_it_checks():
    for check in (blanks, sums):
        assert check.NAME.endswith(".") and callable(check.run)
