"""What the owner sees before a press: totals, what to look at first, notes, and the figures that need their word."""
import json

import pytest

from services import budget_records as records, new_report_changes as changes, new_reports
from tests.new_reports_site import site
from tests.test_new_reports import report
from tests.test_new_reports_at_night import whole  # noqa: F401


@pytest.fixture
def server(whole, monkeypatch):  # noqa: F811
    return site(whole, monkeypatch, files=("county_2024_25", "national_2024_25", "county_2026_27_first_3_months"))


def cell(record, county="mombasa", table="budget", column="spent", value=None):
    record["tables"][table]["rows"][county][column] = value
    return record


def half_year(**over):
    """The same first 3 months, as if they were 6: every figure that adds up stays or grows."""
    return report("county_2026_27_first_3_months", part="first-6-months", sha256="6" * 64, covers_to="2026-12-31", **over)


# ── What to look at first ────────────────────────────────────────────────────

@pytest.mark.parametrize("old,new,why", [
    (100, 200, "doubled"), (100, 199, None), (100, 50, "halved"), (100, 51, None), (0, 5, "doubled"), (5, 0, "halved"),
    (None, 5, None), (5, None, None), (0, 0, None), (-5, 5, None)])
def test_doubled_and_halved(old, new, why):
    assert changes.jumped(old, new) == why


@pytest.mark.parametrize("key,seen,against", [
    ("county_2025_26", ["county_2024_25", "county_2026_27_first_3_months"], "2024/25"),
    ("county_2026_27_first_3_months", ["county_2024_25", "county_2025_26"], None),
    ("county_2024_25", ["county_2025_26"], None), ("county_2024_25", ["county_2024_25", "county_2025_26"], "2024/25")])
def test_what_a_report_is_held_against(key, seen, against):
    found = changes.compared_with(records.load(key), [records.load(one) for one in seen])
    assert (found and found["year"]) == against


def test_a_part_of_a_year_is_held_against_the_part_it_replaces(server):
    """Spending and income add up from July, so they can't go down. Budgets and unpaid bills can move either way."""
    found = server.look(server.add(half_year()))
    assert found["compared_with"] == "The counties’ report, first 3 months of 2026/27" and found["look_first"] == []
    was = report("county_2026_27_first_3_months")["tables"]["budget"]["rows"]
    lower = cell(half_year(), value=was["mombasa"]["spent"] - 1)
    more = cell(cell(lower, "nakuru", value=was["nakuru"]["spent"] * 5), "kisumu", column="budget", value=was["kisumu"]["budget"] * 2)
    found = server.look(server.add({**more, "sha256": "7" * 64}))
    assert {(one["county"], one["what"], one["why"]) for one in found["look_first"]} == {
        ("mombasa", "spent", "went_down"), ("kisumu", "given", "doubled")}


def test_a_full_year_is_held_against_the_last_one_with_page_and_link(server):
    was = report("county_2024_25")["tables"]["budget"]["rows"]["mombasa"]
    record = cell(report("county_2025_26"), value=was["spent"] * 3)
    found = server.look(server.add(record))["look_first"]
    line = next(one for one in found if (one["county"], one["what"]) == ("mombasa", "spent"))
    page = record["tables"]["budget"]["rows"]["mombasa"]["page"]
    assert (line["why"], line["old"], line["new"], line["page"], line["link"]) == (
        "doubled", was["spent"], was["spent"] * 3, page, f"{record['url']}#page={page}")


def test_two_files_for_the_same_months_show_every_figure_that_differs(server):
    was = report("county_2024_25")["tables"]["budget"]["rows"]["mombasa"]["spent"]
    found = server.look(server.add(cell(report("county_2024_25", sha256="8" * 64), value=was + 1)))
    assert [(one["county"], one["why"]) for one in found["look_first"]] == [("mombasa", "differs")]


# ── The totals, and a figure that isn't there ────────────────────────────────

def test_a_figure_that_is_not_there_is_null_with_its_reason_and_never_0(server):
    lines = {one["what"]: one for one in server.look(server.add(report("county_2026_27_first_3_months", year="2027/28")))["totals"]}
    assert lines["spent"]["old"] is None and lines["spent"]["old_absent"] == "not_on_site" and lines["spent"]["new"] > 0
    whole_year = records.load("county_2025_26")
    for what, (table, column) in changes.COUNTY_FIGURES.items():
        for slug, row in whole_year["tables"][table]["rows"].items():
            one = changes.county_cell(whole_year, slug, what)
            assert one["value"] == row.get(column) and (one["value"] is None) == (one["absent"] == "left_out")


