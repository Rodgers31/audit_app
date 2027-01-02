"""The night finds a new report, reads it once and leaves it for the owner. Their site is made up."""
import hashlib
import json

import httpx
import pytest
from sqlalchemy import select

from seeding import handed_in, new_reports as night
from seeding.http_client import PdfDownloadError
from services import budget_records as records
from services.handed_in_reports import report_at
from services.report_rows import looks
from tests.new_reports_night import NOT_READ, address, as_read, their_site
from tests.new_reports_site import site
from tests.reported_mistakes_database import own_database

YEAR, LAST = ("county", "2025/26", None), ("county", "2024/25", None)
QUARTER, HALF = ("county", "2026/27", "first-3-months"), ("county", "2026/27", "first-6-months")
NATION, NATION_LAST = ("national", "2025/26", None), ("national", "2024/25", None)
PDF = b"%PDF-1.7 the year %%EOF"


@pytest.fixture(scope="module")
def whole():
    with own_database() as (engine, migrate):
        made = migrate("upgrade", "head")
        assert made.returncode == 0, made.stderr
        yield engine


@pytest.fixture
def server(whole, monkeypatch):
    """Readers see 2024/25. Nothing newer is known."""
    return site(whole, monkeypatch, files=("county_2024_25", "national_2024_25"))


@pytest.fixture
def their(whole, server, monkeypatch, tmp_path):
    """Their lists hold the two reports readers see."""
    made = their_site(whole, monkeypatch, tmp_path)
    for months, key in ((LAST, "county_2024_25"), (NATION_LAST, "national_2024_25")):
        made.has(months, 0, f"%PDF- {key} %%EOF".encode(), as_read(key), url=records.load(key)["url"])
    return made


def sha(body):
    return hashlib.sha256(body).hexdigest()


def looked(server):
    with server.engine.connect() as db:
        return {row.kind: row for row in db.execute(select(looks))}


def states(server):
    return sorted((row["year"], row["part"], row["state"]) for row in server.rows().values())


# ── A new one ────────────────────────────────────────────────────────────────

def test_a_night_with_nothing_new_keeps_nothing_and_downloads_nothing(server, their):
    done = night.look_and_read()
    assert done == {"came": {"county": "looked", "national": "looked"}, "read": []}
    assert server.rows() == {} and their.downloads() == []
    assert {row.came for row in looked(server).values()} == {"looked"}


def test_a_new_report_waits_for_the_owner_and_readers_see_nothing(server, their):
    before = [server.public(path) for path in ("/periods", "/counties?year=2024-25", "/counties?year=2025-26")]
    url = their.has(YEAR, 16482, PDF, as_read("county_2025_26"))
    night.look_and_read()
    [row] = server.rows().values()
    assert (row["state"], row["url"], row["sha256"], row["bytes"], row["added_by_owner"]) == ("ready", url, sha(PDF), len(PDF), False)
    assert (row["published_on"], row["reader"]) == ("2027-02", night.reader())
    assert [server.public(path) for path in ("/periods", "/counties?year=2024-25", "/counties?year=2025-26")] == before
    assert server.press("put-up", row["id"]).status_code == 200
    shown = json.loads(server.public("/counties?year=2025-26")[1])
    assert json.loads(server.public("/periods")[1])["default_county_year"] == "2025-26" and len(shown["counties"]) == 47


def test_its_record_has_every_part_a_file_of_a_release_has(server, their):
    their.has(YEAR, 16482, PDF, as_read("county_2025_26"))
    their.has(NATION, 16483, b"%PDF- nation %%EOF", as_read("national_2025_26"))
    night.look_and_read()
    for row in server.rows().values():
        file = records.load(f"{row['kind']}_2025_26")
        assert set(file) <= set(row["body"])
        for name in ("schema", "key", "publisher", "money_unit", "level", "year", "part", "covers_from", "covers_to"):
            assert row["body"][name] == file[name], name


