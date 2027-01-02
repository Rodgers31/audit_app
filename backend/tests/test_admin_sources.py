"""The Data pages' server part: what we hold from each source, and what needs a look.

Rows are small made-up copies of the shapes the load stores.
"""
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

import pytest
import yaml

from models import (
    Audit, BudgetLine, DebtCategory, DebtTimeline, DocumentStatus, DocumentType, EconomicIndicator, Entity, EntityType,
    FiscalPeriod, FiscalSummary, GDPData, IngestionJob, IngestionStatus, Loan, PopulationData, QuickQuestion,
    RevenueBySource, Severity, SourceDocument,
)
from seeding.source_plan import LEGACY_DOMAINS
from services import admin_sources, budget_records, nights
from services.github_runs import Snapshot, github_runs
from services.publication_gate import count_withheld_by_reason
from tests.test_admin_site import bearer, login, site  # noqa: F401 - the same two logins and the same site

COUNTY_YEAR, COUNTY_QUARTER = budget_records.load("county_2025_26"), budget_records.load("county_2026_27_first_3_months")
PLAN = {"execution_plan": {"planned_domains": list(LEGACY_DOMAINS)}}
BASE = "/api/v1/admin/sources"


@pytest.fixture(autouse=True)
def github_is_not_asked(monkeypatch):
    monkeypatch.setattr(github_runs, "refresh_soon", lambda: False)
    monkeypatch.setattr(github_runs, "_snapshot", Snapshot(None, False))


@pytest.fixture
def db(db_session, seed_country):
    return db_session


def document(db, publisher, url, title="A report", **more):
    row = SourceDocument(country_id=1, publisher=publisher, title=title, url=url, doc_type=DocumentType.REPORT,
                         fetch_date=datetime(2026, 12, 1), **more)
    db.add(row)
    db.flush()
    return row


def place(db, name, kind=EntityType.COUNTY, **meta):
    row = Entity(country_id=1, type=kind, canonical_name=name, slug=name.lower().replace(" ", "-"), meta=meta)
    db.add(row)
    db.flush()
    return row


def period(db, label, start, end):
    row = FiscalPeriod(country_id=1, label=label, start_date=datetime.fromisoformat(start), end_date=datetime.fromisoformat(end))
    db.add(row)
    db.flush()
    return row


def budget(db, entity, when, doc, category="Total"):
    db.add(BudgetLine(entity_id=entity.id, period_id=when.id, category=category, currency="KES", source_document_id=doc.id))
    db.flush()


def words(db, source):
    held, report = admin_sources._held(db, source)
    return report.words if held else held


# ── Who gets in ──────────────────────────────────────────────────────────────

@pytest.mark.parametrize("path,known", [
    (BASE, 200), (BASE + "/needs-a-look", 200), (BASE + "/needs-a-look/files", 200), (BASE + "/counties_budget", 200),
    (BASE + "/records/1", 404), (BASE + "/nights/2026-12-30", 200)])
def test_only_an_admin_gets_in(site, path, known):  # noqa: F811
    for headers, expected in ((None, 401), (bearer("x"), 401), (bearer("reader"), 403), (bearer("admin"), known)):
        answer = site.get(path, headers=headers)
        assert answer.status_code == expected
        assert answer.headers["cache-control"] == "private, no-store"


def test_a_name_we_dont_know_is_not_found(site):  # noqa: F811
    for path, status in (("/nobody", 404), ("/nights/2999-01-01", 404), ("/nights/soon", 422), ("/records/0", 422),
                         ("/needs-a-look?page=0", 422), ("/needs-a-look/files?page_size=101", 422)):
        assert site.get(BASE + path, headers=bearer("admin")).status_code == status


# ── What we hold ─────────────────────────────────────────────────────────────

def test_an_empty_database_holds_nothing_and_says_so(db):
    answer = admin_sources.read_sources(db)["sources"]
    assert [row["source"] for row in answer] == list(nights.NIGHT_SOURCES)
    assert all(row == {"source": row["source"], "held": False, "report": None} for row in answer)


