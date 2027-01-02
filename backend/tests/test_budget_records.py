"""The figures the approved Counties and Budget pages draw (#1324).

Every table is held to the total the report itself prints, and every figure to
the PDF page it was read on.
"""

from __future__ import annotations

import pytest
from seeding.cob_report_tables import (
    ReportTableError,
    TableSpec,
    column_differences,
    read_county_table,
)
from services import budget_records as records

BASE = "/api/v1/budget-records"
QUARTER = "year=2026-27&part=first-3-months"


def _get(client, path):
    response = client.get(BASE + path)
    assert response.status_code == 200, response.text
    return response.json()


# ── The report's own totals ─────────────────────────────────────────────────

def test_every_table_adds_up_to_the_total_the_report_prints():
    from seeding.nightly_checks.check_tables_add_up import reviewed_tables

    assert reviewed_tables() == []


@pytest.mark.parametrize("key,table", [(k, t) for k in records.COUNTY_REPORTS for t in records.load(k)["tables"]])
def test_every_table_names_all_47_counties_and_the_page_of_each(key, table):
    entry = records.load(key)["tables"][table]
    assert len(entry["rows"]) == 47
    assert all(row["page"] in entry["pages"] for row in entry["rows"].values())


def test_the_2025_26_totals_are_the_ones_in_the_brief(client):
    everyone = _get(client, "/counties?year=2025-26")["all_counties"]
    assert everyone["spending"]["given_kes"] == 648_234_410_000
    assert everyone["spending"]["spent_kes"] == 496_578_370_000
    assert everyone["spending"]["spent_pct"] == 76.6
    assert everyone["unpaid_bills"]["total_kes"] == 172_526_690_000
    nairobi = _get(client, "/counties/nairobi?year=2025-26")
    assert round(nairobi["unpaid_bills"]["total_kes"] / 1e9, 2) == 86.90


def test_ministry_groups_add_up_to_the_national_total(client):
    for query in ("year=2025-26", "year=2024-25", QUARTER):
        answer = _get(client, f"/national?{query}")
        for side in ("given_kes", "spent_kes"):
            assert abs(sum(g[side] for g in answer["groups"]) - answer["ministries"][side]) <= len(answer["groups"])
            for group in answer["groups"]:
                gap = sum(o[side] for o in group["offices"]) - group[side]
                assert gap == group["offices_minus_group"][side], (query, group["name"])


# ── What a reader can be told ───────────────────────────────────────────────

def test_all_47_spending_rates_come_with_their_page(client):
    rows = _get(client, "/counties?year=2025-26")["counties"]
    assert len(rows) == 47
    assert all(row["spending"]["spent_pct"] is not None for row in rows)
    assert all(row["spending"]["source"]["link"].endswith(f"#page={row['spending']['source']['page']}") for row in rows)


def test_a_part_of_a_year_is_never_sent_as_a_year(client):
    assert client.get(f"{BASE}/counties?year=2026-27").status_code == 404
    assert client.get(f"{BASE}/national?year=2026-27").status_code == 404
    quarter = _get(client, f"/counties?{QUARTER}")
    assert quarter["period"]["label"] == "2026/27, first 3 months"
    assert quarter["period"]["is_full_year"] is False
    assert quarter["spending_mark"]["applies"] is False and quarter["spending_mark"]["counties_below"] is None


def test_the_70_mark_is_ours_and_says_so(client):
    mark = _get(client, "/counties?year=2025-26")["spending_mark"]
    assert (mark["value"], mark["set_by"], mark["is_legal_target"]) == (70, "AuditGava", False)


def test_a_missing_figure_is_null_with_a_reason(client):
    nandi = _get(client, "/counties/nandi?year=2025-26")["unpaid_bills"]
    assert nandi["total_kes"] is None and nandi["absent_reason"]


def test_an_unknown_county_or_year_is_not_found(client):
    assert client.get(f"{BASE}/counties/atlantis?year=2025-26").status_code == 404
    assert client.get(f"{BASE}/counties?year=1999-00").status_code == 404


# ── Reading a table ─────────────────────────────────────────────────────────

def test_a_wrong_cell_shows_up_as_a_gap_with_the_total():
    """The check behind every table above does notice one shilling cell gone wrong."""
    import copy

    from seeding.nightly_checks import check_tables_add_up as check

    good = records.load("county_2025_26")
    bad = copy.deepcopy(good)
    bad["tables"]["budget"]["rows"]["baringo"]["budget"] += 300_000
    original = records.load
    try:
        records.load = lambda key: bad if key == "county_2025_26" else original(key)
        found = check.reviewed_tables()
    finally:
        records.load = original
    assert len(found) == 1 and "Table 2.5" in found[0] and "budget" in found[0]


