"""The reader finds every table by its title, and stops where it can't be sure. On reports printed again from our own files."""
import copy

import pytest

from seeding import cob_report_reader as reader, isolated_parser
from services import budget_records as records
from tests import printed_report as printed

COUNTY, NATIONAL = "county_2025_26", "national_2025_26"


def record(key, **over):
    return {**copy.deepcopy(records.load(key)), **over}


def last(reading):
    """The check that stopped it. A report that stopped has no record at all."""
    assert reading.body is None and [check["ok"] for check in reading.checks] == [True] * (len(reading.checks) - 1) + [False]
    return reading.checks[-1]


def problem(reading):
    check = last(reading)
    return check["code"], check["detail"]["problem"]


# ── The whole report ─────────────────────────────────────────────────────────

@pytest.mark.parametrize("key", [COUNTY, "county_2026_27_first_3_months"])
def test_every_figure_of_the_counties_report_comes_back(key, monkeypatch):
    was = record(key)
    found = printed.read(printed.county(was), was, monkeypatch)
    assert [check["code"] for check in found.checks] == list(reader.STEPS["county"]) and all(c["ok"] for c in found.checks)
    nothing = 0
    for name, table in found.body["tables"].items():
        mine = was["tables"][name]
        assert (table["table"], table["pages"], table["printed_total"]) == (mine["table"], mine["pages"], mine["printed_total"])
        for county, row in table["rows"].items():
            for column, value in row.items():
                if column != "absent" and value != mine["rows"][county][column]:
                    # Only a nil beside a blank may differ: our print has a dash for both.
                    assert not value and not mine["rows"][county][column], (name, county, column)
                    nothing += 1
    assert set(found.body["tables"]) == set(was["tables"]) - {"money_in"} and nothing < 70
    assert found.body["income_streams" if "income_streams" in was else "notes"] == was.get("income_streams", [])


@pytest.mark.parametrize("key", [NATIONAL, "national_2024_25", "national_2026_27_first_3_months"])
def test_every_group_and_office_of_the_national_report_comes_back(key, monkeypatch):
    was = record(key)
    found = printed.read(printed.national(was), was, monkeypatch)
    assert [check["code"] for check in found.checks] == list(reader.STEPS["national"]) and all(c["ok"] for c in found.checks)
    for mine, theirs in zip(was["sectors"], found.body["sectors"], strict=True):
        for what in ("id", "name", "given", "spent", "page", "development", "recurrent", "offices_differ_by"):
            assert theirs[what] == mine[what]
        assert [(o["table"], o["page"], o["given"], o["spent"]) for o in theirs["offices"]] == [
            (o["table"], o["page"], o["given"], o["spent"]) for o in mine["offices"]]
        assert [(p["label"], p["given"], p["spent"]) for p in theirs["parts"]] == [
            (p["label"], p["given"], p["spent"]) for p in mine["parts"]]


# ── Whose report it is ───────────────────────────────────────────────────────

@pytest.mark.parametrize("key,asked", [
    (COUNTY, {"year": "2024/25"}), (COUNTY, {"part": "first-6-months"}), (COUNTY, {"kind": "national"}),
    (NATIONAL, {"year": "2026/27"}), ("national_2026_27_first_3_months", {"part": ""})])
def test_another_cover_stops_it(key, asked, monkeypatch):
    was = record(key)
    paper = printed.county(was) if key == COUNTY else printed.national(was)
    found = printed.read(paper, was, monkeypatch, **asked)
    assert problem(found) == ("its_report", "wrong_cover") and found.checks[0]["page"] == 1


def test_a_cover_that_isnt_the_publishers_stops_it(monkeypatch):
    was = record(COUNTY)
    paper = printed.county(was)
    paper.words[1] = [(at, words.replace("Controller of Budget", "Auditor-General")) for at, words in paper.words[1]]
    found = printed.read(paper, was, monkeypatch)
    assert problem(found) == ("its_report", "wrong_cover")
    assert found.checks[0]["detail"]["said"] == {"kind": None, "year": None, "part": None}


# ── The counties' tables ─────────────────────────────────────────────────────

