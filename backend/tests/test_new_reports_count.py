"""One number for what waits: on the tab and Today (``/admin/waiting``), on the page of new reports, and in the morning email."""
from sqlalchemy.orm import Session
import pytest

from services import admin_alerts, admin_waiting
from tests.new_reports_site import OWNER
from tests.test_new_reports import report, server, whole  # noqa: F401  the made-up site
from zoneinfo import ZoneInfo

NIGHT = {"state": "loaded", "due_at": "2027-01-02T02:00:00Z", "sources_loaded": 15, "sources_total": 15, "sources": [],
         "checks": {"state": "passed"}, "pages_refreshed": True, "reason": None, "github": "ok"}


@pytest.fixture
def everywhere(server, monkeypatch):  # noqa: F811
    monkeypatch.setattr(admin_waiting.github_runs, "refresh_soon", lambda: False)
    monkeypatch.setattr(admin_alerts, "read_nights", lambda db, count, now=None: {"nights": [NIGHT]})

    def look():
        waiting = server.client.get("/api/v1/admin/waiting", headers={"Authorization": f"Bearer {OWNER}"}).json()["new_reports"]
        with Session(server.engine) as db:
            lines = admin_alerts.morning_note(db, website="up", zone=ZoneInfo("America/Chicago"))["lines"]
        return waiting, server.ask("GET").json()["count"], [line for line in lines if "new report" in line]
    return look


def test_the_three_places_say_the_same_number(server, everywhere):  # noqa: F811
    assert everywhere() == ({"count": 0}, 0, [])
    counties = server.add(report("county_2025_26"))
    assert everywhere() == ({"count": 1}, 1, ["1 new report is waiting for you. Readers don’t see it yet."])
    server.add(report("national_2026_27_first_3_months", sha256=None), state="out", body=None, read_at=None)
    assert everywhere() == ({"count": 2}, 2, ["2 new reports are waiting for you. Readers don’t see them yet."])
    server.press("put-up", counties)
    assert everywhere()[:2] == ({"count": 1}, 1)
    server.press("put-back", counties)
    assert everywhere()[:2] == ({"count": 1}, 1)


def test_a_count_that_cant_be_read_is_told_in_all_three(server, everywhere, monkeypatch):  # noqa: F811
    from services import new_reports

    def fail(*args, **more):
        raise RuntimeError("postgresql://owner:hunter2@db.example.com")
    monkeypatch.setattr(new_reports, "_all", fail)
    assert everywhere() == (None, None, ["We can’t tell if a new report is waiting for you."])
