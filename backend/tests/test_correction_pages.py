"""Which pages a report can be about, what we call them, and what the site says there."""
import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

from models import Audit, Country, DocumentType, Entity, EntityType, FiscalPeriod, Loan, Severity, SourceDocument
from services import audit_accounts, correction_targets as pages, post_figures

HELD = json.loads((Path(__file__).parent / "fixtures" / "correction_pages.json").read_text())
NAIROBI_BILLS = "Unpaid bills"


@pytest.mark.parametrize("page", sorted(set(HELD["kept"].values())))
def test_every_address_the_form_writes_is_read(page):
    assert pages.read_page(page) is not None


@pytest.mark.parametrize("page", HELD["refused"])
def test_what_the_form_refuses_is_refused_here_too(page):
    assert pages.read_page(page) is None


@pytest.mark.parametrize("page", [
    "/counties/nairobi?tab=audit",                      # the old name of a tab: the form writes the new one
    "/counties/nairobi?year=2023-24&tab=auditor",       # the right parts in another order
    "/debt?token=x", "/debt?", "/debt#total", "/audits?q=name", "/audits?place=nairobi&place=kiambu",
    "/audits?finding=oag%3Ax%3Ap1%3A1", "/budget?year=2025/26",
])
def test_an_address_not_written_our_way_is_refused(page):
    assert pages.read_page(page) is None


@pytest.fixture
def site(db_session):
    """Nairobi, one real kind of finding in the county volume of 2024/25, and one national one."""
    db = db_session
    country = Country(iso_code="KEN", name="Kenya", currency="KES", timezone="Africa/Nairobi", default_locale="en")
    db.add(country)
    db.flush()
    county = Entity(country_id=country.id, type=EntityType.COUNTY, canonical_name="Nairobi City County", slug="nairobi-city-county")
    office = Entity(country_id=country.id, type=EntityType.NATIONAL, canonical_name="National Government", slug="national")
    period = FiscalPeriod(country_id=country.id, label="FY2024/25", start_date=datetime(2024, 7, 1), end_date=datetime(2025, 6, 30))
    db.add_all([county, office, period])
    db.flush()
    made = {}
    national = audit_accounts.national_report("2024/25")["report"]["sha256"][:12]
    volumes = {held["key"]: held for held in audit_accounts.reports()}
    county_key = next(key for key in volumes if key != national and volumes[key].get("year") == "2024/25")
    for name, key, entity, reference in (("county", county_key, county, "OAG-CV-2024/2025-E047-P792"),
                                         ("national", national, office, "OAG-BB-2024/2025-V1081-P700")):
        document = SourceDocument(country_id=country.id, doc_type=DocumentType.AUDIT, publisher="Auditor-General",
                                  title=volumes[key]["title"], url=volumes[key]["url"], fetch_date=datetime.now(timezone.utc))
        db.add(document)
        db.flush()
        row = Audit(entity_id=entity.id, period_id=period.id, source_document_id=document.id, severity=Severity.WARNING,
                    finding_text="Unsupported expenditure. The statement reflects Kshs.12,500,000 that was not supported.",
                    audit_year=2025, external_reference=reference, page_ref="p.391", publishable=True, status="published_report",
                    provenance=[{"title": "Unsupported expenditure"}])
        db.add(row)
        db.commit()
        made[name] = (row, f"oag:{key}:p391:{reference.rsplit('P', 1)[1]}")
    return db, made


def address(path, key):
    return f"{path}finding={key.replace(':', '%3A')}"