def test_the_same_report_is_downloaded_and_read_once(server, their):
    url = their.has(YEAR, 16482, PDF, as_read("county_2025_26"))
    night.look_and_read()
    first = server.rows()
    for _ in range(2):
        assert night.look_and_read()["read"] == []
    assert their.downloads() == [url] and len(their.read) == 1 and server.rows() == first


def test_a_year_older_than_any_we_have_is_left_alone(server, their):
    their.has(("county", "2023/24", None), 17100, b"%PDF- old %%EOF", as_read("county_2024_25"))
    night.look_and_read()
    assert their.downloads() == [] and server.rows() == {}


def test_an_older_report_and_an_earlier_part_are_left_alone(server, their):
    their.has(("county", "2025/26", "first-9-months"), 16378, b"%PDF- nine %%EOF", as_read("county_2025_26"))
    url = their.has(YEAR, 16482, PDF, as_read("county_2025_26"))
    night.look_and_read()
    assert their.downloads() == [url] and states(server) == [("2025/26", "", "ready")]


def test_a_later_part_of_the_next_year_comes_beside_the_full_year(server, their):
    their.has(YEAR, 16482, PDF, as_read("county_2025_26"))
    their.has(QUARTER, 16495, b"%PDF- quarter %%EOF", as_read("county_2026_27_first_3_months"))
    night.look_and_read()
    assert states(server) == [("2025/26", "", "ready"), ("2026/27", "first-3-months", "ready")]


def test_the_national_promises_are_carried_from_what_readers_see(server, their):
    their.has(NATION, 16483, b"%PDF- nation %%EOF", as_read("national_2025_26"))
    their.has(YEAR, 16482, PDF, as_read("county_2025_26"))
    night.look_and_read()
    asked = {each["kind"]: each["before"] for each in their.read}
    assert asked["county"] is None
    assert set(asked["national"]) == {"sectors"} and all(set(one) == {"id", "promises"} for one in asked["national"]["sectors"])


# ── The same months, another file ────────────────────────────────────────────

def test_a_corrected_file_at_another_address_is_new(server, their):
    their.has(YEAR, 16482, PDF, as_read("county_2025_26"))
    night.look_and_read()
    their.has(YEAR, 16500, b"%PDF- corrected %%EOF", as_read("county_2025_26"))
    night.look_and_read()
    [row] = server.rows().values()
    assert row["url"] == address(YEAR, 16500) and row["sha256"] == sha(b"%PDF- corrected %%EOF")


def test_a_corrected_file_at_the_same_address_is_new(server, their):
    url = their.has(YEAR, 16482, PDF, as_read("county_2025_26"))
    night.look_and_read()
    their.files[url], their.names[url] = b"%PDF- again %%EOF", "report-final-2.pdf"
    their.readings[their.files[url]] = as_read("county_2025_26")
    night.look_and_read()
    [row] = server.rows().values()
    assert row["sha256"] == sha(b"%PDF- again %%EOF") and len(their.downloads()) == 2


def test_a_corrected_file_of_a_report_a_release_carries_is_new_too(server, their):
    """Also of an older year. The first night only learns what their site calls the file we have."""
    their.has(YEAR, 16482, PDF, as_read("county_2025_26"))
    for _ in range(2):
        night.look_and_read()
    assert states(server) == [("2025/26", "", "ready")]
    held = records.load("county_2024_25")["url"]
    their.files[held], their.names[held] = b"%PDF- last year again %%EOF", "final-2.pdf"
    their.readings[their.files[held]] = as_read("county_2024_25")
    night.look_and_read()
    assert states(server) == [("2024/25", "", "ready"), ("2025/26", "", "ready")]


def test_a_corrected_part_is_left_alone_once_readers_see_a_later_part(server, their):
    nine = ("county", "2025/26", "first-9-months")
    their.has(nine, 16378, b"%PDF- nine %%EOF", as_read("county_2025_26"))
    night.look_and_read()
    their.has(YEAR, 16482, PDF, as_read("county_2025_26"))
    night.look_and_read()
    [full] = [key for key, row in server.rows().items() if row["part"] == ""]
    assert server.press("put-up", full).status_code == 200
    their.has(nine, 16600, b"%PDF- nine again %%EOF", as_read("county_2025_26"))
    before = len(their.downloads())
    night.look_and_read()
    assert len(their.downloads()) == before