def test_a_table_that_moved_is_found_by_its_title(monkeypatch):
    """Another year has one more table in front, so every number and page is another."""
    was = record(COUNTY)
    for table in was["tables"].values():
        table["pages"] = [page + 7 for page in table["pages"]]
        table["table"] = f"Table 2.{int(table['table'].split('.')[-1]) + 3}" if "." in table["table"] else table["table"]
        for row in [*table["rows"].values(), table["printed_total"]]:
            row["page"] += 7
    found = printed.read(printed.county(was), was, monkeypatch)
    for name, table in found.body["tables"].items():
        assert (table["table"], table["pages"]) == (was["tables"][name]["table"], was["tables"][name]["pages"])


@pytest.mark.parametrize("name", [kind.name for kind in reader.COUNTY_TABLES if kind.needed])
def test_a_table_that_isnt_there_stops_it(name, monkeypatch):
    was = record(COUNTY)
    del was["tables"][name]
    found = printed.read(printed.county(was), was, monkeypatch)
    assert problem(found) == ("all_counties", "table_not_found") and found.checks[-1]["detail"]["table"] == name


def test_without_any_table_of_how_old_the_bills_are_it_stops(monkeypatch):
    was = record(COUNTY)
    del was["tables"]["bill_ages_executive"], was["tables"]["bill_ages_assembly"]
    found = printed.read(printed.county(was), was, monkeypatch)
    assert problem(found) == ("all_counties", "table_not_found") and found.checks[-1]["detail"]["table"] == "bill_ages"


@pytest.mark.parametrize("name", ["stalled", "owed_to_county"])
def test_a_table_only_some_reports_have_may_be_missing(name, monkeypatch):
    was = record(COUNTY)
    del was["tables"][name]
    found = printed.read(printed.county(was), was, monkeypatch)
    assert found.body is not None and name not in found.body["tables"]


def test_arrears_of_one_day_only_are_another_table(monkeypatch):
    """Before a year is over the same title stands over other columns. Reading those as two dates would be wrong."""
    was = record(COUNTY)
    paper = printed.county(was)
    paper.cells[38][-1][1][0][1:] = ["Arrears as at 31 March 2026", *[""] * 7]
    found = printed.read(paper, was, monkeypatch)
    assert found.body is not None and "owed_to_county" not in found.body["tables"]


@pytest.mark.parametrize("name,page", [("spending", 41), ("budget", 43), ("unpaid_bills", 51)])
def test_a_county_that_is_missing_stops_it(name, page, monkeypatch):
    was = record(COUNTY)
    table = was["tables"][name]
    county = next(slug for slug, row in table["rows"].items() if row["page"] == page)
    del table["rows"][county]
    found = printed.read(printed.county(was), was, monkeypatch)
    assert problem(found) == ("all_counties", "county_missing")
    assert (found.checks[-1]["detail"]["county"], found.checks[-1]["detail"]["table"]) == (county, table["table"])


def test_a_table_without_its_total_stops_it(monkeypatch):
    was = record(COUNTY)
    paper = printed.county(was)
    for at, rows in paper.cells[was["tables"]["budget"]["printed_total"]["page"]]:
        rows[:] = [row for row in rows if row[0] != "Total"]
    assert problem(printed.read(paper, was, monkeypatch)) == ("all_counties", "no_total_row")


def test_rows_that_miss_the_total_by_more_than_ever_stop_it(monkeypatch):
    """Table 2.10 of 2024/25 is off by 3.28 million, the most in the six reports we hold. One step past it stops."""
    was = record(COUNTY)
    total = was["tables"]["spending"]["printed_total"]
    off = was["tables"]["spending"]["rows_differ_from_printed_total"].get("salaries", 0)
    total["salaries"] -= reader.BIGGEST_GAP // 10_000 * 10_000 - off
    found = printed.read(printed.county(was), was, monkeypatch)
    assert found.body is not None
    assert any(miss["figure"] == "salaries" for miss in found.checks[2]["detail"]["misses"])
    total["salaries"] -= 10_000
    found = printed.read(printed.county(was), was, monkeypatch)
    assert problem(found) == ("tables_add_up", "gap_too_big")
    assert found.checks[-1]["detail"]["most"] == reader.BIGGEST_GAP == 3_277_460