def test_a_part_that_cannot_be_read_is_not_nothing(db, monkeypatch):
    def broken(_):
        raise RuntimeError("password=secret")
    readers = {**admin_sources._readers(), "audits": broken}
    monkeypatch.setattr(admin_sources, "_readers", lambda: readers)
    answer = {row["source"]: row for row in admin_sources.read_sources(db)["sources"]}
    assert answer["audits"] == {"source": "audits", "held": None, "report": None}
    assert answer["population"]["held"] is False


def test_the_newest_county_report_with_its_own_date(db):
    nairobi, kisumu = place(db, "Nairobi County"), place(db, "Kisumu County")
    old = document(db, "Controller of Budget", budget_records.load("county_2024_25")["url"])
    new = document(db, "Office of the Controller of Budget (OCOB)", COUNTY_YEAR["url"])
    budget(db, nairobi, period(db, "FY2024/25", "2024-07-01", "2025-06-30"), old)
    year = period(db, "FY2025/26", "2025-07-01", "2026-06-30")
    budget(db, nairobi, year, new), budget(db, kisumu, year, new)
    # Nine months of the same year start on the same day, and are not the newest.
    budget(db, nairobi, period(db, "FY2025/26 9M", "2025-07-01", "2026-03-31"), old)
    held, report = admin_sources._held(db, "counties_budget")
    assert (held, report.words, report.counties) == (True, "Yearly county report, 2025/26", 2)
    assert report.published == date(2026, 9, 25) and report.url == COUNTY_YEAR["url"]
    assert words(db, "national_budget") is False

    budget(db, nairobi, period(db, "FY2026/27 Q1", "2026-07-01", "2026-09-30"), document(db, "Controller of Budget", COUNTY_QUARTER["url"]))
    assert words(db, "counties_budget") == "First quarter county report, 2026/27"


def test_a_made_up_county_budget_is_not_a_report_we_hold(db):
    made_up = document(db, "Controller of Budget", "https://cob.go.ke/a.pdf", meta={"source_classification": "modelled_estimate"})
    budget(db, place(db, "Nairobi County"), period(db, "FY2025/26", "2025-07-01", "2026-06-30"), made_up)
    assert words(db, "counties_budget") is False


def test_unpaid_bills_are_named_by_the_day_they_were_counted(db):
    doc = document(db, "Office of the Controller of Budget (OCOB)", COUNTY_YEAR["url"])
    for name in ("Nairobi County", "Kilifi County"):
        db.add(Loan(entity_id=place(db, name).id, lender=f"Pending Bills — {name}", debt_category=DebtCategory.PENDING_BILLS,
                    principal=1, outstanding=1, issue_date=datetime(2026, 12, 1), currency="KES", source_document_id=doc.id,
                    provenance={"category": "county", "publication": "cob_cbirr_year_end", "as_at": "2026-06-30", "page": 52}))
    db.flush()
    held, report = admin_sources._held(db, "pending_bills")
    assert (report.words, report.page, report.counties) == ("Yearly county report, 2025/26", 52, 2)
    assert report.published == date(2026, 9, 25)