def test_a_correction_of_a_report_that_is_up_waits_beside_it(server, their):
    their.has(YEAR, 16482, PDF, as_read("county_2025_26"))
    night.look_and_read()
    [mine] = server.rows()
    assert server.press("put-up", mine).status_code == 200
    shown = server.public("/counties?year=2025-26")
    their.has(YEAR, 16500, b"%PDF- corrected %%EOF", as_read("county_2025_26"))
    night.look_and_read()
    assert sorted(row["state"] for row in server.rows().values()) == ["ready", "up"]
    assert server.public("/counties?year=2025-26") == shown


def test_a_report_with_the_owners_note_on_it_is_never_thrown_away(server, their):
    their.has(YEAR, 16482, PDF, as_read("county_2025_26"))
    night.look_and_read()
    [mine] = server.rows()
    note = {"county": "mombasa", "what": "spent", "words": "Made up.", "page": 3}
    assert server.ask("PUT", f"/{mine}/notes", json=note).status_code == 200
    their.has(YEAR, 16500, b"%PDF- corrected %%EOF", as_read("county_2025_26"))
    night.look_and_read()
    assert len(server.rows()) == 2 and server.rows()[mine]["notes"]


# ── One we couldn't read ─────────────────────────────────────────────────────

def test_one_we_could_not_read_is_kept_with_the_reason(server, their):
    their.has(YEAR, 16482, PDF, NOT_READ)
    night.look_and_read()
    [row] = server.rows().values()
    assert row["state"] == "unreadable" and row["body"] is None and row["checks"][-1]["detail"]["problem"] == "gap_too_big"
    assert server.press("put-up", row["id"]).json()["code"] == "unreadable"


def test_it_is_read_again_only_when_our_reader_changed_and_not_downloaded_again(server, their, monkeypatch):
    url = their.has(YEAR, 16482, PDF, NOT_READ)
    night.look_and_read()
    night.look_and_read()
    assert len(their.read) == 1, "the same code can only say the same"
    monkeypatch.setattr(night, "reader", lambda: "another-reader")
    their.readings[PDF] = as_read("county_2025_26")
    night.look_and_read()
    [row] = server.rows().values()
    assert (row["state"], row["reader"]) == ("ready", "another-reader")
    assert their.downloads() == [url] and len(their.read) == 2


def test_the_readers_mark_changes_with_its_code(tmp_path, monkeypatch):
    for name in night._READS_IT:
        (tmp_path / name).write_text("one")
    monkeypatch.setattr(night, "__file__", str(tmp_path / "new_reports.py"))
    first = night.reader()
    for name in night._READS_IT:
        (tmp_path / name).write_text("two")
        assert night.reader() != first
        (tmp_path / name).write_text("one")


# ── Their site ───────────────────────────────────────────────────────────────

ASKS = "<title>One moment, please...</title>"


def refused(status):
    request = httpx.Request("GET", "https://cob.go.ke/")
    return httpx.HTTPStatusError("no", request=request, response=httpx.Response(status, request=request))


@pytest.mark.parametrize("instead,came", [(ASKS, "asked_human"), (refused(403), "turned_away")])
def test_when_they_want_a_human_or_turn_us_away_we_leave_at_once(server, their, instead, came):
    their.has(YEAR, 16482, PDF, as_read("county_2025_26"))
    their.instead["county"] = instead
    assert night.look_and_read() == {"came": {"county": came, "national": came}, "read": []}
    assert len(their.asked) == 1, "we asked again after they said no"
    assert server.rows() == {} and {row.came for row in looked(server).values()} == {came}
    their.instead.clear()
    night.look_and_read()
    assert states(server) == [("2025/26", "", "ready")], "the next night tries again"