def test_projects_may_miss_their_total_by_one(monkeypatch):
    was = record(COUNTY)
    assert was["tables"]["stalled"]["rows_differ_from_printed_total"]["projects"] == -1
    was["tables"]["stalled"]["printed_total"]["projects"] += 1
    assert problem(printed.read(printed.county(was), was, monkeypatch)) == ("tables_add_up", "gap_too_big")


def test_columns_in_another_order_stop_it(monkeypatch):
    """Spending and budget changed places. Every row still makes its total, so only the sums across can tell."""
    was = record(COUNTY)
    table = was["tables"]["unpaid_bills"]
    for row in [*table["rows"].values(), table["printed_total"]]:
        row["executive"], row["assembly"] = row["assembly"], row["executive"]
    assert problem(printed.read(printed.county(was), was, monkeypatch)) == ("tables_add_up", "columns_differ")


def test_the_same_figure_in_two_tables_has_to_be_near(monkeypatch):
    was = record(COUNTY)
    table = was["tables"]["spending"]
    for row in [*table["rows"].values(), table["printed_total"]]:
        row.update({column: value * 2 for column, value in row.items() if column != "page" and value})
    found = printed.read(printed.county(was), was, monkeypatch)
    assert problem(found) == ("tables_add_up", "two_tables_differ")


@pytest.mark.parametrize("name", ["bill_ages_executive", "bill_ages_assembly"])
def test_a_table_in_shillings_is_read_as_shillings(name, monkeypatch):
    """The ages of bills came in shillings in the report for nine months of 2025/26, under a heading that says millions."""
    was = record(COUNTY)
    real = printed.millions
    with monkeypatch.context() as patch:
        paper = printed.Paper(900)
        printed.print_cover(paper, was)
        for kind in reader.COUNTY_TABLES:
            patch.setattr(printed, "millions", (lambda value: f"{value:,}" if value else "-") if kind.name == name else real)
            if kind.name in was["tables"]:
                printed.print_county_table(paper, kind, was["tables"][kind.name])
    found = printed.read(paper, was, monkeypatch)
    assert found.body["tables"][name]["printed_total"] == was["tables"][name]["printed_total"]


def test_a_table_that_counts_its_rows_is_read_without_the_count(monkeypatch):
    """The stopped projects of nine months of 2025/26 had a number before each county."""
    was = record(COUNTY)
    paper = printed.county(was)
    for page in was["tables"]["stalled"]["pages"]:
        paper.cells[page] = [(at, [["S/No.", *rows[0]], *([str(i), *row] for i, row in enumerate(rows[1:], 1))]) for at, rows in paper.cells[page]]
    found = printed.read(paper, was, monkeypatch)
    assert found.body["tables"]["stalled"]["printed_total"] == was["tables"]["stalled"]["printed_total"]


@pytest.mark.parametrize("says,month", [("AUGUST, 2026", "2026-08"), ("November 2026", "2026-11"), ("", None)])
def test_the_month_is_the_one_on_the_cover(says, month, monkeypatch):
    was = record(COUNTY)
    paper = printed.county(was)
    paper.say(1, says)
    assert printed.read(paper, was, monkeypatch).body["printed_month"] == month


# ── Blanks ───────────────────────────────────────────────────────────────────

def test_a_group_with_nothing_in_it_is_left_out_and_never_0(monkeypatch):
    was = record(COUNTY)
    row = was["tables"]["budget"]["rows"]["kisumu"]
    for column in ("recurrent_spent", "development_spent", "spent"):
        row[column] = 0
        was["tables"]["budget"]["printed_total"][column] = sum(r[column] or 0 for r in was["tables"]["budget"]["rows"].values())
    monkeypatch.setattr(reader, "_TWO_TABLES", 1)
    found = printed.read(printed.county(was), was, monkeypatch)
    mine = found.body["tables"]["budget"]["rows"]["kisumu"]
    left = {"recurrent_spent", "development_spent", "spent", "recurrent_rate", "development_rate", "rate"}
    assert all(mine[column] is None for column in left) and set(mine["absent"]) == left
    assert mine["absent"]["spent"] == "The report prints nothing here for Kisumu, or only 0, so we show no figure."
    assert mine["budget"] == row["budget"]
    assert {"county": "kisumu", "what": "budget", "table": "Table 2.5", "page": mine["page"]} in found.checks[3]["detail"]["left_out"]


