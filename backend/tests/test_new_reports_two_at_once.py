"""Two presses, two tabs, two admins, a press during a refresh, a database that stops and a server that starts again.

Each ends in one clear state: a report is up, or the old one is, and every page agrees.
"""
import threading
from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import event, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from services import budget_records as records, new_reports
from services.report_rows import reports
from tests.new_reports_site import OWNER, SECOND_OWNER, site
from tests.test_new_reports import report
from tests.test_new_reports_at_night import whole  # noqa: F401

YEAR = "/counties?year=2025-26"


@pytest.fixture
def server(whole, monkeypatch):  # noqa: F811
    return site(whole, monkeypatch, files=("county_2024_25", "national_2024_25"))


def states(server):
    return {key: row["state"] for key, row in server.rows().items() if not row["from_release"]}


def at_once(*presses):
    """All of them wait at the door, and go in together."""
    door = threading.Barrier(len(presses))

    def go(press):
        door.wait()
        return press()
    with ThreadPoolExecutor(len(presses)) as pool:
        return [done.result() for done in [pool.submit(go, press) for press in presses]]


def other(**changed):
    """Another file for the same months, with one figure changed."""
    record = report("county_2025_26", sha256="e" * 64, **changed)
    record["tables"]["budget"]["rows"]["mombasa"]["spent"] += 5_000_000
    return record


# ── Presses ──────────────────────────────────────────────────────────────────

def test_the_same_press_twice_is_one_press(server):
    mine = server.add(report("county_2025_26"))
    seen = server.look(mine)["seen"]
    first, second = (server.press("put-up", mine, seen) for _ in range(2))
    assert (first.status_code, second.status_code) == (200, 200) and second.json()["state"] == "up"
    assert len(server.history()) == 1 and len(server.website.asked) == 1
    seen = second.json()["seen"]
    back = [server.press("put-back", mine, seen) for _ in range(2)]
    assert [answer.status_code for answer in back] == [200, 200] and back[1].json()["state"] == "ready"
    assert [what for _, what, _, _ in server.history()] == ["reports.put_up", "reports.put_back"]


def test_two_admins_press_the_same_report_at_the_same_moment(server):
    mine = server.add(report("county_2025_26"))
    for _ in range(4):
        seen = server.look(mine)["seen"]
        before = len(server.history())
        answers = at_once(*(lambda who=who: server.press("put-up", mine, seen, who) for who in (OWNER, SECOND_OWNER) * 2))
        assert {answer.status_code for answer in answers} == {200} and len(server.history()) == before + 1
        assert states(server) == {mine: "up"}
        seen = server.look(mine)["seen"]
        answers = at_once(*(lambda who=who: server.press("put-back", mine, seen, who) for who in (OWNER, SECOND_OWNER) * 2))
        assert {answer.status_code for answer in answers} == {200} and len(server.history()) == before + 2
        assert states(server) == {mine: "ready"}


def test_two_admins_put_up_two_reports_for_the_same_months(server):
    """One of them wins. The other is told that what they looked at has changed, and looks again."""
    for turn in range(4):
        one, two = server.add(report("county_2025_26", sha256=f"{turn}" * 64)), server.add(other(title=f"Made up {turn}") | {"sha256": "abcd"[turn] * 64})
        seen = {which: server.look(which)["seen"] for which in (one, two)}
        answers = at_once(lambda: server.press("put-up", one, seen[one]), lambda: server.press("put-up", two, seen[two], SECOND_OWNER))
        assert sorted(answer.status_code for answer in answers) == [200, 409]
        lost = next(answer for answer in answers if answer.status_code == 409)
        assert lost.json() == new_reports.reason("changed")
        now = states(server)
        assert sorted((now[one], now[two])) == ["ready", "up"] and list(now.values()).count("up") == 1