def test_every_county_has_old_beside_new_and_its_score(server, monkeypatch):
    monkeypatch.setattr(new_reports, "money_scores", lambda db: lambda record, slug: {"value": 61 if record else None, "absent": None if record else "not_on_site"})
    mine = server.add(report("county_2025_26"))
    lines = server.ask("GET", f"/{mine}/counties").json()["counties"]
    assert len(lines) == 47
    mombasa = next(one for one in lines if one["county"] == "mombasa")
    assert mombasa["figures"]["spent"]["old"] == records.load("county_2024_25")["tables"]["budget"]["rows"]["mombasa"]["spent"]
    assert mombasa["figures"]["money_score"]["new"] == 61
    # Once it is up, "old" is still what it took the place of.
    assert server.press("put-up", mine).status_code == 200
    after = server.ask("GET", f"/{mine}/counties").json()["counties"]
    assert after == lines


# ── Offices ──────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("one,other,same", [
    ("Technology & Digital Economy", "Technology and Digital Economy", True),
    ("State Department for  Housing ", "State department for Housing", True),
    ("State Department for Housing", "State Department for Housing and Urban Development", False)])
def test_offices_are_the_same_only_when_their_names_are(one, other, same):
    assert (changes.office_key(one) == changes.office_key(other)) is same


def test_an_office_we_are_not_sure_of_is_new_or_gone_and_never_compared(server):
    found = server.look(server.add(report("national_2025_26")))
    new, old = ({changes.office_key(o["name"]): o["name"] for s in records.load(key)["sectors"] for o in s["offices"]}
                for key in ("national_2025_26", "national_2024_25"))
    # 76 are printed letter for letter the same. The 77th is Technology, with "&" in one year and "and" in the other.
    assert len(new.keys() & old.keys()) == 77 and len(set(new.values()) & set(old.values())) == 76 and len(new) == 87
    assert set(found["offices"]["new"]) == {new[key] for key in new.keys() - old.keys()}
    assert not {one["office"] for one in found["look_first"]} & set(found["offices"]["new"])


def test_a_name_printed_twice_is_nobodys():
    record = report("national_2025_26")
    office = record["sectors"][0]["offices"][0]
    record["sectors"][1]["offices"].append(dict(office))
    assert changes.office_key(office["name"]) not in changes.offices_of(record)


# ── Promises ─────────────────────────────────────────────────────────────────

def test_the_page_says_which_promises_stay(server):
    kept = [{"group": "health", "label": "Made up", "stays": True}, {"group": "education", "label": "Another", "stays": False}]
    found = server.look(server.add(report("national_2025_26", promises_kept=kept)))["promises"]
    assert found == {"stay": 1, "of": 2, "which": [{"group": "health", "name": "Made up", "stays": True},
                                                   {"group": "education", "name": "Another", "stays": False}]}


# ── What needs the owner's word ──────────────────────────────────────────────

def say(server, mine, what, answer):
    return server.ask("PUT", f"/{mine}/confirm", json={"what": what, "answer": answer})


def nation(server):
    return json.loads(server.public("/national?year=2025-26")[1])


def test_a_national_report_waits_for_the_owners_word_and_shows_only_what_is_right(server):
    mine = server.add(report("national_2025_26"))
    assert server.look(mine)["left_to_confirm"] == 2 and not server.look(mine)["can_put_up"]
    refused = server.press("put-up", mine)
    assert refused.status_code == 409 and refused.json() == new_reports.reason("confirm_first")
    assert say(server, mine, "budget_stages", "right").json()["left_to_confirm"] == 1
    assert say(server, mine, "unpaid_bills", "left_out").json()["can_put_up"] is True
    assert server.press("put-up", mine).status_code == 200
    shown = nation(server)
    assert [s["amount_kes"] for s in shown["budget_stages"]["stages"]] == [4690000000000, 5500000000000, 5270000000000]
    bills = shown["unpaid_bills"]
    assert bills["total_kes"] is None and bills["absent_reason"] == "The report says this in one place only, and we couldn’t check it, so we don’t show it."
    assert [what for _, what, _, _ in server.history()] == ["reports.confirmed"] * 2 + ["reports.put_up"]


def test_the_owner_can_take_their_word_back(server):
    mine = server.add(report("national_2025_26"))
    say(server, mine, "budget_stages", "right"), say(server, mine, "unpaid_bills", "right")
    assert say(server, mine, "unpaid_bills", None).json()["left_to_confirm"] == 1
    assert server.press("put-up", mine).json()["code"] == "confirm_first"


def test_a_counties_report_has_nothing_to_confirm(server):
    assert say(server, server.add(report("county_2025_26")), "unpaid_bills", "right").json()["code"] == "nothing_to_confirm"


# ── Notes ────────────────────────────────────────────────────────────────────

def write(server, mine, **over):
    given = {"county": "mombasa", "what": "spent", "words": "It counts two years.", "page": 43, **over}
    return server.ask("PUT", f"/{mine}/notes", json=given)