def test_the_rest_are_named_from_their_own_rows(db):
    nairobi = place(db, "Nairobi County", governor_provenance={"fetched_at": "2026-12-31T02:36:00+00:00"},
                    stalled_projects={"schema": 2, "rows": [{}], "source": {"as_of": "2026-09-30", "url": COUNTY_QUARTER["url"]}})
    place(db, "Kisumu County", governor="Typed In Long Ago")
    treasury = document(db, "The National Treasury", "https://www.treasury.go.ke/budget.pdf")
    bulletin = document(db, "Central Bank of Kenya", "https://centralbank.go.ke/wp-content/uploads/documents/75890805_Statistical-Bulletin-June-2026.pdf")
    knbs = document(db, "Kenya National Bureau of Statistics", "https://www.knbs.or.ke/cpi.pdf", meta={"release_date": "2026-11-30"})
    db.add_all([
        FiscalSummary(fiscal_year="FY 2025/26", source_document_id=treasury.id),
        FiscalSummary(fiscal_year="FY 2026/27", source_document_id=treasury.id, page_ref="PDF p.63"),
        DebtTimeline(year=2025, external=1, domestic=1, total=2, source_document_id=bulletin.id),
        DebtTimeline(year=2026, external=1, domestic=1, total=2, source_document_id=bulletin.id, meta={"source_evidence": [
            {"identity": {"measure": "total"}, "locator": {"cell": "2026-06 / total", "page": 56}}]}),
        RevenueBySource(fiscal_year="FY 2025/26", revenue_type="VAT", amount_billion_kes=Decimal(1),
                        source_document_id=document(db, "Kenya Revenue Authority", "https://kra.go.ke/result").id),
        RevenueBySource(fiscal_year="FY 2026/27", revenue_type="Total", amount_billion_kes=Decimal(1),
                        source_document_id=document(db, "World Bank", "https://data.worldbank.org/x").id),
        EconomicIndicator(indicator_type="inflation_rate_12m", indicator_date=datetime(2026, 11, 30), value=1, source_document_id=knbs.id),
        GDPData(year=2025, gdp_value=1), GDPData(year=2026, quarter="Q1", gdp_value=1),
        PopulationData(entity_id=nairobi.id, year=2019, total_population=1), PopulationData(year=2025, total_population=1),
    ])
    db.flush()
    assert {source: words(db, source) for source in (
        "stalled_projects", "fiscal_summary", "debt_timeline", "revenue_by_source", "economic_indicators", "national_gdp",
        "population", "county_officials")} == {
        "stalled_projects": "First quarter report, 2026/27", "fiscal_summary": "Budget estimates, 2026/27",
        "debt_timeline": "Statistical bulletin, to June 2026", "revenue_by_source": "Yearly result, 2025/26",
        "economic_indicators": "Inflation, November 2026", "national_gdp": "2025", "population": "2019 census",
        "county_officials": "Current list, 1 governor"}
    assert admin_sources._held(db, "economic_indicators")[1].published == date(2026, 11, 30)
    assert admin_sources._held(db, "fiscal_summary")[1].url.endswith("#page=63")
    # The Central Bank's bulletin prints no date. The time on its file is not one.
    assert admin_sources._held(db, "debt_timeline")[1].published is None


def test_debt_we_hold_from_an_unchecked_bulletin_is_not_nothing(db):
    assert words(db, "national_debt") is False
    doc = document(db, "National Treasury", "https://www.treasury.go.ke/x.pdf")
    db.add(Loan(entity_id=place(db, "Kenya", EntityType.NATIONAL).id, lender="World Bank", debt_category=DebtCategory.EXTERNAL_MULTILATERAL,
                principal=1, outstanding=1, issue_date=datetime(2026, 1, 1), currency="KES", source_document_id=doc.id))
    db.flush()
    assert words(db, "national_debt") is None


def test_learn_questions_are_counted(db):
    from models import QuestionCategory
    for active in (True, True, False):
        db.add(QuickQuestion(question_text="Q", option_a="a", option_b="b", option_c="c", option_d="d", correct_answer="A",
                             category=QuestionCategory.BUDGET_BASICS, explanation="E", is_active=active))
    db.flush()
    assert words(db, "learning_hub") == "2 questions"


# ── One source ───────────────────────────────────────────────────────────────

def record(source, started, seconds=60, status=IngestionStatus.COMPLETED, meta=PLAN, **more):
    started = datetime.fromisoformat(started)
    return IngestionJob(domain=source, status=status, started_at=started, finished_at=started + timedelta(seconds=seconds),
                        dry_run=False, errors=more.pop("errors", []), meta=meta, **more)


@pytest.fixture
def last_night(monkeypatch):
    """The nights as they stood on 1 January 2027."""
    real = nights.datetime

    class Then(real):
        @classmethod
        def now(cls, tz=None):
            return real(2027, 1, 1, 13, tzinfo=timezone.utc)

    monkeypatch.setattr(nights, "datetime", Then)


