"""Figures a post can start from: each from the public page's own code, each with a report page."""
import json
import re
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import supabase_auth
from database import get_db
from routers import admin_site
from services import audit_records, budget_records, fiscal_records, post_figures

FIGURES = "/api/v1/admin/post-figures"
COB = "https://cob.go.ke/download/county-governments-budget-implementation-review-report-for-the-financial-year-2025-26/"


def finding(place, kes, title, text=None, key="oag:033e2aa26aa7:p1:1", url="https://oagkenya.go.ke/audit-reports/a/view#page=12", **more):
    return {"key": key, "year": "2024/25", "county": place, "heading": "The auditor's heading",
            "text": text if text is not None else f"a sum of Kshs.{kes:,} was not explained",
            "plain": {"title": title, "quote": f"Kshs.{kes:,} was not explained"}, "amount": {"kes": float(kes), "label": "Paid"},
            "report": {"title": "A report", "page": 12, "url": url}, **more}


@pytest.fixture(autouse=True)
def findings(monkeypatch):
    """What the findings table answers, largest first. The rest comes from the real files."""
    held = {"findings": [finding("kakamega", 6850505141, "Health projects worth KES 6.85B have stopped"),
                         finding("kakamega", 900, "A smaller one"),
                         finding("narok", 2582967444, "The county got less money than it planned for")],
            "offices": [{"id": "1071", "name": "The National Treasury",
                         "largest_finding": finding(None, 51877602775, "Poor areas are owed KES 51.9B")}]}
    monkeypatch.setattr(audit_records, "findings", lambda db, **asked: {"findings": held["findings"]})
    monkeypatch.setattr(audit_records, "ministries", lambda db: {
        "groups": [{"slug": "public-administration", "name": "Public administration", "offices": held["offices"]}]})
    post_figures.forget()
    yield held
    post_figures.forget()


def every(db, **asked):
    first = post_figures.figures(db, **asked)
    return [figure for page in range(1, first["pages"] + 1) for figure in post_figures.figures(db, page=page, **asked)["figures"]]


def one(db, key):
    return next(figure for figure in every(db) if figure["key"] == key)


# ── What is offered ──────────────────────────────────────────────────────────

def test_every_figure_has_a_report_page_to_check_it_against(db_session):
    figures = every(db_session)
    assert len({figure["key"] for figure in figures}) == len(figures) > 150
    for figure in figures:
        source, proof = figure["source"], figure["proof"]
        assert source["page"] >= 1 and source["url"].startswith("https://") and source["url"].endswith(f"#page={source['page']}")
        assert proof["shown"] and proof["printed"], figure["key"]
        assert figure["page_url"].startswith("/") and figure["hashtags"]


def test_the_words_are_plain_and_say_where_they_come_from(db_session):
    for figure in every(db_session):
        words = figure["words"]
        assert re.search(r"\n\nSource: (Controller of Budget|National Treasury|Auditor-General), page \d+\.( Early figure\.)?$", words), words
        assert f"page {figure['source']['page']}." in words
        assert ("Early figure." in words) is figure["early"]
        assert not post_figures.NOT_OURS_TO_SAY.search(figure["sentence"] + words)
        assert len(words) <= 280 and ".." not in words
        assert figure["proof"]["shown"] in words or figure["group"] in ("audits", "counties", "debt")


def test_nairobis_unpaid_bills_as_drawn(db_session):
    figure = one(db_session, "county-unpaid-bills:nairobi:2025/26")
    assert figure == {
        "key": "county-unpaid-bills:nairobi:2025/26", "group": "counties",
        "sentence": "Nairobi County owes KES 86.9 billion in unpaid bills.",
        "words": "Nairobi County owes KES 86.9 billion in unpaid bills.\n\nThat is work, goods and other costs it has not "
                 "paid for, as at 30 June 2026.\n\nSource: Controller of Budget, page 52.",
        "hashtags": ["PendingBills", "NairobiCounty"], "page_url": "/counties/nairobi-county",
        "picture": {"style": "big", "top": "Nairobi County owes", "big": "KES 86.9 billion", "bottom": "in unpaid bills",
                    "parts": [], "art": "bills"},
        "source": {"label": "Controller of Budget, 2025/26", "page": 52, "url": f"{COB}?wpdmdl=16482#page=52"},
        # The report's own names: its table is called "Trade Payables" and its row "Nairobi City".
        "proof": {"shown": "KES 86.9 billion", "printed": "86,899.38", "unit": "In millions of shillings",
                  "table": "Table 2.10. Trade Payables for the Counties as of 30 June 2026", "row": "Nairobi City",
                  "quote": None, "in_full": "KES 86,899,380,000"},
        "early": False}