@pytest.mark.parametrize("instead,came", [
    (httpx.ConnectTimeout("slow"), "no_answer"), (refused(503), "no_answer"), (refused(404), "not_read"),
    ("<title>Office of the Controller of Budget</title> nothing", "not_read")])
def test_a_silent_list_is_tried_at_its_other_address_and_the_other_kind_is_still_read(server, their, instead, came):
    their.instead["county"] = instead
    their.has(NATION, 16483, b"%PDF- nation %%EOF", as_read("national_2025_26"))
    done = night.look_and_read()
    assert done["came"] == {"county": came, "national": "looked"}
    assert [url for what, url in their.asked if what == "list" and "national" not in url] == list(night.LISTS["county"])
    assert [row["kind"] for row in server.rows().values()] == ["national"]


def test_a_newer_report_with_a_name_we_do_not_know_is_said_and_not_passed_over(server, their):
    their.links["county"].append("https://cob.go.ke/download/county-governments-budget-implementation-review-report-special/?wpdmdl=17000")
    assert night.look_and_read()["came"]["county"] == "not_read"


@pytest.mark.parametrize("error,came", [
    (httpx.ReadTimeout("slow"), "no_answer"), (refused(403), "turned_away"),
    (PdfDownloadError("downloaded content is not a PDF (starts with b'<html')"), "turned_away")])
def test_a_report_they_list_and_do_not_give_us_is_shown_as_out(server, their, error, came):
    their.files[their.has(YEAR, 16482, PDF, as_read("county_2025_26"))] = error
    night.look_and_read()
    [row] = server.rows().values()
    assert (row["state"], row["sha256"], looked(server)["county"].came) == ("out", None, came)
    answer = server.ask("GET").json()
    assert [(one["year"], one["came"]) for one in answer["out"]] == [("2025-26", came)] and answer["count"] == 1
    their.files[row["url"]] = PDF
    night.look_and_read()
    [after] = server.rows().values()
    assert (after["id"], after["state"], after["seen_at"]) == (row["id"], "ready", row["seen_at"])


def test_turned_away_at_one_report_we_ask_for_no_other(server, their):
    their.files[their.has(YEAR, 16482, PDF, as_read("county_2025_26"))] = refused(403)
    their.has(NATION, 16483, b"%PDF- nation %%EOF", as_read("national_2025_26"))
    assert night.look_and_read()["came"] == {"county": "turned_away"}
    assert not [url for _, url in their.asked if "national" in url]


def test_one_report_that_breaks_our_reader_does_not_hold_up_the_other(server, their):
    their.has(YEAR, 16482, PDF, RuntimeError("our reader broke"))
    their.has(NATION, 16483, b"%PDF- nation %%EOF", as_read("national_2025_26"))
    night.look_and_read()
    assert {row["kind"]: row["state"] for row in server.rows().values()} == {"county": "out", "national": "ready"}
    their.readings[PDF] = as_read("county_2025_26")
    night.look_and_read()
    assert {row["state"] for row in server.rows().values()} == {"ready"}
    assert their.downloads().count(address(YEAR, 16482)) == 1, "we have the file already"


def test_a_week_of_silence_can_be_seen(server, their):
    night.look_and_read()
    first = looked(server)["county"]
    their.instead["county"] = ASKS
    night.look_and_read()
    silent = looked(server)["county"]
    assert silent.looked_at == first.looked_at and silent.tried_at > first.tried_at
    night.look_and_read()
    assert looked(server)["county"].tried_at == silent.tried_at, "since when, and not the last time we tried"


def test_the_nights_step_never_fails_the_night(monkeypatch, capsys):
    def broken():
        raise RuntimeError("postgresql://someone:secret@host")
    monkeypatch.setattr(night, "look_and_read", broken)
    assert night.main() == 0
    said = capsys.readouterr()
    assert "secret" not in said.out + said.err and "RuntimeError" in said.out


# ── One the owner added ──────────────────────────────────────────────────────