def test_every_blank_of_2025_26_is_left_out_and_no_other_figure(monkeypatch):
    """109 figures the report leaves out. A person found each. The one rule finds the same."""
    was = record(COUNTY)
    found = printed.read(printed.county(was), was, monkeypatch)

    def blanks(tables):
        return {(name, county, column) for name, table in tables.items() for county, row in table["rows"].items()
                for column in row.get("absent", {})}
    by_hand = {name: table for name, table in was["tables"].items() if name != "money_in"}
    assert blanks(found.body["tables"]) == blanks(by_hand) and len(blanks(by_hand)) >= 100


def test_a_nil_beside_a_figure_stays_a_nil(monkeypatch):
    was = record(COUNTY)
    found = printed.read(printed.county(was), was, monkeypatch)
    rows = found.body["tables"]["stalled"]["rows"]
    assert sum(row["projects"] == 0 for row in rows.values()) > 20
    assert not any("absent" in row for row in rows.values())


# ── What may be left out of a report that goes up ────────────────────────────

def test_income_lines_that_cant_be_read_are_left_out_and_said(monkeypatch):
    was = record(COUNTY)

    def no_lines():
        raise reader.ReportTableError("no table for kisumu")
    found = printed.read(printed.county(was), was, monkeypatch, streams=no_lines)
    assert found.body is not None and "income_streams" not in found.body
    assert found.checks[1]["detail"]["not_read"] == ["income_streams"]


def test_an_annex_that_cant_be_read_is_left_out_and_said(monkeypatch):
    was = record(COUNTY)
    paper = printed.county(was)
    paper.say(880, "Annex I: Revenue Performance")
    paper.table(880, [["", "a", "b", "p= i"], ["Atlantis", *["1"] * 16]])
    found = printed.read(paper, was, monkeypatch)
    assert found.body is not None and "money_in" not in found.body["tables"]
    assert found.checks[1]["detail"]["not_read"] == ["money_in"]


def test_part_of_a_year_has_no_money_scores(monkeypatch):
    was = record("county_2026_27_first_3_months")
    found = printed.read(printed.county(was), {**was, "money_score": {"made": "up"}}, monkeypatch)
    assert "money_score" not in found.body


# ── The national report ──────────────────────────────────────────────────────

def test_an_office_without_a_total_stops_it_and_is_named(monkeypatch):
    """Table 4.236 of the report for nine months of 2025/26 has none. We never add one up ourselves."""
    was = record(NATIONAL)
    paper = printed.national(was)
    office = was["sectors"][0]["offices"][2]
    for _, rows in paper.cells[office["page"]]:
        rows[:] = [row for row in rows if row[0] != "TOTAL"]
    found = printed.read(paper, was, monkeypatch)
    assert problem(found) == ("offices_have_totals", "no_total_row")
    check = found.checks[-1]
    assert (check["detail"]["office"], check["detail"]["table"], check["page"]) == (office["name"], office["table"], office["page"])


def test_a_group_that_is_gone_stops_it(monkeypatch):
    was = record(NATIONAL)
    paper = printed.national(was)
    for page, said in paper.words.items():
        paper.words[page] = [(at, words) for at, words in said if "Health Sector" not in words]
    assert problem(printed.read(paper, was, monkeypatch)) == ("groups_add_up", "table_not_found")


def test_groups_that_dont_make_the_printed_total_stop_it(monkeypatch):
    was = record(NATIONAL)
    paper = printed.national(was)
    page = was["sectors"][0]["page"]
    row = paper.row(page, "MDAs Total")
    row[1] = f"{int(row[1].replace(',', '')) + 1_000:,}"
    assert problem(printed.read(paper, was, monkeypatch)) == ("groups_add_up", "groups_do_not_add_up")