def test_the_last_read_is_the_last_one_that_loaded(db, last_night):
    db.add_all([record("counties_budget", "2026-12-31T02:24:16", 263, items_processed=421),
                record("counties_budget", "2026-12-30T02:33:02", 602, IngestionStatus.FAILED),
                # The server's own restart, inside the night that never started.
                record("counties_budget", "2027-01-01T02:29:38", 1, meta={"source_mode": "fixture"}, items_processed=9)])
    db.commit()
    answer = admin_sources.read_source(db, "counties_budget")
    assert answer["last_read"] == {"at": "2026-12-31T02:28:39Z", "figures": 421}
    assert (answer["limit_minutes"], answer["comes_out"], answer["nightly"]) == (10, "Every three months", True)
    assert admin_sources.read_source(db, "audits")["last_read"] is None


def test_the_limit_is_the_one_the_night_runs_with():
    workflow = (Path(__file__).parents[2] / ".github/workflows/seed.yml").read_text()
    assert "SEED_DOMAIN_TIMEOUT_SECONDS" not in str(yaml.safe_load(workflow))


def test_a_source_the_night_leaves_out_shows_its_last_record(db):
    db.add(record("cra", "2026-11-01T02:00:00", errors=["postgres://user:secret@host"], status=IngestionStatus.FAILED))
    db.commit()
    answer = admin_sources.read_source(db, "cra")
    assert (answer["nightly"], answer["held"], answer["last_read"]) == (False, False, None)
    assert answer["last_record"]["domain"] == "cra" and answer["last_record"]["error_count"] == 1
    assert "secret" not in str(answer)


# ── The full record, and old links ───────────────────────────────────────────

def test_the_record_of_a_night_never_holds_an_error_in_its_own_words(site, db, last_night):  # noqa: F811
    db.add_all([record("audits", "2026-12-30T02:29:46", errors=["Traceback: password=secret"], status=IngestionStatus.FAILED),
                record("imf_weo", "2026-12-30T02:10:00"), record("imf_weo", "2026-12-31T02:10:00"),
                record("national_budget", "2026-12-30T03:13:35", 1, meta={"source_mode": "fixture"})])
    db.commit()
    answer = site.get(BASE + "/nights/2026-12-30", headers=bearer("admin"))
    assert [row["domain"] for row in answer.json()["records"]] == ["imf_weo", "audits"]
    assert answer.json()["records"][1]["error_count"] == 1
    assert "secret" not in answer.text and "Traceback" not in answer.text


def test_an_old_link_to_a_record_finds_its_night(db, last_night):
    by_night = record("audits", "2026-12-30T02:29:46")
    restart = record("national_budget", "2026-12-30T03:13:35", 1, meta={"source_mode": "fixture"})
    other, unknown = record("opendata", "2026-12-28T03:40:00"), record("bootstrap_reference_data", "2026-12-30T03:13:34")
    old = record("audits", "2026-08-01T02:10:00")
    db.add_all([by_night, restart, other, unknown, old])
    db.commit()
    assert admin_sources.night_of_record(db, by_night.id) == {"source": "audits", "night": "2026-12-30"}
    assert admin_sources.night_of_record(db, restart.id) == {"source": "national_budget", "night": None}
    assert admin_sources.night_of_record(db, other.id) == {"source": "opendata", "night": None}
    assert admin_sources.night_of_record(db, unknown.id) == {"source": None, "night": None}
    assert admin_sources.night_of_record(db, old.id) == {"source": "audits", "night": None}
    assert admin_sources.night_of_record(db, 999999) is None


# ── Needs a look ─────────────────────────────────────────────────────────────

CODES = "(cid:31)(cid:30)(cid:29)(cid:28)(cid:27)(cid:26)(cid:25)(cid:24)"


@pytest.fixture
def findings(db):
    year = period(db, "FY2021/22", "2021-07-01", "2022-06-30")
    homa, kenya = place(db, "Homa Bay County"), place(db, "Republic of Kenya", EntityType.NATIONAL)
    good = document(db, "Office of the Auditor-General", "https://example.com/report.pdf")
    no_link = document(db, "Office of the Auditor-General", None)
    bad_link = document(db, "Office of the Auditor-General", "javascript:alert(1)")
    retired = document(db, "Office of the Auditor-General", None, meta={"source": "oag_audit_data.json"})

    def finding(entity, text, doc, page):
        db.add(Audit(entity_id=entity.id, period_id=year.id, finding_text=text, severity=Severity.WARNING,
                     source_document_id=doc.id, page_ref=page))
    finding(homa, "Money was spent without papers.", good, "12")
    finding(homa, "Report of the Auditor-General\n on County Assembly. " + "My report has words. " * 20, good, None)
    finding(kenya, CODES + "(cid:23)(cid:22)", good, "1")
    finding(homa, "No link", no_link, "3")
    finding(homa, "Bad link", bad_link, "3")
    finding(homa, "Made up long ago", retired, "3")
    db.commit()