SPEC = TableSpec(name="demo", number="Table 9.9", pages=(4, 5), header="Budget Estimates",
                 columns=("budget", "spent"), additive=("budget", "spent"))


def _pages(*, drop=None, twice=None, total=True):
    from seeding.cob_report_tables import COUNTY_SLUGS

    lines = [[slug.replace("-", " ").title(), "1,000.50", "-" if slug == "nandi" else "900"]
             for slug in COUNTY_SLUGS if slug != drop]
    lines += [[twice, "1", "1"]] if twice else []
    lines += [["Total", "47,023.50", "41,400"]] if total else []
    heading = ["County", "Budget Estimates (Kshs. Million)", "Expenditure"]
    return {4: [[heading, *lines[:20]]], 5: [[heading, *lines[20:]]]}


def test_a_table_is_read_across_pages_in_whole_shillings():
    table = read_county_table(_pages(), SPEC)
    assert len(table.rows) == 47 and table.rows["baringo"]["budget"] == 1_000_500_000
    assert (table.rows["baringo"]["page"], table.rows["west-pokot"]["page"]) == (4, 5)
    assert column_differences(table) == {}


@pytest.mark.parametrize("pages,words", [
    (_pages(drop="kisumu"), "no row for kisumu"),
    (_pages(twice="Baringo"), "printed twice"),
    (_pages(total=False), "no total row"),
])
def test_a_partly_read_table_is_refused(pages, words):
    with pytest.raises(ReportTableError, match=words):
        read_county_table(pages, SPEC)


def test_a_reader_is_told_when_the_ages_add_up_to_more_than_the_bills():
    """Narok: bills of 4,245.69M (p. 52), but its executive alone ages 4,381.96M (p. 54)."""
    told = {c["id"]: [n for n in c["notes"] if n["about"] == "unpaid_bills_by_age"]
            for c in records.counties("2025-26")["counties"]}
    assert "136.3M more than its unpaid bills" in told["narok"][0]["text"]
    assert told["narok"][0]["source"]["page"] == 54
    assert sorted(slug for slug, notes in told.items() if notes) == ["kiambu", "narok", "tharaka-nithi"]


def test_the_counties_a_sentence_names_are_read_from_the_sentence():
    from scripts.build_cob_reference import NOT_REPORTED, named_in

    named = {(key, rule["table"], rule["page"]): len(named_in(rule["quote"]))
             for key, rules in NOT_REPORTED.items() for rule in rules}
    assert named[("county_2025_26", "owed_to_county", 39)] == 12
    assert named[("county_2025_26", "bill_ages_assembly", 53)] == 9
    with pytest.raises(ReportTableError, match="names no county"):
        named_in("did not report revenue arrears")


# ── The names and aims of a county's own income ───────────────────

HEAD = ["Total Rev-\nenues (in\naccrual basis)", "Revenue\nPerformance"]


def test_an_aim_is_read_when_the_heading_breaks_the_word_targeted():
    from seeding.cob_report_tables import read_revenue_streams

    embu = [
        ["Revenue Stream", "Annual Target-\ned Revenue", "Actual Receipts\n(Kshs.)", "Revenue\nArrears", *HEAD],
        ["Facility Improvement Financing (FIF)", "", "", "", "", ""],
        ["SHIF", "913,227,036", "893,240,733", "", "893,240,733", "98"],
        ["Sub-Total", "913,227,036", "893,240,733", "-", "893,240,733", "98"],
        ["Appropriations in Aid", "", "", "", "", ""],
        ["", "52,000,000", "1,148,679", "-", "1,148,679", "2"],
        ["Sub-Total", "52,000,000", "1,148,679", "-", "1,148,679", "2"],
    ]
    kisumu = [
        ["No", "Revenue Stream T", "argeted Reve-\nnue (Kshs.)", "Actual Receipts\n(Kshs.)", "Revenue Arrears", *HEAD],
        ["", "F Appropriations in Aid", None, None, None, None, None],
        ["", "Other Department\n1\nRevenue (AiA)", "91,180,045", "124,070,871", "-24,279,724", "99,791,147", "109.44"],
        ["", "Sub-Total", "91,180,045", "124,070,871", "-24,279,724", "99,791,147", "109.44"],
    ]
    sections = read_revenue_streams([(146, embu)])
    assert [(s["name"], s["target"]) for s in sections["hospital"]["streams"]] == [("SHIF", 913_227_036)]
    assert [(s["name"], s["target"]) for s in sections["aia"]["streams"]] == [("", 52_000_000)]
    aid = read_revenue_streams([(351, kisumu)])["aia"]
    assert aid["target"] == 91_180_045
    assert [(s["name"], s["target"]) for s in aid["streams"]] == [("Other Department Revenue (AiA)", 91_180_045)]