def test_offices_that_miss_their_group_by_more_than_ever_stop_it(monkeypatch):
    """The health group of the first 3 months of 2026/27: one office's total row repeats the whole group's."""
    was = record(NATIONAL)
    health = next(sector for sector in was["sectors"] if sector["id"] == "health")
    gap = reader.BIGGEST_OFFICE_GAP // 10_000 * 10_000 - health["offices_differ_by"]["given"] // 10_000 * 10_000
    health["offices"][0]["given"] += gap
    assert printed.read(printed.national(was), was, monkeypatch).body is not None
    health["offices"][0]["given"] += 20_000
    found = printed.read(printed.national(was), was, monkeypatch)
    assert problem(found) == ("offices_have_totals", "gap_too_big")
    assert (found.checks[-1]["detail"]["group"], found.checks[-1]["detail"]["most"]) == ("Health", 2_785_706_740)


def test_the_newest_change_of_the_budget_is_the_one_we_take(monkeypatch):
    was = record("national_2024_25")
    paper = printed.national(was)
    for page in {sector["page"] for sector in was["sectors"]}:
        for _, rows in paper.cells[page]:
            if rows[0][0] != "Sector":
                continue
            rows[0][1:2] = ["Original Gross\nEstimates (Kshs.)", "Revised Gross Esti-\nmates I (Kshs.)"]
            for row in rows[1:]:
                row[1:1] = ["5"]
    found = printed.read(paper, was, monkeypatch)
    assert [s["given"] for s in found.body["sectors"]] == [s["given"] for s in was["sectors"]]


# ── What stands in one sentence ──────────────────────────────────────────────

def test_the_changes_of_the_budget_come_with_their_sentence(monkeypatch):
    was = record(NATIONAL)
    assert printed.read(printed.national(was), was, monkeypatch).body["budget_stages"] == was["budget_stages"]


def test_the_unpaid_bills_come_with_their_sentence_and_add_up(monkeypatch):
    was = record(NATIONAL)
    says = ("As of 30th June 2026, all is well. Pending Bills as of 30th June 2026 amounted to Kshs.475.53 billion, comprising "
            "Kshs.365.63 billion (77 per cent) for State Corporations and Kshs.109.90 billion (23 per cent) for MDAs")
    was["unpaid_bills"] = {"page": 89, "quotes": [says]}
    found = printed.read(printed.national(was), was, monkeypatch).body["unpaid_bills"]
    assert (found["total"], found["state_companies"], found["ministries"]) == (475_530_000_000, 365_630_000_000, 109_900_000_000)
    assert (found["page"], found["as_of"]) == (89, "2026-06-30")
    assert found["quotes"][0].startswith("Pending Bills as of") and found["quotes"][0].endswith("for MDAs")


@pytest.mark.parametrize("was_said,says", [("109.90", "139.90"), ("30th June 2026 amounted", "31st March 2026 amounted")])
def test_a_sentence_that_cant_be_right_gives_no_figure(was_said, says, monkeypatch):
    was = record(NATIONAL)
    sentence = ("Pending Bills as of 30th June 2026 amounted to Kshs.475.53 billion, comprising "
                "Kshs.365.63 billion (77 per cent) for State Corporations and Kshs.109.90 billion (23 per cent) for MDAs")
    was["unpaid_bills"] = {"page": 89, "quotes": [sentence.replace(was_said, says)]}
    found = printed.read(printed.national(was), was, monkeypatch)
    assert found.body is not None and found.body["unpaid_bills"] is None


# ── Promises ─────────────────────────────────────────────────────────────────

def promises_after(monkeypatch, change):
    before = record(NATIONAL)
    new = record(NATIONAL)
    sector = next(s for s in new["sectors"] if s["promises"])
    change(sector["promises"][0], new, sector)
    found = printed.read(printed.national(new), new, monkeypatch, before=before)
    listed = {(p["group"], p["label"]): p["stays"] for p in found.body["promises_kept"]}
    shown = next(s["promises"] for s in found.body["sectors"] if s["id"] == sector["id"])
    label = next(s for s in before["sectors"] if s["id"] == sector["id"])["promises"][0]["label"]
    return listed[sector["id"], label], next((p for p in shown if p["label"] == label), None)