def test_findings_held_back_say_why(db, findings):
    answer = admin_sources.read_needs_a_look(db, 1, 20)
    held = answer["held_back"]
    assert answer["on_the_site"] == 1 and held["total"] == 4 and held["has_more"] is False
    assert [(row["place"], row["year"], row["reason"]["code"]) for row in held["items"]] == [
        ("Homa Bay County", "2021/22", "no_page_reference"), ("National government", "2021/22", "finding_text_unreadable_cid"),
        ("Homa Bay County", "2021/22", "source_document_has_no_url"), ("Homa Bay County", "2021/22", "source_document_has_invalid_url")]
    assert held["items"][0]["reason"]["text"] == "We have no page number, so readers couldn’t check it."
    assert held["items"][0]["words"].startswith("Report of the Auditor-General on County Assembly.")
    assert held["items"][0]["words"].endswith("…") and len(held["items"][0]["words"]) <= 171
    assert held["items"][1]["words"] == CODES
    assert [row["url"] for row in held["items"]][2:] == [None, None]


def test_the_reasons_agree_with_the_gates_own_count(db, findings):
    """The gate decides. This list only says which of its rules each finding broke."""
    mine: dict = {}
    for row in admin_sources.read_held_back(db, 1, 20)["items"]:
        mine[row["reason"]["code"]] = mine.get(row["reason"]["code"], 0) + 1
    gates = count_withheld_by_reason(db)
    assert mine == {reason: count for reason, count in gates.items() if count}
    assert set(gates) | {"unclassified"} == set(admin_sources.HELD_BACK)


def test_a_page_at_a_time(db, findings):
    first, second = (admin_sources.read_held_back(db, page, 3) for page in (1, 2))
    assert (len(first["items"]), first["has_more"]) == (3, True) and (len(second["items"]), second["has_more"]) == (1, False)


def test_old_files_are_counted_by_who_published_them(db):
    def failed(publisher, added, url="https://example.com/a.pdf"):
        return document(db, publisher, url, status=DocumentStatus.FAILED, created_at=datetime.fromisoformat(added))
    failed("Office of the Auditor-General", "2025-10-03"), failed("Office of the Auditor General", "2026-09-05")
    failed("County Treasury", "2026-02-18", "javascript:alert(1)"), failed("Central Bank of Kenya / National Treasury", "2026-02-01")
    document(db, "County Treasury", "https://example.com/fine.pdf")
    db.commit()
    files = admin_sources.read_unread_files(db)
    assert (files["total"], files["used_by_findings"]) == (4, 0)
    assert [(row["publisher"], row["count"]) for row in files["groups"]] == [
        ("Auditor-General", 2), ("County treasuries", 1), ("Treasury and Central Bank", 1)]
    assert (files["groups"][0]["first_added"], files["groups"][0]["last_added"]) == ("2025-10-03T00:00:00Z", "2026-09-05T00:00:00Z")
    listed = admin_sources.list_unread_files(db, 1, 3)
    assert (listed["total"], len(listed["items"]), listed["has_more"]) == (4, 3, True)
    assert [row["url"] for row in listed["items"]] == ["https://example.com/a.pdf", None, "https://example.com/a.pdf"]


def test_one_part_that_fails_leaves_the_others(db, findings, monkeypatch):
    def broken(*_):
        raise RuntimeError("password=secret")
    monkeypatch.setattr(admin_sources, "read_unread_files", broken)
    answer = admin_sources.read_needs_a_look(db, 1, 20)
    assert answer["files"] is None and answer["held_back"]["total"] == 4