def test_a_finding_is_found_by_the_key_in_its_address(site):
    db, made = site
    row, key = made["county"]
    page = address("/counties/nairobi-city-county?tab=auditor&", key)
    assert pages.resolve_correction_target(db, page)
    assert pages.page_title(db, page) == "Nairobi County, What the auditor found"
    shown = pages.on_the_site(db, page)
    assert shown[0]["name"] == "Year" and shown[0]["says"] == "2024/25" and "#page=391" in shown[0]["report_url"]
    assert [one["name"] for one in shown] in (["Year"], ["Year", "Amount"])
    # Another county's page doesn't have it, and neither does a finding the site holds back.
    assert not pages.resolve_correction_target(db, address("/audits/ministries/health?", key))
    row.publishable, row.page_ref = False, None
    db.commit()
    assert not pages.resolve_correction_target(db, page)
    assert pages.on_the_site(db, page) == [] and pages.page_title(db, page) == "Nairobi County, What the auditor found"


def test_a_ministry_finding_is_named_by_its_office(site):
    db, made = site
    _, key = made["national"]
    found = pages.read_finding(db, key)
    page = address(f"/audits/ministries/{found['group']}?", key)
    assert pages.resolve_correction_target(db, page)
    assert pages.page_title(db, page) == f"{found['place']}, What the auditor found" and "County" not in found["place"]
    assert pages.office_kind(page) == "ministry"


@pytest.mark.parametrize("page, title, kind", [
    ("/debt", "National debt", "office"), ("/counties/nairobi-city-county?tab=money", "Nairobi County, Money", "county"),
    ("/counties/nairobi-city-county", "Nairobi County", "county"), ("/counties/compare", "Counties side by side", "office"),
    ("/sources/figures/loans/1", "Debt still owed", "office"), ("/gone", "/gone", "office"),
])
def test_what_a_page_is_called(site, page, title, kind):
    db, _ = site
    assert (pages.page_title(db, page), pages.office_kind(page)) == (title, kind)


@pytest.mark.parametrize("page, there", [
    ("/debt", True), ("/counties/nairobi-city-county", True), ("/counties/atlantis", False), ("/audits/ministries/health", True),
    ("/audits/ministries/atlantis", False), ("/sources/figures/loans/999", False), ("/sources/figures/audits/1", False),
    ("/reports/audits/1?view=report", False), ("/admin/readers", False),
])
def test_only_a_page_that_is_there(site, page, there):
    db, _ = site
    assert pages.resolve_correction_target(db, page) is there


def test_the_debt_page_shows_the_same_figure_a_post_would(site):
    db, _ = site
    shown = pages.on_the_site(db, "/debt")
    offered = {figure["sentence"]: figure["proof"]["shown"] for figure in post_figures.figures(db, group="debt")["figures"]
               if figure["page_url"] == "/debt"}
    assert shown and {one["name"]: one["says"] for one in shown} == offered
    assert all("#page=" in one["report_url"] for one in shown)


def test_a_county_page_shows_that_county_and_no_other(site):
    db, _ = site
    shown = pages.on_the_site(db, "/counties/nairobi-city-county?tab=money")
    assert NAIROBI_BILLS in [one["name"] for one in shown]
    expected = next(figure for figure in post_figures.figures(db, q="nairobi unpaid bills")["figures"]
                    if figure["key"].startswith("county-unpaid-bills:nairobi:"))
    assert next(one["says"] for one in shown if one["name"] == NAIROBI_BILLS) == expected["proof"]["shown"]


def test_a_single_figure_page_shows_its_own_value(site):
    db, made = site
    row, _ = made["national"]
    loan = Loan(entity_id=row.entity_id, lender="Made-up lender", principal=5_000, outstanding=4_500, currency="KES",
                issue_date=datetime(2024, 1, 1), source_document_id=row.source_document_id)
    db.add(loan)
    db.commit()
    shown, = pages.on_the_site(db, f"/sources/figures/loans/{loan.id}")
    assert shown["name"] == "Debt still owed" and shown["says"].startswith("KES 4,500") and shown["report_url"].startswith("https://")


def test_a_page_with_no_figure_says_nothing(site):
    db, _ = site
    assert pages.on_the_site(db, "/about") == [] == pages.on_the_site(db, "/gone")