def test_one_puts_up_while_the_other_writes_a_note(server):
    mine = server.add(report("county_2025_26"))
    note = {"county": "mombasa", "what": "spent", "words": "Made up.", "page": 3}
    for _ in range(4):
        seen = server.look(mine)["seen"]
        up, noted = at_once(lambda: server.press("put-up", mine, seen), lambda: server.ask("PUT", f"/{mine}/notes", SECOND_OWNER, json=note))
        if up.status_code == 200:
            assert noted.status_code == 409 and noted.json()["code"] == "not_waiting" and not server.rows()[mine]["notes"]
            assert server.press("put-back", mine).status_code == 200
        else:
            assert up.json()["code"] == "changed" and noted.status_code == 200 and states(server) == {mine: "ready"}
            assert server.ask("PUT", f"/{mine}/notes", json={**note, "words": ""}).status_code == 200


def test_a_report_is_put_up_only_while_it_waits_and_back_only_while_it_is_up(server):
    mine, second = server.add(report("county_2025_26")), server.add(other())
    back = server.press("put-back", mine)
    assert back.status_code == 409 and back.json() == new_reports.reason("not_up")
    assert server.press("put-up", mine).status_code == 200
    again = server.press("put-up", mine)  # with what the page shows now, and not the same press twice
    assert again.status_code == 409 and again.json() == new_reports.reason("changed")
    assert server.press("put-up", second).status_code == 200
    for what, code in (("put-up", "changed"), ("put-back", "not_up")):
        assert server.press(what, mine).json() == new_reports.reason(code), "its place was taken"
    assert states(server) == {mine: "replaced", second: "up"}


def test_the_copy_of_a_releases_file_is_nothing_to_press(server):
    mine = server.add(report("county_2024_25", sha256="d" * 64))
    assert server.press("put-up", mine).status_code == 200
    [copy] = [key for key, row in server.rows().items() if row["from_release"]]
    assert server.press("put-back", mine).status_code == 200 and server.rows()[copy]["state"] == "up"
    for method, path in (("GET", ""), ("POST", "/put-back")):
        assert server.ask(method, f"/{copy}{path}", json={"seen": "0" * 64}).status_code == 404
    assert copy not in {one["id"] for one in server.ask("GET").json()["on_site"]["county"]}


@pytest.mark.parametrize("what", ["a figure", "a check", "a note", "what readers see"])
def test_a_press_is_refused_when_anything_changed_since_the_look(server, what):
    mine = server.add(report("county_2025_26"))
    seen = server.look(mine)["seen"]
    if what == "a figure":
        server.change(mine, body=other())
    elif what == "a check":
        server.change(mine, checks=[{"ok": True, "code": "its_report", "page": 2, "detail": {}}])
    elif what == "a note":
        server.ask("PUT", f"/{mine}/notes", json={"county": "mombasa", "what": "spent", "words": "Made up.", "page": 3})
    else:
        assert server.press("put-up", server.add(report("county_2026_27_first_3_months"))).status_code == 200
    answer = server.press("put-up", mine, seen)
    assert answer.status_code == 409 and answer.json() == new_reports.reason("changed") and states(server)[mine] == "ready"
    assert server.press("put-up", mine).status_code == 200, "after another look it goes up"


def test_a_correction_takes_the_place_and_back_brings_the_first_one(server):
    first = server.add(report("county_2025_26"))
    assert server.press("put-up", first).status_code == 200
    shown = server.public(YEAR)
    second = server.add(other())
    assert server.press("put-up", second).status_code == 200
    assert states(server) == {first: "replaced", second: "up"} and server.public(YEAR) != shown
    assert server.press("put-back", second).status_code == 200
    assert states(server) == {first: "up", second: "ready"} and server.public(YEAR) == shown


def test_a_report_in_the_place_of_a_files_brings_the_file_back(server):
    """The release carries 2024/25. A corrected one goes up, the next release forgets the file, and back still works."""
    old = server.public("/counties?year=2024-25")
    record = report("county_2024_25", sha256="d" * 64)
    record["tables"]["budget"]["rows"]["mombasa"]["spent"] += 5_000_000
    mine = server.add(record)
    assert server.press("put-up", mine).status_code == 200
    assert server.public("/counties?year=2024-25") != old
    server.release.remove("county_2024_25")
    server.release.append("county_2025_26")  # a level always has one full year
    server.started()
    assert server.press("put-back", mine).status_code == 200
    assert server.public("/counties?year=2024-25") == old