@pytest.mark.parametrize("section,printed,label", [
    ("own", "Other Incomes", "Other income"),
    ("own", "PARK FEES", "Park fees"),
    ("own", "PHYSICAL PLANNING AND DEVELOPMENT", "Physical planning and development"),
    ("own", "Miraa Cess", "Miraa cess"),
    ("own", "Revenue from Kisii Agricultural Training Centre", "Revenue from Kisii Agricultural Training Centre"),
    ("own", "SHIF/Cost Sharing", "SHIF/cost sharing"),
    ("aia", "Appropriation-in-Aid (AiA) - Liquor fee", "Liquor fee"),
    ("aia", "Other Department Revenue (AiA)", "Other department revenue"),
    ("aia", "", "Not named in the report"),
])
def test_an_income_line_has_a_clean_name(section, printed, label):
    from scripts.build_cob_reference import income_label

    assert income_label(section, printed) == label


def test_no_county_shows_a_jumbled_income_name():
    import re

    streams = [(county, key, line) for county, sections in records.load("county_2025_26")["income_streams"].items()
               for key, section in sections.items() for line in section["streams"]]
    assert len(streams) > 500
    for county, key, line in streams:
        label = line["label"]
        assert re.match(r"[A-Z0-9]", label), (county, label)
        assert not re.search(r"\d,\d{3}|[a-z][A-Z]|A\.?-?[iI]\.?-?A\b|[a-z]- [a-z]", label), (county, label)
        assert not re.search(r"[A-Z]{7}", label.replace("MEDIBOSS", "")), (county, label)


def test_a_printed_aim_never_goes_missing(client):
    """Embu and Kisumu print their aims; the page must not say none was set."""
    for county, aims in {"embu": {"hospital": 913_227_036, "aia": 52_000_000},
                         "kisumu": {"hospital": 2_666_952_862, "aia": 91_180_045}}.items():
        groups = {g["key"]: g for g in _get(client, f"/counties/{county}?year=2025-26")["income_streams"]["groups"]}
        assert {key: groups[key]["aim_kes"] for key in aims} == aims


# ── Which years the public pages show first ─────────────────────────────────

def test_the_years_to_show_are_the_newest_of_each_kind(client):
    from services import audit_accounts, fiscal_records

    body = _get(client, "/periods")
    years = body["years"]
    assert set(years) == {"county_spending", "national_spending", "plan", "county_audit", "national_audit"}
    assert years["county_spending"] == body["default_county_year"]
    assert years["plan"] == fiscal_records.fiscal_years()["years"][0]["path"]
    assert years["county_audit"] == audit_accounts.county_years()[0]["year"]
    assert years["national_audit"] == audit_accounts.national_years()[0]


def test_a_new_report_moves_its_year_and_part_of_a_year_never_does(client, monkeypatch):
    from services import audit_accounts, fiscal_records

    def report(year, part=None):
        return {"year": year, "part": part, "is_full_year": part is None}

    monkeypatch.setattr(records, "periods", lambda: {
        "counties": [report("2025-26"), report("2026-27"), report("2027-28", "first-6-months")],
        "national": [report("2027-28", "first-9-months"), report("2025-26")],
    })
    monkeypatch.setattr(fiscal_records, "fiscal_years", lambda: {"years": [{"path": "2026-27"}, {"path": "2027-28"}]})
    monkeypatch.setattr(audit_accounts, "county_years", lambda: [{"year": "2024/25"}, {"year": "2025/26"}])
    monkeypatch.setattr(audit_accounts, "national_years", lambda: ["2024/25"])
    assert _get(client, "/periods")["years"] == {
        "county_spending": "2026-27", "national_spending": "2025-26", "plan": "2027-28",
        "county_audit": "2025/26", "national_audit": "2024/25",
    }


@pytest.mark.parametrize("part,status", [("first-6-months", 404), ("first-9-months", 404), ("first-5-months", 422)])
def test_a_part_we_know_but_dont_hold_is_not_found(client, part, status):
    for path in ("/counties", "/counties/nairobi", "/national"):
        assert client.get(f"{BASE}{path}?year=2026-27&part={part}").status_code == status