def test_a_promise_in_the_same_words_carries_over_with_its_new_figures(monkeypatch):
    def change(promise, *_):
        promise.update(promised=777, delivered_printed="555")
    stays, shown = promises_after(monkeypatch, change)
    assert stays and (shown["promised"], shown["delivered"]) == (777, 555)


def test_a_promise_in_other_words_isnt_the_same_promise(monkeypatch):
    stays, shown = promises_after(monkeypatch, lambda promise, *_: promise.update(indicator=promise["indicator"] + " under 5"))
    assert stays is False and shown is None


def test_a_promise_under_another_group_isnt_the_same_promise(monkeypatch):
    def change(promise, new, sector):
        sector["promises"].remove(promise)
        other = next(s for s in new["sectors"] if s["id"] != sector["id"] and s["promises"]
                     and abs(s["promises"][0]["page"] - promise["page"]) > 30)
        other["promises"].append({**promise, "page": other["promises"][0]["page"]})
    everywhere = []
    told = reader._told
    monkeypatch.setattr(reader, "_told", lambda promise, *more: everywhere.append(promise["label"]) or told(promise, *more))
    stays, shown = promises_after(monkeypatch, change)
    assert stays is False and shown is None and len(everywhere) == len(set(everywhere)), "nor is it shown under the other group"


@pytest.mark.parametrize("printed_as,at_one_moment,part,delivered", [
    ("-", False, "", "gone"), ("-", False, "first-3-months", None), ("0", False, "", 0), ("0", True, "", "gone"), ("5", True, "", 5)])
def test_a_dash_or_a_0_nobody_can_vouch_for_isnt_shown(printed_as, at_one_moment, part, delivered):
    """For three months a dash says nothing was reported. For a whole year it can mean anything."""
    promise = {"label": "Made up", "unit": "", "at_one_moment": at_one_moment}
    row = reader._told(promise, "Made up", "10", printed_as, 7, part)
    assert (row["delivered"] if row else "gone") == delivered
    assert row is None or (row["delivered_absent_reason"] is None) == (delivered is not None)


def test_a_promise_printed_twice_with_other_figures_isnt_shown(monkeypatch):
    def change(promise, _, sector):
        sector["promises"].append({**promise, "delivered_printed": "1"})
    stays, shown = promises_after(monkeypatch, change)
    assert stays is False and shown is None


def test_with_nothing_before_it_there_is_nothing_to_carry_over(monkeypatch):
    was = record(NATIONAL)
    found = printed.read(printed.national(was), was, monkeypatch, before=None)
    assert found.body["promises_kept"] == [] and not any(s["promises"] for s in found.body["sectors"])


# ── Pages, and files that aren't reports ─────────────────────────────────────

@pytest.mark.parametrize("page", [None, 0, 901])
def test_a_figure_without_a_page_stops_it(page, monkeypatch):
    was = record(COUNTY)
    was["money_score"]["kisumu"]["page"] = page
    assert problem(printed.read(printed.county(was), was, monkeypatch)) == ("every_figure_has_its_page", "no_page")


def test_a_file_that_is_no_report_says_so_and_nothing_of_the_error(tmp_path, caplog):
    broken = tmp_path / "secret-name.pdf"
    broken.write_bytes(b"%PDF-1.4 not really")
    found = reader.read_report(broken, kind="county", year="2025/26", part="")
    assert found.body is None and [(c["code"], c["detail"]) for c in found.checks] == [("can_be_read", {"problem": "not_a_report"})]
    assert "secret-name" not in caplog.text