# ── The pages ────────────────────────────────────────────────────────────────

def test_when_the_website_does_not_answer_the_report_is_up_and_the_owner_can_ask_again(server):
    mine = server.add(report("county_2025_26"))
    server.website.answers = False
    up = server.press("put-up", mine).json()
    assert (up["state"], up["pages"]) == ("up", "late") and server.public(YEAR)[0] == 200
    assert server.ask("POST", f"/{mine}/refresh-pages").json()["pages"] == "late"
    server.website.answers = True
    assert server.ask("POST", f"/{mine}/refresh-pages").json()["pages"] == "refreshed"
    assert len(server.history()) == 1, "asking again is no second press"


def test_our_own_pages_change_even_when_the_other_kept_answers_cannot_be_cleared(server, monkeypatch):
    from cache import invalidation

    def no():
        raise invalidation.InvalidationError("made_up", "a layer")
    monkeypatch.setattr(invalidation, "invalidate_all", no)
    assert server.public(YEAR)[0] == 404  # so the old answer is in memory
    up = server.press("put-up", server.add(report("county_2025_26"))).json()
    assert (up["state"], up["pages"], server.website.asked) == ("up", "late", []) and server.public(YEAR)[0] == 200


def test_back_pressed_while_the_pages_are_being_made_is_what_stays(server):
    """The refresh of the first press ends later. It must not say that the pages of the second one are done."""
    mine = server.add(report("county_2025_26"))
    old = server.public("/periods")

    def press_back():
        server.website.during, server.website.answers = None, False
        assert server.press("put-back", mine).json()["pages"] == "late"
        server.website.answers = True
    server.website.during = press_back
    after = server.press("put-up", mine).json()
    assert (after["state"], after["pages"]) == ("ready", "late")
    assert server.public("/periods") == old
    assert server.ask("POST", f"/{mine}/refresh-pages").json()["pages"] == "refreshed"


def test_nobody_gets_a_mix_while_a_report_goes_up(server):
    """Readers ask all the time. Each answer is the old one or the new one, and never the old after the new."""
    mine = server.add(report("county_2025_26"))
    old, answers, stop = server.public("/periods")[1], [], threading.Event()

    def readers():
        while not stop.is_set():
            answers.append(server.public("/periods")[1])
    reader = threading.Thread(target=readers)
    reader.start()
    try:
        assert server.press("put-up", mine).status_code == 200
        new = server.public("/periods")[1]
    finally:
        stop.set()
        reader.join()
    assert new != old and set(answers) <= {old, new}
    if new in answers:
        assert set(answers[answers.index(new):]) == {new}


# ── The database stops, the server starts again ──────────────────────────────

class Stops:
    """The database goes away just before the statement that starts like this."""

    def __init__(self, engine, words):
        self.engine, self.words, self.hit = engine, words, False

    def __enter__(self):
        event.listen(self.engine, "before_cursor_execute", self._stop)
        return self

    def __exit__(self, *_):
        event.remove(self.engine, "before_cursor_execute", self._stop)

    def _stop(self, conn, cursor, statement, parameters, context, executemany):
        if statement.strip().upper().startswith(self.words):
            self.hit = True
            cursor.connection.close()
            raise OperationalError("server closed the connection, password=secret", None, Exception("gone"))