def add_it(their, monkeypatch, body, reading, number=16482):
    """The owner's own copy, as GitHub gets it."""
    their.readings[body] = reading
    monkeypatch.setattr(handed_in, "get", lambda wanted: (report_at(address(YEAR, number)), body))
    return night.read_file(sha(body))


def test_an_added_report_waits_like_any_other_and_says_it_was_added(server, their, monkeypatch):
    row = add_it(their, monkeypatch, PDF, as_read("county_2025_26"))
    assert (row["state"], row["added_by_owner"], their.asked) == ("ready", True, [])
    assert server.look(row["id"])["added_by_owner"] is True


def test_when_theirs_is_the_same_file_we_only_say_so(server, their, monkeypatch):
    mine = add_it(their, monkeypatch, PDF, as_read("county_2025_26"))
    their.has(YEAR, 16482, PDF, as_read("county_2025_26"))
    night.look_and_read()
    night.look_and_read()
    [row] = server.rows().values()
    assert row["id"] == mine["id"] and row["theirs_seen_at"] and len(their.read) == 1 and len(their.downloads()) == 1
    assert server.look(mine["id"])["theirs_is_the_same"] is True


def test_when_theirs_differs_it_is_a_new_report_that_says_so(server, their, monkeypatch):
    mine = add_it(their, monkeypatch, PDF, as_read("county_2025_26"))
    other = as_read("county_2025_26")
    other.body["tables"]["budget"]["rows"]["mombasa"]["spent"] += 1_000_000
    url = their.has(YEAR, 16482, b"%PDF- theirs %%EOF", other)
    night.look_and_read()
    theirs = next(row for row in server.rows().values() if not row["added_by_owner"])
    assert theirs["differs_from"] == mine["id"] and server.rows()[mine["id"]]["state"] == "ready"
    assert server.look(theirs["id"])["differs"] == {"id": mine["id"], "figures": 1}
    night.look_and_read()
    assert len(their.downloads()) == 1 and len(server.rows()) == 2
    # And when they correct theirs once more, that is new too.
    their.files[url], their.names[url] = b"%PDF- once more %%EOF", "final-3.pdf"
    their.readings[their.files[url]] = other
    night.look_and_read()
    assert {row["sha256"] for row in server.rows().values()} == {sha(PDF), sha(b"%PDF- once more %%EOF")}


def test_one_the_owner_added_and_we_could_not_read_waits_for_their_press(server, their, monkeypatch):
    """Their site may never have had that file, so the night doesn't go looking for it."""
    add_it(their, monkeypatch, PDF, NOT_READ)
    monkeypatch.setattr(night, "reader", lambda: "another-reader")
    night.look_and_read()
    assert len(their.read) == 1 and their.downloads() == []
    their.readings[PDF] = as_read("county_2025_26")
    assert night.read_file(sha(PDF))["state"] == "ready"


def test_the_owners_copy_takes_the_place_of_one_their_site_kept_from_us(server, their, monkeypatch):
    their.files[their.has(YEAR, 16482, PDF, as_read("county_2025_26"))] = refused(403)
    night.look_and_read()
    row = add_it(their, monkeypatch, PDF, as_read("county_2025_26"))
    assert states(server) == [("2025/26", "", "ready")] and row["added_by_owner"]


def test_the_owner_can_have_one_of_theirs_read_again(server, their):
    their.has(YEAR, 16482, PDF, NOT_READ)
    night.look_and_read()
    their.readings[PDF] = as_read("county_2025_26")
    row = night.read_file(sha(PDF))
    assert (row["state"], row["added_by_owner"]) == ("ready", False) and len(their.downloads()) == 1


def test_a_reading_that_ends_after_the_report_went_up_changes_nothing(server, their):
    their.has(YEAR, 16482, PDF, as_read("county_2025_26"))
    night.look_and_read()
    [mine] = server.rows()
    server.press("put-up", mine)
    before = server.rows()
    night.read_file(sha(PDF))
    assert server.rows() == before
