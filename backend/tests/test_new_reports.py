"""The owner looks at a new report, puts it on the site and puts the old figures back, on a real PostgreSQL."""
import copy
import json

import pytest

from services import budget_records as records, new_reports
from tests.new_reports_site import ADMIN, OWNER, READER, SECOND_OWNER, site
from tests.reported_mistakes_database import own_database

NO_SUCH = "00000000-0000-4000-8000-000000000000"
ONE = f"/{NO_SUCH}"
ROUTES = [("GET", "", None), ("GET", ONE, None), ("GET", f"{ONE}/counties", None),
          ("PUT", f"{ONE}/notes", {"county": "mombasa", "what": "spent", "words": "x", "page": 1}),
          ("PUT", f"{ONE}/confirm", {"what": "unpaid_bills", "answer": "right"}),
          ("POST", f"{ONE}/put-up", {"seen": "0" * 64}), ("POST", f"{ONE}/put-back", {"seen": "0" * 64}),
          ("POST", f"{ONE}/refresh-pages", None), ("POST", f"{ONE}/try-again", None), ("POST", "/read", {"file": "0" * 64})]


@pytest.fixture(scope="module")
def whole():
    with own_database() as (engine, migrate):
        made = migrate("upgrade", "head")
        assert made.returncode == 0, made.stderr
        yield engine


@pytest.fixture
def server(whole, monkeypatch):
    """2024/25 is in the release. 2025/26 isn't."""
    return site(whole, monkeypatch, files=("county_2024_25", "national_2024_25"))


def report(key, **over):
    return {**copy.deepcopy(records.load(key)), **over}


# ── Who gets in ──────────────────────────────────────────────────────────────

@pytest.mark.parametrize("method,path,body", ROUTES)
def test_only_an_admin_gets_in(server, method, path, body):
    more = {"json": body} if body else {}
    for who, expected in ((None, 401), ("made-up", 401), (READER, 403)):
        answer = server.ask(method, path, who, **more)
        assert answer.status_code == expected, (who, answer.text)
        assert set(answer.json()) == {"detail"}
    admin = server.ask(method, path, OWNER, **more)
    assert admin.status_code == (200 if not path else 409 if path == "/read" else 404), admin.text
    assert admin.headers["cache-control"] == "private, no-store"


def test_the_list_above_has_every_route(server):
    from tests.test_admin_site import every_route

    mine = {(method, path) for method, path in every_route(server.app) if path.startswith(ADMIN)}
    assert len(mine) == len(ROUTES)


# ── Up and back ──────────────────────────────────────────────────────────────

def test_up_changes_every_answer_and_back_brings_the_old_ones(server):
    paths = ("/periods", "/counties?year=2024-25", "/counties?year=2025-26", "/counties/kisumu?year=2025-26")
    before = [server.public(path) for path in paths]
    mine = server.add(report("county_2025_26"))
    assert [server.public(path) for path in paths] == before, "a report that waits changes nothing"
    up = server.press("put-up", mine)
    assert up.status_code == 200 and up.json()["state"] == "up" and up.json()["pages"] == "refreshed"
    after = [server.public(path) for path in paths]
    assert json.loads(after[0][1])["default_county_year"] == "2025-26"
    assert after[1] == before[1] and [status for status, _ in after[2:]] == [200, 200]
    back = server.press("put-back", mine)
    assert back.status_code == 200 and back.json()["state"] == "ready" and back.json()["put_back_at"]
    assert [server.public(path) for path in paths] == before
    assert [(who, what, which) for who, what, which, _ in server.history()] == [
        (OWNER, "reports.put_up", mine), (OWNER, "reports.put_back", mine)]


# ── What the owner added ─────────────────────────────────────────────────────

def added_file(server, sha="ab" * 32, year="2026-2027"):
    from datetime import datetime, timezone
    from sqlalchemy import insert
    from services.handed_in_reports import files

    now = datetime(2027, 1, 2, 6, 12, tzinfo=timezone.utc)
    with server.engine.begin() as db:
        db.execute(files.delete())
        db.execute(insert(files).values(
            id="5b0c9c1e-58a3-4a53-9d05-0f8b6d1f7e01", sha256=sha, bytes=51_000_000, state="here", handed_in_by=OWNER,
            address=f"https://cob.go.ke/download/county-governments-budget-implementation-review-report-first-half-fy-{year}/?wpdmdl=1",
            asked_at=now, here_at=now, cleared=False))
    return sha


def test_an_added_report_is_listed_until_it_is_read(server):
    sha = added_file(server)
    found = server.ask("GET").json()
    assert found["count"] == 0
    assert [(a["file"], a["kind"], a["year"], a["part"], a["reading"]) for a in found["added"]] == [
        (sha, "county", "2026-27", "first-6-months", None)]
    server.add(report("county_2026_27_first_3_months", part="first-6-months", sha256=sha), added_by_owner=True)
    found = server.ask("GET").json()
    assert found["added"] == [] and found["count"] == 1


def test_a_file_a_fix_waits_for_is_never_offered_for_reading(server, monkeypatch):
    from services import handed_in_reports

    added_file(server)
    monkeypatch.setattr(handed_in_reports, "wanted", lambda sha: object())
    assert server.ask("GET").json()["added"] == []


def test_the_one_count_is_the_lists_and_leaves_out_what_was_put_back(server):
    from sqlalchemy.orm import Session

    def count():
        with Session(server.engine) as db:
            answer = new_reports.how_many_wait(db)
        assert answer == server.ask("GET").json()["count"]
        return answer
    assert count() == 0
    mine = server.add(report("county_2025_26"))
    server.add(report("national_2025_26"), state="unreadable", body=None,
               checks=[{"code": "can_be_read", "ok": False, "detail": {"problem": "not_a_report"}, "page": None}])
    server.add(report("national_2026_27_first_3_months", sha256=None), state="out", body=None, read_at=None)
    assert count() == 3
    server.press("put-up", mine)
    assert count() == 2
    server.press("put-back", mine)
    assert count() == 2
    assert mine in [one["id"] for one in server.ask("GET").json()["waiting"]]