@pytest.mark.parametrize("words", ["UPDATE", "INSERT INTO ADMIN_AUDIT_LOG", "SELECT PG_ADVISORY"])
@pytest.mark.parametrize("what", ["put-up", "put-back"])
def test_when_the_database_stops_halfway_nothing_happened(server, whole, what, words):  # noqa: F811
    first, mine = server.add(report("county_2025_26")), server.add(other())
    assert server.press("put-up", first).status_code == 200
    if what == "put-back":
        assert server.press("put-up", mine).status_code == 200
    seen, before, shown, told = server.look(mine)["seen"], server.rows(), server.public(YEAR), len(server.history())
    with Stops(whole, words) as stops:
        answer = server.press(what, mine, seen)
    assert stops.hit, "the test stopped nothing"
    assert answer.status_code == 503 and "secret" not in answer.text
    assert server.rows() == before and len(server.history()) == told and server.public(YEAR) == shown
    assert server.press(what, mine, seen).status_code == 200, "and the same press works once it is back"


def test_readers_keep_the_last_good_copy_while_the_database_is_away(server, monkeypatch, caplog):
    mine = server.add(report("county_2025_26"))
    assert server.press("put-up", mine).status_code == 200
    shown, good = server.public(YEAR), records._shown.session

    def gone():
        raise OperationalError("select", None, Exception("password=secret"))
    monkeypatch.setattr(records._shown, "session", gone)
    records.changed()
    assert server.public(YEAR) == shown and "the last good copy" in caplog.text and "secret" not in caplog.text
    monkeypatch.setattr(records._shown, "session", good)
    records.changed()
    assert server.public(YEAR) == shown


def test_a_server_that_starts_without_its_database_shows_the_files_and_then_the_report(server, monkeypatch, caplog):
    files = server.public("/periods")
    mine = server.add(report("county_2025_26"))
    assert server.press("put-up", mine).status_code == 200
    up = server.public("/periods")
    server.started()
    good = records._shown.session

    def gone():
        raise OperationalError("select", None, Exception("gone"))
    monkeypatch.setattr(records._shown, "session", gone)
    assert server.public("/periods") == files and "the files of this release" in caplog.text
    monkeypatch.setattr(records._shown, "session", good)
    now = records.time.monotonic
    assert records._Shown.TRY_AGAIN <= 60
    monkeypatch.setattr(records.time, "monotonic", lambda: now() + records._Shown.TRY_AGAIN + 1)
    assert server.public("/periods") == up, "within a minute of the database being back"


def test_a_server_started_again_shows_what_is_up_and_back_still_works(server):
    old = server.public("/periods")
    mine = server.add(report("county_2025_26"))
    assert server.press("put-up", mine).status_code == 200
    up = server.public("/periods")
    server.started()
    assert server.public("/periods") == up != old
    assert server.press("put-back", mine).status_code == 200
    server.started()
    assert server.public("/periods") == old


def test_another_server_process_follows_within_five_minutes(server, whole, monkeypatch):  # noqa: F811
    """A press clears every process it can reach. One it can't looks at the table by itself."""
    assert records._Shown.LOOK_AGAIN <= 300
    elsewhere = records._Shown(lambda: Session(whole))
    assert [r["year"] for r in elsewhere.now()["county"]] == ["2024/25"]
    assert server.press("put-up", server.add(report("county_2025_26"))).status_code == 200
    now = records.time.monotonic
    monkeypatch.setattr(records.time, "monotonic", lambda: now() + records._Shown.LOOK_AGAIN + 1)
    assert [r["year"] for r in elsewhere.now()["county"]] == ["2025/26", "2024/25"]


def test_a_database_without_the_table_shows_the_files_and_the_page_says_so(server, whole):  # noqa: F811
    files = server.public("/periods")
    with whole.begin() as db:
        db.execute(text(f"ALTER TABLE {reports.schema or 'auditgava_private'}.{reports.name} RENAME TO away"))
    try:
        server.started()
        assert server.public("/periods") == files
        page = server.ask("GET")
        assert page.status_code == 200 and page.json()["why_not"]["code"] == "no_table" and page.json()["count"] is None
    finally:
        with whole.begin() as db:
            db.execute(text(f"ALTER TABLE auditgava_private.away RENAME TO {reports.name}"))