def test_the_drawn_sentences_come_out_of_the_records(db_session):
    said = {figure["key"]: figure["sentence"] for figure in every(db_session)}
    assert said["debt-payments:2025/26"] == "72 of every 100 shillings the government raised went to debt in 2025/26"
    assert said["debt-total:2026-09"] == "Kenya owes KES 13.53 trillion"
    assert said["county-verdicts:2024/25"] == "Only Makueni got a clean report, out of 47 counties"
    assert said["county-problems:2024/25"] == "Books that don’t match are the auditor’s biggest county problem, at KES 36 billion"
    assert said["county-problem:books:kilifi:2024/25"] == "Kilifi’s books don’t match its records by KES 16.75 billion"
    assert said["county-bills-share:narok:2025/26"] == "Narok owes suppliers 25 shillings for every 100 in a year’s budget"
    words = one(db_session, "debt-payments:2025/26")["words"]
    assert words == ("72 of every 100 shillings the government raised in 2025/26 went to paying debt.\n\nThree years earlier it "
                     "was 59.\n\nSource: National Treasury, page 34. Early figure.")


def test_figures_are_the_public_pages_figures(db_session):
    """A change in the records the public pages read changes the figure too."""
    for county in budget_records.counties("2025-26")["counties"]:
        held = [f for f in every(db_session, group="counties") if f["key"] == f"county-unpaid-bills:{county['id']}:2025/26"]
        total = county["unpaid_bills"]["total_kes"]
        if total is None:
            assert held == [], "Nandi gave no figure, so there is nothing to post"
        else:
            assert Decimal(held[0]["proof"]["printed"].replace(",", "")) * 10**6 == total
    newest = fiscal_records.debt_payments()["years"][-1]
    assert one(db_session, "debt-payments:2025/26")["proof"]["printed"] == str(newest["pct_of_revenue"])


def test_a_county_that_owes_more_than_its_budget_is_not_drawn_as_a_part_of_it(db_session):
    figure = one(db_session, "county-bills-share:nairobi:2025/26")
    assert figure["sentence"] == "Nairobi owes suppliers 195 shillings for every 100 in a year’s budget"
    assert figure["picture"]["parts"] == [] and figure["picture"]["big"] == "195 for every 100 shillings"
    assert not [f for f in every(db_session) if f["key"].startswith("county-bills-share:lamu")], "0 of every 100 says nothing"


def test_early_figures_say_so(db_session):
    assert {f["key"] for f in every(db_session) if f["early"]} == {
        "debt-payments:2025/26", "debt-total:2026-09", "debt-per-household:2026-09"}


def test_half_rounds_up_like_everywhere_on_the_site():
    assert post_figures.money(94_500_000_000) == "KES 94.5 billion" and post_figures.money(36_000_000_000, 2) == "KES 36 billion"
    assert post_figures.money(13_532_780_000_000) == "KES 13.53 trillion" and post_figures.money(1_300_000) == "KES 1.3 million"
    assert str(post_figures._rounded("94.5")) == "95"


# ── Findings ─────────────────────────────────────────────────────────────────

def test_the_largest_finding_of_a_place(db_session):
    figure = one(db_session, "county-finding:kakamega:2024/25")
    assert figure["sentence"] == "Kakamega County’s largest audit finding: Health projects worth KES 6.85B have stopped"
    assert figure["words"] == ("Health projects worth KES 6.85B have stopped.\n\nIt is the largest sum in the auditor’s 2024/25 "
                               "findings on Kakamega County.\n\nSource: Auditor-General, page 12.")
    assert figure["proof"] == {"shown": "KES 6.85B", "printed": "Kshs.6,850,505,141", "unit": None, "table": None,
                               "row": "The auditor's heading", "quote": "Kshs.6,850,505,141 was not explained", "in_full": None}
    assert one(db_session, "county-finding:narok:2024/25")["sentence"].endswith("than it planned for (KES 2.58 billion)")
    office = one(db_session, "office-finding:1071:2024/25")
    assert office["sentence"] == "Largest audit finding at the National Treasury: Poor areas are owed KES 51.9B"


def test_the_page_is_the_one_the_sum_is_printed_on(findings, db_session):
    findings["offices"][0]["largest_finding"]["key"] = "oag:d8c72b4fbda2:p16:9"
    assert one(db_session, "office-finding:1071:2024/25")["source"]["page"] == 17