def test_an_error_of_ours_is_logged_without_its_words(monkeypatch, caplog):
    def broken(_path):
        raise RuntimeError("postgresql://someone:secret@host")
    monkeypatch.setattr(reader, "Report", broken)
    found = reader.read_report(printed.Path("made-up.pdf"), kind="county", year="2025/26", part="")
    assert found.checks[-1]["detail"] == {"problem": "not_a_report"} and "RuntimeError" in caplog.text and "secret" not in caplog.text


# ── The money a county really received ───────────────────────────────────────

def test_the_money_score_takes_what_came_in_and_falls_back_to_the_summary_table(monkeypatch):
    from seeding import pdf_parsers

    lines = [("Mombasa", "Own Source Revenue", 7_000, 5_000), ("Mombasa", "Facility Improvement Financing", 3_000, 1_500.5),
             ("Mombasa", "Equitable Share", 90_000, 90_000), ("Nakuru", "Own Source Revenue", None, 800)]
    found = [{"category": pdf_parsers.REVENUE_RECEIPTS_CATEGORY, "subcategory": what, "county": county, "allocated": aim,
              "absorbed": came, "page_ref": "p. 500"} for county, what, aim, came in lines]
    monkeypatch.setattr(pdf_parsers, "CoBQuarterlyReportParser", lambda path: type("Made", (), {"parse": lambda self: found})())
    rows = {slug: {"target": 10, "raised": 9, "page": 36} for slug in ("mombasa", "nakuru", "kwale")}
    scores = reader._money_score(printed.Paper(900), {"rows": rows})
    assert scores["mombasa"] == {"received": 6_500.5, "target": 10_000, "basis": "cash_receipts", "page": 500}
    assert scores["nakuru"] == {"received": 800, "target": None, "basis": "cash_receipts", "page": 500}
    assert scores["kwale"] == {"received": 9, "target": 10, "basis": "summary_table_actual_realised", "page": 36}


# ── A person's hand, for a release ───────────────────────────────────────────

def test_what_a_person_wrote_has_to_stand_on_its_page(monkeypatch):
    was = record(COUNTY)
    note = {"county": "kisumu", "field": "spent", "page": 41, "quote": "Kisumu said so", "note": "They said so."}
    with pytest.raises(reader.ReportTableError, match="p. 41 does not say"):
        printed.read(printed.county(was), was, monkeypatch, by_hand=reader.ByHand(notes=(note,)))
    paper = printed.county(was)
    paper.say(41, "In the end, Kisumu said so.")
    assert printed.read(paper, was, monkeypatch, by_hand=reader.ByHand(notes=(note,))).body["notes"] == [note]


def test_the_build_script_reads_with_this_reader():
    from scripts import build_cob_reference as build

    assert build.read_report is reader.read_report
    for key, meta in build.REPORTS.items():
        assert build.by_hand(key).repair is not None or key != "national_2026_27_first_3_months"
        if meta["level"] != "census":
            assert reader.dates_of(meta["year"], meta["part"] or "") == (meta["covers_from"], meta["covers_to"])


# ── The sealed place PDFs are opened in ──────────────────────────────────────

@pytest.mark.parametrize("key", ["county_2026_27_first_3_months", "national_2025_26"])
def test_what_goes_in_and_comes_out_of_the_sealed_reader_is_the_same(monkeypatch, tmp_path, key):
    """On GitHub a PDF is opened away from every login. Here the same messages go through, without the container."""
    record = records.load(key)
    paper = (printed.county if record["level"] == "county" else printed.national)(record)
    straight = printed.read(paper, record, monkeypatch)
    assert "seeding.cob_report_reader" in isolated_parser._ALLOWED_MODULES
    root, file = tmp_path / "root", tmp_path / "report.pdf"
    root.mkdir()
    file.write_bytes(b"%PDF- made up %%EOF")
    monkeypatch.setenv("SEED_PARSER_ROOT", str(root))
    asked = []

    def worker(_root, request, timeout):
        asked.append(timeout)
        return isolated_parser.worker_main(request)
    monkeypatch.setattr(isolated_parser, "_worker", worker)
    sealed = reader.read_report(file, kind=record["level"], year=record["year"], part=record["part"] or "", before=None)
    assert sealed == straight and sealed.body is not None and asked == [reader.MOST_SECONDS]