def test_a_note_on_a_county_is_shown_beside_its_figure_once_the_report_is_up(server):
    mine = server.add(report("county_2025_26"))
    assert write(server, mine).status_code == 200
    was = server.public("/counties/mombasa?year=2025-26")
    assert was[0] == 404
    assert server.press("put-up", mine).status_code == 200
    assert "It counts two years." in server.public("/counties/mombasa?year=2025-26")[1]
    assert "It counts two years." not in server.public("/counties/nakuru?year=2025-26")[1]
    assert write(server, mine, words="Another").json()["code"] == "not_waiting"


def test_a_note_on_an_office_and_one_note_for_each(server):
    mine = server.add(report("national_2025_26"))
    office = records.load("national_2025_26")["sectors"][0]["offices"][0]["name"]
    for what in ("given", "spent"):
        assert write(server, mine, county=None, office=office, what=what).status_code == 200
    assert len(server.rows()[mine]["notes"]) == 1
    say(server, mine, "budget_stages", "right"), say(server, mine, "unpaid_bills", "right")
    assert server.press("put-up", mine).status_code == 200
    shown = [o for g in nation(server)["groups"] for o in g["offices"] if o["name"] == office]
    assert shown[0]["note"] == "It counts two years." and shown[0]["note_source"]["page"] == 43


@pytest.mark.parametrize("over,code", [
    ({"county": "atlantis"}, "no_such_figure"), ({"office": "Health"}, "no_such_figure"), ({"page": None}, "words_first"),
    ({"page": 4000}, "page_not_there")])
def test_a_note_needs_a_figure_and_a_page_of_this_report(server, over, code):
    mine = server.add(report("county_2025_26", page_count=600))
    answer = write(server, mine, **over)
    assert answer.status_code == 409 and answer.json()["code"] == code and not server.rows()[mine]["notes"]


def test_empty_words_take_a_note_off_and_the_history_keeps_no_words(server):
    mine = server.add(report("county_2025_26"))
    write(server, mine), write(server, mine, words="  ", page=None)
    assert server.rows()[mine]["notes"] == []
    assert [what for _, what, _, _ in server.history()] == ["reports.note_saved", "reports.note_taken_off"]
    assert "two years" not in json.dumps([payload for *_, payload in server.history()])


# ── The list ─────────────────────────────────────────────────────────────────

def test_an_earlier_part_leaves_the_list_once_readers_see_a_later_one(server):
    early = server.add(report("county_2026_27_first_3_months", sha256="1" * 64))
    later = server.add(half_year())
    assert {one["id"] for one in server.ask("GET").json()["waiting"]} == {early, later}
    assert server.press("put-up", later).status_code == 200
    found = server.ask("GET").json()
    assert found["waiting"] == [] and found["count"] == 0
    periods = json.loads(server.public("/periods")[1])
    assert [(one["label"]) for one in periods["counties"]] == ["2024/25", "2026/27, first 6 months"], "one entry for each year"
    assert periods["default_county_year"] == "2024-25", "the last full year stays first"


@pytest.mark.parametrize("newest,comes", [
    ({"year": "2025/26", "part": None}, ("2026-27", "first-3-months")), ({"year": "2026/27", "part": "first-3-months"}, ("2026-27", "first-6-months")),
    ({"year": "2026/27", "part": "first-6-months"}, ("2026-27", "first-9-months")), ({"year": "2026/27", "part": "first-9-months"}, ("2026-27", None)),
    ({"year": "2099/00", "part": None}, ("2100-01", "first-3-months"))])
def test_which_report_comes_next(newest, comes):
    found = new_reports._next("county", newest)
    assert (found["year"], found["part"]) == comes


def test_one_we_could_not_read_says_which_check_failed_and_never_goes_up(server):
    check = {"ok": False, "code": "offices_have_totals", "page": 335, "detail": {"problem": "no_total_row", "table": "Table 4.236", "office": "Made up"}}
    mine = server.add(report("national_2025_26"), state="unreadable", body=None, checks=[check])
    [card] = server.ask("GET").json()["waiting"]
    assert card["problem"] == {**check, "link": f"{card['url']}#page=335"} and card["look_first"] is None
    found = server.look(mine)
    assert (found["can_put_up"], found["totals"], found["look_first"], found["to_confirm"]) == (False, [], [], [])
    assert server.press("put-up", mine).json()["code"] == "unreadable"


def test_the_press_is_told_to_the_admin_who_made_it_and_to_nobody_by_name(server):
    from tests.new_reports_site import SECOND_OWNER

    mine = server.add(report("county_2025_26"))
    assert server.press("put-up", mine).json()["put_up_by_you"] is True
    other = server.look(mine, SECOND_OWNER)
    assert other["put_up_by_you"] is False and "example.invalid" not in json.dumps(other)