@pytest.mark.parametrize("broken", [
    {"report": {"title": "A report", "page": 12, "url": None}}, {"report": {"title": "A report", "page": None, "url": "https://oagkenya.go.ke/a"}},
    {"report": None}, {"plain": None}, {"amount": None}, {"text": "No sum here", "plain": {"title": "A title", "quote": ""}},
    {"plain": {"title": "KES 6.85B was stolen", "quote": ""}}, {"plain": {"title": "KES 6.85B is gone!", "quote": ""}},
])
def test_a_finding_we_cant_show_in_the_report_is_not_offered(findings, db_session, broken):
    findings["findings"][:] = [{**finding("kakamega", 6850505141, "Health projects worth KES 6.85B have stopped"), **broken}]
    assert not [f for f in every(db_session) if f["key"].startswith("county-finding")]


def test_findings_that_cant_be_read_are_said_to_be_missing(db_session, monkeypatch, caplog):
    def fail(db, **asked):
        raise RuntimeError("postgresql://owner:hunter2@db.example.com")
    monkeypatch.setattr(audit_records, "findings", fail)
    answer = post_figures.figures(db_session)
    assert answer["unread"] == ["audit_findings"] and answer["total"] > 150
    assert "hunter2" not in caplog.text
    assert post_figures.figures(db_session, group="debt")["unread"] == []


# ── The list ─────────────────────────────────────────────────────────────────

def test_the_first_page_has_one_of_each_kind_before_a_second_county(db_session):
    first = [figure["key"].split(":")[0] for figure in post_figures.figures(db_session)["figures"]]
    assert len(first) == post_figures.PER_PAGE and first[0] == "debt-total"
    assert {"debt-payments", "county-unpaid-bills", "county-verdicts", "county-problems", "national-spending"} <= set(first[:14])
    assert first[:12].count("county-unpaid-bills") == 1


@pytest.mark.parametrize("q, expected", [("Kilifi", "county-problem:books:kilifi:2024/25"), ("muranga", "county-unpaid-bills:muranga:2025/26"),
                                         ("Murang'a", "county-unpaid-bills:muranga:2025/26"), ("MURANG’A bills", "county-unpaid-bills:muranga:2025/26"),
                                         ("national treasury", "office-finding:1071:2024/25"), ("health", "national-spending:health:2025/26")])
def test_finding_one_by_a_place_or_a_word(db_session, q, expected):
    assert expected in {figure["key"] for figure in every(db_session, q=q)}
    assert all(figure["group"] == "counties" for figure in every(db_session, q=q, group="counties"))


def test_nothing_found_is_an_empty_list(db_session):
    assert post_figures.figures(db_session, q="zebra") == {"figures": [], "total": 0, "page": 1, "pages": 1, "unread": [], "has_more": False}


# ── From a post back to its figure ───────────────────────────────────────────

def test_every_figure_is_found_again_from_its_own_post(db_session):
    for figure in every(db_session):
        assert post_figures.find(db_session, figure["words"], [figure["source"]["url"]])["key"] == figure["key"]


@pytest.mark.parametrize("words, url, expected", [
    ("Nairobi County owes KES 86.9 billion in unpaid bills.", COB, "county-unpaid-bills:nairobi:2025/26"),
    ("Nairobi County, 2025/26\nReported figure — Reported pending bills: KSh 86.9 billion.", "https://www.cob.go.ke/x.pdf", "county-unpaid-bills:nairobi:2025/26"),
    ("Nairobi County owes KES 86.9 billion in unpaid bills.", "https://example.org/a.pdf", None),
    ("Nairobi County owes KES 86.8 billion in unpaid bills.", COB, None),
    ("Nairobi County owes KES 186.9 billion in unpaid bills.", COB, None),
    ("Mombasa County owes KES 86.9 billion in unpaid bills.", COB, None),
    ("The national spending report for 2025/26 came out on 4 September 2026.", COB, None), ("", COB, None),
])
def test_a_figure_is_matched_only_on_publisher_place_and_amount(db_session, words, url, expected):
    assert (post_figures.find(db_session, words, [url]) or {}).get("key") == expected


@pytest.mark.parametrize("words", [
    "Kenya’s yearly tax result for 2025/26 is on the Revenue Authority’s site.",
    "The national spending report for 2025/26 came out on 4 September 2026.",
    "Explore the budget implementation report for FY2025/26. Published by the Controller of Budget on September 4, 2026.",
    "A new audit report is out. See page 52 and Table 2.10 at https://www.auditgava.com/audits?id=7 #Budget2026",
    "The report for the first 3 months of 2026/27 is out.", "The Q1 2026/27 report is out.", "", None,
])
def test_a_draft_that_only_says_a_report_is_out_needs_a_figure(words):
    assert post_figures.needs_a_figure(words) is True


@pytest.mark.parametrize("words", [
    "Nairobi County owes KES 86.9 billion in unpaid bills.", "72 of every 100 shillings went to debt in 2025/26.",
    "Only Makueni got a clean report, out of 47 counties.", "Ministries spent 94.5% of their budget in 2025/26.",
    "161 projects were started, then stopped.", "Reported figure: KSh 1,202,075 million for 2022/23. Published on 4 September 2026.",
])
def test_an_amount_a_share_or_a_count_is_a_figure(words):
    assert post_figures.needs_a_figure(words) is False


def test_every_figure_is_found_again_from_its_own_words(findings, db_session):
    """Otherwise the owner would be warned about a waiting post that is fine."""
    held = every(db_session)
    assert len(held) > 160 and any(f["key"].startswith("county-finding") for f in held)
    assert [f["key"] for f in held if (post_figures.find(db_session, f["words"], [f["source"]["url"]]) or {}).get("key") != f["key"]] == []


def test_no_figure_we_offer_needs_a_figure(db_session):
    assert [f["key"] for f in every(db_session) if post_figures.needs_a_figure(f["words"])] == []


# ── The Auditor-General's totals, kept in two places ─────────────────────────

def test_the_county_problems_are_the_audits_pages_own():
    """The Audits page keeps them in TypeScript, which the server can't read. They must never differ."""
    page = (Path(__file__).parents[2] / "frontend/data/pages/audits.ts").read_text(encoding="utf-8")
    held = post_figures.reference()["county_problems"]
    assert f"POPULAR_REPORT = '{held['report']}'" in page and f"YEAR = '{held['year']}'" in page
    block = page.split("COUNTY_PROBLEMS: readonly CountyProblem[] = [")[1].split("\n];")[0]
    theirs = re.split(r"\n  \{\n    name: ", block)[1:]
    assert len(theirs) == len(held["problems"]) == 7
    for text, ours in zip(theirs, held["problems"]):
        assert text.startswith(f"'{ours['name']}', kes: {ours['kes']}, counties: {json.dumps(ours['counties'])}")
        assert f"says: '{ours['says']}'" in text and f"page: {ours['page']}, quote: '{ours['quote']}'" in text
        assert ("where" in ours) == ("where:" in text) and (ours.get("where") is None or f"where: '{ours['where']}'" in text)
        if "worst" in ours:
            worst = ours["worst"]
            assert f"worst: {{ name: '{worst['county']}', kes: {worst['kes']}" in text
            assert f"page: {worst['page']}, quote: '{worst['quote']}'" in text


# ── Who gets in ──────────────────────────────────────────────────────────────

@pytest.fixture
def site(db_session, monkeypatch):
    real = supabase_auth._decode_supabase_jwt
    monkeypatch.setattr(supabase_auth, "_decode_supabase_jwt",
                        lambda token: {"sub": token} if token in {"admin", "reader"} else real(token))
    monkeypatch.setattr(supabase_auth, "_fetch_roles",
                        lambda uid: ("nobody@example.invalid", ["admin"] if uid == "admin" else ["user"]))
    app = FastAPI()
    app.include_router(admin_site.router)
    app.dependency_overrides[get_db] = lambda: db_session
    return TestClient(app, raise_server_exceptions=False)


@pytest.mark.parametrize("path", [FIGURES, f"{FIGURES}/one?key=debt-payments:2025/26"])
@pytest.mark.parametrize("who, status", [(None, 401), ("made-up", 401), ("reader", 403), ("admin", 200)])
def test_figures_are_for_admins_only(site, path, who, status):
    answer = site.get(path, headers={"Authorization": f"Bearer {who}"} if who else {})
    assert answer.status_code == status and answer.headers["cache-control"] == "private, no-store"


@pytest.mark.parametrize("query, status", [("?group=counties&q=Nairobi&page=1", 200), ("?group=people", 422), ("?page=0", 422),
                                           ("?q=" + "a" * 81, 422), ("/one?key=county-unpaid-bills:nandi:2025/26", 404), ("/one", 422)])
def test_what_can_be_asked(site, query, status):
    answer = site.get(FIGURES + query, headers={"Authorization": "Bearer admin"})
    assert answer.status_code == status
    if status == 200:
        assert answer.json()["figures"][0]["key"] == "county-unpaid-bills:nairobi:2025/26"
