"""Run any source: asked for on GitHub, followed, and never called started before GitHub says so.

GitHub is made up here, one answer for each address. Nothing leaves the computer.
"""
import json
from datetime import date, datetime, timedelta, timezone
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from database import get_db
from models import Base, IngestionJob, IngestionStatus
from routers import admin_runs as routes, admin_site
from seeding.run_records import add_switch, change_run, metadata, read_run, read_switches, runs
from seeding.source_plan import ADMIN_SOURCES, LEGACY_DOMAINS
from services import admin_runs, nights
from services.github_runs import API, REFRESH_JOB, Run, Snapshot, Unreadable, github_runs
from tests.test_admin_site import bearer, login, unguarded  # noqa: F401 - the same two logins
from utils.audit_policy import safe_audit_payload

SHA, KEY = "a" * 40, "a-made-up-key"
RUNS = "/api/v1/admin/runs"
NOW = datetime(2027, 1, 1, 14, 0, tzinfo=timezone.utc)   # twelve hours before the next night
LISTED, TAG = "/actions/workflows/seed.yml/runs", f"/git/ref/tags/ingestion-release-{SHA}"
START = "/actions/workflows/seed.yml/dispatches"


class FakeGitHub:
    """What GitHub holds, and everything it was asked."""

    def __init__(self):
        self.asked, self.listed, self.runs, self.jobs, self.notes = [], [], {}, {}, {}
        self.tag = {"ref": f"refs/tags/ingestion-release-{SHA}", "object": {"type": "commit", "sha": SHA}}
        self.start, self.silent, self.cancelled = (200, {"workflow_run_id": 77}), False, []

    def begins(self, status="in_progress", conclusion=None, **more):
        """The run it was asked for, as its page shows it now."""
        sent = self.sent[-1]
        row = {"id": 77, "status": status, "conclusion": conclusion, "head_sha": SHA, "event": "workflow_dispatch",
               "run_started_at": "2027-01-01T14:00:30Z",
               "display_title": admin_runs.RUN_NAME + sent["inputs"]["admin_run"], **more}
        self.runs[77], self.listed = row, [row]
        return row

    @property
    def sent(self):
        return [json.loads(request.content) for request in self.asked if request.url.path.endswith("/dispatches")]

    def __call__(self, request):
        assert request.headers["authorization"] == f"Bearer {KEY}"
        assert str(request.url).startswith(API), request.url
        self.asked.append(request)
        path = request.url.path.removeprefix(httpx.URL(API).path)
        if self.silent:
            raise httpx.ConnectTimeout("no")
        if request.method == "POST":
            if path == START:
                status, body = self.start
                return httpx.Response(status, json=body)
            self.cancelled.append(path)
            return httpx.Response(202, json={})
        part = path.split("/")
        found = ({"workflow_runs": self.listed} if path == LISTED else self.tag if path == TAG
                 else {"jobs": self.jobs.get(int(part[3]), [])} if path.endswith("/jobs")
                 else self.notes.get(int(part[2])) if path.startswith("/check-runs/")
                 else self.runs.get(int(part[3])) if path.startswith("/actions/runs/") else None)
        return httpx.Response(404, json={"message": "Not Found"}) if found is None else httpx.Response(200, json=found)


@pytest.fixture
def github(monkeypatch):
    fake, real = FakeGitHub(), httpx.Client
    transport = httpx.MockTransport(fake)

    def request(method, url, **more):
        more.pop("follow_redirects"), more.pop("timeout")
        with real(transport=transport) as client:
            return client.request(method, url, **more)
    monkeypatch.setattr(admin_runs.httpx, "request", request)
    monkeypatch.setenv(admin_runs.KEY, KEY)
    monkeypatch.setenv("RENDER_GIT_COMMIT", SHA)
    return fake


@pytest.fixture
def factory(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'runs.db'}", connect_args={"check_same_thread": False}).execution_options(
        schema_translate_map={"auditgava_private": None})
    Base.metadata.create_all(engine)
    metadata.create_all(engine)
    yield sessionmaker(bind=engine)
    engine.dispose()


@pytest.fixture
def db(factory):
    with factory() as session:
        yield session


@pytest.fixture
def clock(monkeypatch):
    """The time here, moved by hand."""
    class Clock:
        now = NOW

        def on(self, **more):
            self.now += timedelta(**more)
    hands = Clock()
    monkeypatch.setattr(admin_runs, "utc_now", lambda: hands.now)
    monkeypatch.setattr(github_runs, "refresh_soon", lambda: False)
    monkeypatch.setattr(github_runs, "_snapshot", Snapshot(None, False))
    return hands


@pytest.fixture
def history(monkeypatch):
    kept = []
    monkeypatch.setattr(routes, "record_admin_action", lambda db, *, actor, action, target_type, target_id, payload=None:
                        kept.append((actor.id, action, target_type, target_id, safe_audit_payload(action, payload or {}))))
    return kept


@pytest.fixture
def site(db, github, clock, history, login):  # noqa: F811
    app = FastAPI()
    app.include_router(admin_site.router)
    app.dependency_overrides[get_db] = lambda: db
    client = TestClient(app, raise_server_exceptions=False, headers=bearer("admin"))
    client.ask = lambda source="debt_timeline", **body: client.post(f"{RUNS}/{source}", json={"kind": "try", **body})
    client.look = lambda run_id: client.get(f"{RUNS}/run/{run_id}").json()
    return client


def the_load_says(db, run_id, state="finished", would_change=3, **more):
    """What GitHub's load writes in our row when it has read the source."""
    result = {"report": "2026", "read": 5, "same": 5 - would_change, "would_change": would_change, "refused": 0,
              "counts": {"changed": would_change, "added": 0, "gone": 0}, "changes": [], "changes_total": would_change,
              "cant_tell": None, "files": []}
    change_run(db, run_id, **{"state": state, "started_at": admin_runs.utc_now(), "finished_at": admin_runs.utc_now(),
                              "github_run_id": 77, "result": result if state == "finished" else None,
                              "changes_sha256": "c" * 64, **more})


def tried(site, db, github, source="debt_timeline", **more):
    """A whole try that is over, and its id."""
    run_id = site.ask(source).json()["id"]
    github.begins()
    the_load_says(db, run_id, **more)
    github.begins("completed", "success")
    assert site.look(run_id)["over"] is True
    return run_id


# ── Who may ─────────────────────────────────────────────────────────────────

def test_every_route_is_for_admins_only(site):
    assert unguarded(site.app) == []
    for method, path, body in (("GET", f"{RUNS}/debt_timeline", None), ("GET", f"{RUNS}/run/{uuid4()}", None),
                               ("POST", f"{RUNS}/debt_timeline", {"kind": "try"}), ("POST", f"{RUNS}/all", {"kind": "load"}),
                               ("PUT", f"{RUNS}/debt_timeline/nightly", {"on": False})):
        anybody = TestClient(site.app, raise_server_exceptions=False)
        for headers, expected in ((None, 401), (bearer("x"), 401), (bearer("reader"), 403)):
            assert anybody.request(method, path, json=body, headers=headers).status_code == expected
    assert site.app and not read_switches(next(iter([site.app.dependency_overrides[get_db]()])))


@pytest.mark.parametrize("body", [{"kind": "load all"}, {}, {"kind": "try", "sha": SHA}, {"kind": "load", "of": "1"},
                                  {"kind": "try", "file": "../etc"}])
def test_nothing_but_these_words_gets_through(site, github, body):
    assert site.post(f"{RUNS}/debt_timeline", json=body).status_code == 422
    assert site.post(f"{RUNS}/county_borrowing", json={"kind": "try"}).status_code == 404
    assert not github.asked


# ── Starting ────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("source", ADMIN_SOURCES)
def test_every_source_can_be_tried_then_loaded(site, db, github, history, source):
    answer = site.ask(source)
    assert answer.status_code == 202 and answer.headers["cache-control"] == "private, no-store"
    run = answer.json()
    assert (run["state"], run["started_at"], run["over"]) == ("asked", None, False), "asked is not started"
    assert run["record_url"] == "https://github.com/Rodgers31/audit_app/actions/runs/77"
    assert github.sent == [{"ref": f"ingestion-release-{SHA}", "return_run_details": True, "inputs": {
        "domain": source, "dry_run": "true", "run_validation": "false", "admin_run": run["id"]}}]
    assert UUID(run["id"]).version == 4

    github.begins("queued")
    assert site.look(run["id"])["state"] == "asked"
    github.begins()
    assert site.look(run["id"])["state"] == "started"
    the_load_says(db, run["id"])
    github.begins("completed", "success")
    done = site.look(run["id"])
    assert (done["state"], done["over"], done["result"]["would_change"]) == ("finished", True, 3)
    assert done["load_until"] == "2027-01-01T15:00:00Z"

    load = site.ask(source, kind="load", of=run["id"]).json()
    assert github.sent[-1]["inputs"] == {"domain": source, "dry_run": "false", "run_validation": "true", "admin_run": load["id"]} \
        if source != "audits" else load["code"] == "cant_tell_changes"
    assert [entry[1:4] for entry in history] == [("sources.try_asked", "source", source)] + (
        [("sources.load_asked", "source", source)] if source != "audits" else [])
    assert history[0][4] == {"run": run["id"]}


def refused(answer, code, status=409):
    assert (answer.status_code, answer.json()["code"]) == (status, code), answer.json()
    assert answer.json()["text"] == admin_runs.REASONS[code]


def test_without_the_key_there_is_no_button(site, github, monkeypatch):
    monkeypatch.delenv(admin_runs.KEY)
    place = site.get(f"{RUNS}/debt_timeline").json()
    assert place["can_run"] is False and place["why_not"] is None
    refused(site.ask(), "no_key", 503)
    assert not github.asked


def test_a_load_needs_a_fresh_try_of_the_same_source(site, db, github, clock):
    refused(site.ask(kind="load"), "try_first")
    refused(site.ask(kind="load", of=str(uuid4())), "try_first")
    run_id = tried(site, db, github)
    refused(site.ask("fiscal_summary", kind="load", of=run_id), "try_first")
    clock.on(minutes=61)
    refused(site.ask(kind="load", of=run_id), "try_too_old")
    nothing = tried(site, db, github, would_change=0)
    assert site.look(nothing)["load_until"] is None
    refused(site.ask(kind="load", of=nothing), "nothing_to_load")
    failed = tried(site, db, github, state="failed")
    refused(site.ask(kind="load", of=failed), "try_first")
    assert all(sent["inputs"]["dry_run"] == "true" for sent in github.sent)


def test_a_load_is_refused_when_the_site_changed_version_since_the_try(site, db, github, monkeypatch):
    run_id = tried(site, db, github)
    new = "b" * 40
    monkeypatch.setenv("RENDER_GIT_COMMIT", new)
    monkeypatch.setattr(admin_runs, "_live_release", lambda: new)
    refused(site.ask(kind="load", of=run_id), "try_first")


@pytest.mark.parametrize("change", [
    pytest.param(lambda g, m: setattr(g, "tag", None), id="no approved tag"),
    pytest.param(lambda g, m: g.tag["object"].update(sha="b" * 40), id="the tag is another commit"),
    pytest.param(lambda g, m: g.tag["object"].update(type="tag"), id="the tag points at a tag"),
    pytest.param(lambda g, m: m.delenv("RENDER_GIT_COMMIT"), id="we can't tell which version is live"),
])
def test_only_the_approved_live_release_is_ever_started(site, github, monkeypatch, change):
    change(github, monkeypatch)
    refused(site.ask(), "not_approved")
    assert not github.sent


@pytest.mark.parametrize(("status", "code"), [(401, "key_refused"), (403, "key_refused"), (404, "not_approved"),
                                              (422, "not_approved"), (409, "github_no_start")])
def test_when_github_says_no_nothing_is_left_open(site, github, status, code):
    github.start = (status, {"message": "secret words of GitHub's"})
    run = site.ask().json()
    assert (run["state"], run["reason"]["code"], run["over"]) == ("not_started", code, True)
    assert "secret" not in json.dumps(run)
    github.start = (200, {"workflow_run_id": 77})
    assert site.ask().status_code == 202


def test_github_that_doesnt_answer_stops_it_before_it_is_asked(site, github):
    github.silent = True
    refused(site.ask(), "github_unreadable")
    assert site.get(f"{RUNS}/debt_timeline").json()["open"] is None


def test_a_file_handed_in_waits_for_its_own_page(site, github):
    refused(site.ask(file="d" * 64), "file_not_ready")
    assert not github.asked


# ── One at a time, and never in the night's way ─────────────────────────────

def test_two_clicks_start_one_run(site, db, github, monkeypatch):
    first = site.ask().json()
    refused(site.ask(), "busy")
    refused(site.ask("audits"), "busy")
    # Both looked before either wrote: the database lets only one through.
    monkeypatch.setattr(admin_runs, "open_run", lambda db: None)
    refused(site.ask(), "busy")
    assert len(github.sent) == 1 and read_run(db, first["id"])["over_at"] is None


def test_somebody_elses_load_on_github_comes_first(site, github):
    github.listed = [{"id": 5, "status": "queued", "display_title": "Seed"}]
    refused(site.ask(), "busy")
    github.listed = [{"id": 5, "status": "completed", "display_title": "Seed"}]
    assert site.ask().status_code == 202


@pytest.mark.parametrize(("time", "code"), [
    ("2027-01-02T01:14:59", None), ("2027-01-02T01:15:00", "night_soon"), ("2027-01-02T01:59:59", "night_soon"),
    ("2027-01-02T02:00:00", "night_running"), ("2027-01-02T02:29:00", "night_running"), ("2027-01-02T05:01:00", None)])
def test_it_never_starts_just_before_the_night_or_during_it(site, github, clock, time, code):
    clock.now = datetime.fromisoformat(time).replace(tzinfo=timezone.utc)
    place = site.get(f"{RUNS}/debt_timeline").json()
    assert (place["why_not"] and place["why_not"]["code"]) == code
    if code:
        refused(site.ask(), code)
        assert not github.sent
    else:
        assert site.ask().status_code == 202


def test_a_night_that_is_still_reading_isnt_disturbed(site, db, clock):
    clock.now = datetime(2027, 1, 2, 3, 30, tzinfo=timezone.utc)
    plan = {"execution_plan": {"planned_domains": list(LEGACY_DOMAINS)}}
    db.add(IngestionJob(domain="audits", status=IngestionStatus.RUNNING, started_at=datetime(2027, 1, 2, 3, 20), dry_run=False,
                        errors=[], meta=plan))
    db.commit()
    refused(site.ask(), "night_running")


def test_the_night_starting_halfway_leaves_our_run_to_its_end(site, db, github, clock):
    clock.now = datetime(2027, 1, 2, 1, 14, tzinfo=timezone.utc)
    run_id = site.ask().json()["id"]
    github.begins()
    clock.on(minutes=50)  # the night was due four minutes ago, and waits behind us on GitHub
    assert site.look(run_id)["state"] == "started"
    the_load_says(db, run_id)
    github.begins("completed", "success")
    assert site.look(run_id)["state"] == "finished"
    refused(site.ask(kind="load", of=run_id), "night_running")


# ── The whole load ──────────────────────────────────────────────────────────

def whole(site):
    return site.post(f"{RUNS}/all", json={"kind": "load"})


def read_by_it(db, source, minute, status=IngestionStatus.COMPLETED, minutes=2, plan=LEGACY_DOMAINS, **more):
    began = datetime(2027, 1, 1, 14, minute)
    db.add(IngestionJob(domain=source, status=status, started_at=began, dry_run=False, errors=[],
                        finished_at=None if status == IngestionStatus.RUNNING else began + timedelta(minutes=minutes),
                        meta={"execution_plan": {"planned_domains": list(plan)}} if plan else {}, **more))
    db.commit()


def test_the_whole_load_needs_no_try_and_is_followed_source_by_source(site, db, github, history, clock):
    answer = whole(site)
    assert answer.status_code == 202, answer.json()
    run = answer.json()
    assert github.sent == [{"ref": f"ingestion-release-{SHA}", "return_run_details": True, "inputs": {
        "domain": "all", "dry_run": "false", "run_validation": "true", "admin_run": run["id"]}}]
    assert [entry[1:] for entry in history] == [("sources.all_asked", "source", "all", {"run": run["id"]})]
    assert (run["state"], run["sources_total"], run["sources_loaded"]) == ("asked", 15, 0)

    github.begins()
    clock.on(minutes=1)
    site.look(run["id"])
    read_by_it(db, "national_budget", 2, plan=None)  # the server restarted: not ours
    read_by_it(db, "audits", 3)
    read_by_it(db, "pending_bills", 6, IngestionStatus.FAILED)
    read_by_it(db, "cra", 7)
    read_by_it(db, "population", 9, IngestionStatus.RUNNING, plan=None)
    clock.on(minutes=10)
    now = site.look(run["id"])
    states = {row["source"]: row["state"] for row in now["sources"]}
    assert (now["state"], now["sources_loaded"], len(now["sources"])) == ("started", 1, 15)
    assert (states["audits"], states["pending_bills"], states["population"], states["national_budget"]) == (
        "loaded", "failed", None, None)
    assert next(row for row in now["sources"] if row["source"] == "population")["started_at"] == "2027-01-01T14:09:00Z"

    clock.on(minutes=30)
    change_run(db, run["id"], state="finished", finished_at=clock.now)
    github.jobs[77] = [{"id": 1, "name": REFRESH_JOB, "status": "completed", "conclusion": "success"}]
    github.begins("completed", "success")
    done = site.look(run["id"])
    assert (done["state"], done["over"], done["pages_refreshed"], done["result"]) == ("finished", True, True, None)
    assert {row["state"] for row in done["sources"]} == {"loaded", "failed", "not_started"}
    assert site.get(f"{RUNS}/all").json()["last"]["sources_loaded"] == 1


def test_the_whole_load_leaves_out_what_is_switched_off(site, db, github, clock):
    add_switch(db, "audits", False, by="owner", at=NOW - timedelta(days=1))
    assert site.get(f"{RUNS}/all").json()["sources"] == {"on": 14, "of": 15}
    run = whole(site).json()
    assert run["sources_total"] == 14
    assert next(row for row in run["sources"] if row["source"] == "audits")["state"] == "switched_off"


def test_the_whole_load_is_never_tried_and_takes_no_file(site, github):
    refused(site.post(f"{RUNS}/all", json={"kind": "try"}), "no_try")
    refused(site.post(f"{RUNS}/all", json={"kind": "load", "file": "c" * 64}), "no_try")
    refused(site.post(f"{RUNS}/all", json={"kind": "load", "of": str(uuid4())}), "no_try")
    assert site.put(f"{RUNS}/all/nightly", json={"on": False}).status_code == 404
    assert not github.sent


@pytest.mark.parametrize(("time", "code"), [
    ("2027-01-02T00:29:59", None), ("2027-01-02T00:30:00", "night_soon"), ("2027-01-02T02:05:00", "night_running")])
def test_the_whole_load_keeps_ninety_minutes_clear(site, github, clock, time, code):
    clock.now = datetime.fromisoformat(time).replace(tzinfo=timezone.utc)
    place = site.get(f"{RUNS}/all").json()
    assert (place["why_not"] and place["why_not"]["code"]) == code
    if code:
        refused(whole(site), code)
    else:
        assert whole(site).status_code == 202
        assert site.get(f"{RUNS}/debt_timeline").json()["why_not"]["code"] == "busy"


def test_two_clicks_on_the_whole_load_start_one(site, github):
    assert whole(site).status_code == 202
    refused(whole(site), "busy")
    refused(site.ask(), "busy")
    assert len(github.sent) == 1


def test_the_whole_load_never_paints_a_missed_night(site, db, github, clock):
    """Every source read by it looks just like the night's own record, and its night stays what it was."""
    run = whole(site).json()
    github.begins()
    for minute, source in enumerate(LEGACY_DOMAINS):
        read_by_it(db, source, minute + 2, minutes=1)
    clock.on(minutes=40)
    night = nights.read_night(db, date(2027, 1, 1), now=clock.now)
    assert (night["state"], night["sources_loaded"]) == ("not_started", 0)
    # GitHub killed it, and nobody looked before the next night, which is its own.
    change_run(db, run["id"], state="started", finished_at=None, over_at=None)
    for minute, source in enumerate(LEGACY_DOMAINS):
        began = datetime(2027, 1, 2, 2, 5) + timedelta(minutes=minute)
        db.add(IngestionJob(domain=source, status=IngestionStatus.COMPLETED, started_at=began, dry_run=False, errors=[],
                            finished_at=began + timedelta(minutes=1),
                            meta={"execution_plan": {"planned_domains": list(LEGACY_DOMAINS)}}))
    db.commit()
    later = nights.read_night(db, date(2027, 1, 2), now=datetime(2027, 1, 2, 6, tzinfo=timezone.utc))
    assert (later["state"], later["sources_loaded"]) == ("loaded", 15)
    # The list looks back past that load, and still gives the night its own sources.
    listed = nights.read_nights(db, 3, now=datetime(2027, 1, 2, 6, tzinfo=timezone.utc))["nights"]
    assert [one["sources_loaded"] for one in listed if one["night"] == "2027-01-02"] == [15]


def test_how_long_the_whole_load_takes_is_what_the_nights_took(site, monkeypatch):
    def took(day, minutes, checks="passed"):
        began = datetime(2026, 12, day, 2, 3, tzinfo=timezone.utc)
        return Run(day, "", began, True, checks=checks, ended_at=began + timedelta(minutes=minutes))
    assert site.get(f"{RUNS}/all").json()["usual_minutes"] is None
    monkeypatch.setattr(github_runs, "_snapshot", Snapshot(NOW, True, (took(30, 52), took(29, 61), took(28, 3, None))))
    assert site.get(f"{RUNS}/all").json()["usual_minutes"] == {"from": 52, "to": 61}


def test_only_the_audit_findings_cant_be_loaded_on_their_own(site):
    assert [source for source in ("all", *ADMIN_SOURCES) if not site.get(f"{RUNS}/{source}").json()["can_load"]] == ["audits"]


# ── Putting the old figures back ────────────────────────────────────────────

@pytest.fixture
def holds(monkeypatch):
    """What the database holds of the source, as a fingerprint."""
    class Holds:
        now = "as the load left it"
    monkeypatch.setattr(admin_runs, "held_now", lambda db, source: Holds.now)
    yield Holds
    Holds.now = "as the load left it"


def loaded(site, db, github, source="debt_timeline", **more):
    """Tried and loaded from here, and over."""
    run_id = site.ask(source, kind="load", of=tried(site, db, github, source)).json()["id"]
    github.begins()
    the_load_says(db, run_id, **{"kept": {"figures": "as the load left it", "changes": "d" * 64}, **more})
    github.jobs[77] = [{"id": 1, "name": REFRESH_JOB, "status": "completed", "conclusion": "success"}]
    github.begins("completed", "success")
    assert site.look(run_id)["over"] is True
    return run_id


@pytest.mark.parametrize("source", [source for source in ADMIN_SOURCES if source != "audits"])
def test_every_load_from_here_can_be_put_back(site, db, github, history, holds, source):
    assert site.get(f"{RUNS}/{source}").json()["back"] is None
    load = loaded(site, db, github, source)
    assert site.get(f"{RUNS}/{source}").json()["back"] == {
        "run": load, "loaded_at": "2027-01-01T14:00:00Z", "figures": 3, "why_not": None}
    answer = site.ask(source, kind="put_back", of=load)
    assert answer.status_code == 202, answer.json()
    run = answer.json()
    assert (run["kind"], run["of"], run["state"]) == ("put_back", load, "asked")
    # To GitHub it is a load of this source like any other, with all its checks. What it does is in our own row.
    assert github.sent[-1]["inputs"] == {"domain": source, "dry_run": "false", "run_validation": "true", "admin_run": run["id"]}
    assert history[-1][1:] == ("sources.put_back_asked", "source", source, {"run": run["id"]})
    github.begins()
    the_load_says(db, run["id"])
    github.begins("completed", "success")
    done = site.look(run["id"])
    assert (done["over"], done["pages_refreshed"], done["load_until"]) == (True, True, None)
    assert site.get(f"{RUNS}/{source}").json()["back"] is None, "once is enough"
    refused(site.ask(source, kind="put_back", of=load), "nothing_to_put_back")


def test_only_the_newest_load_can_be_put_back(site, db, github, clock, holds):
    first = loaded(site, db, github)
    clock.on(minutes=10)
    second = loaded(site, db, github)
    refused(site.ask(kind="put_back", of=first), "nothing_to_put_back")
    clock.on(minutes=10)
    tried(site, db, github)  # a try after it changes nothing
    assert site.get(f"{RUNS}/debt_timeline").json()["back"]["run"] == second


def test_figures_that_changed_since_cant_be_put_back_and_the_page_knows(site, db, github, holds):
    load = loaded(site, db, github)
    holds.now = "something newer"
    assert site.get(f"{RUNS}/debt_timeline").json()["back"]["why_not"]["code"] == "changed_since"
    asked = len(github.sent)
    refused(site.ask(kind="put_back", of=load), "changed_since")
    assert len(github.sent) == asked


def test_it_needs_the_night_to_be_switched_off_so_not_for_the_last_two(site, db, github, holds):
    load = loaded(site, db, github)
    for source in [one for one in LEGACY_DOMAINS if one not in ("audits", "debt_timeline")]:
        add_switch(db, source, False, by="owner", at=NOW)
    assert site.get(f"{RUNS}/debt_timeline").json()["back"]["why_not"]["code"] == "last_ones"
    refused(site.ask(kind="put_back", of=load), "last_ones")


@pytest.mark.parametrize("more", [{"of": None}, {"of": str(uuid4())}, {"of": "the try"}, {"file": "c" * 64}])
def test_only_a_load_of_this_source_can_be_put_back(site, db, github, holds, more):
    load = loaded(site, db, github)
    if more.get("of") == "the try":
        more = {"of": read_run(db, load)["of_run"]}
    answer = site.ask(kind="put_back", **{"of": load, **more})
    refused(answer, "file_not_ready" if "file" in more else "nothing_to_put_back")
    refused(site.ask("fiscal_summary", kind="put_back", of=load), "nothing_to_put_back")
    refused(site.post(f"{RUNS}/all", json={"kind": "put_back", "of": load}), "no_try")


def test_a_load_that_kept_nothing_offers_no_way_back(site, db, github, holds):
    load = loaded(site, db, github, kept=None)
    assert site.get(f"{RUNS}/debt_timeline").json()["back"] is None
    refused(site.ask(kind="put_back", of=load), "nothing_to_put_back")


def test_going_back_keeps_clear_of_the_night_and_of_other_runs(site, db, github, clock, holds):
    load = loaded(site, db, github)
    clock.now = datetime(2027, 1, 2, 1, 30, tzinfo=timezone.utc)
    refused(site.ask(kind="put_back", of=load), "night_soon")


def test_when_the_figures_cant_be_read_it_isnt_offered(site, db, github, monkeypatch, holds):
    load = loaded(site, db, github)

    def broken(db, source):
        raise RuntimeError("postgresql://secret")
    monkeypatch.setattr(admin_runs, "held_now", broken)
    place = site.get(f"{RUNS}/debt_timeline")
    assert place.status_code == 200 and place.json()["back"]["why_not"]["code"] == "cant_compare" and "secret" not in place.text
    refused(site.ask(kind="put_back", of=load), "cant_compare")


# ── When nothing starts ─────────────────────────────────────────────────────

LOCKED = [{"id": 9, "name": "Who may run this", "status": "completed", "conclusion": "failure", "steps": []}]
GUARD = [{"id": 9, "name": "Migrate", "status": "completed", "conclusion": "failure", "steps": [{"name": "Guard"}]},
         {"id": 10, "name": admin_runs.READING_JOB, "status": "completed", "conclusion": "skipped", "steps": []}]


def test_after_two_minutes_it_says_it_didnt_start_and_cant_start_later(site, db, github, clock):
    run_id = site.ask().json()["id"]
    github.begins("queued")
    clock.on(minutes=2)
    assert site.look(run_id)["state"] == "asked"
    clock.on(seconds=1)
    run = site.look(run_id)
    assert (run["state"], run["reason"], run["over"]) == ("not_started", admin_runs.reason("github_no_start"), True)
    assert github.cancelled == ["/actions/runs/77/cancel"]
    assert read_run(db, run_id)["over_at"] is not None  # the load looks this up before it reads anything


@pytest.mark.parametrize(("status", "silent", "code"), [("pending", False, "busy"), ("queued", True, "github_unreadable")])
def test_why_nothing_started(site, github, clock, status, silent, code):
    run_id = site.ask().json()["id"]
    github.begins(status)
    github.silent = silent
    clock.on(minutes=3)
    assert site.look(run_id)["reason"] == admin_runs.reason(code)


@pytest.mark.parametrize(("jobs", "conclusion", "code"), [
    (LOCKED, "failure", "github_billing_lock"), (GUARD, "failure", "our_checks"), ([], "cancelled", "stopped_on_github"),
    ([], "startup_failure", "github_no_start")])
def test_github_ended_it_before_anything_was_read(site, github, jobs, conclusion, code):
    run_id = site.ask().json()["id"]
    github.begins("completed", conclusion)
    github.jobs[77] = jobs
    github.notes[9] = [{"message": "The job was not started because your account is locked due to a billing issue."}]
    run = site.look(run_id)
    assert (run["state"], run["reason"], run["over"]) == ("not_started", admin_runs.reason(code), True)


def test_an_answer_that_got_lost_is_found_again_by_name(site, db, github):
    github.start = (502, {})
    run_id = site.ask().json()["id"]
    assert site.look(run_id)["record_url"] is None
    github.begins()
    run = site.look(run_id)
    assert run["state"] == "started" and run["record_url"].endswith("/runs/77")
    github.runs[77]["head_sha"] = "b" * 40  # not the release we asked for
    assert admin_runs._get("/actions/runs/77") and site.look(run_id)["state"] == "started"


# ── When it ends ────────────────────────────────────────────────────────────

def test_a_page_closed_halfway_finds_its_run_again(site, db, github):
    run_id = site.ask().json()["id"]
    github.begins()
    place = site.get(f"{RUNS}/debt_timeline").json()
    assert place["open"]["id"] == run_id and place["open"]["state"] == "started" and place["why_not"] is None
    other = site.get(f"{RUNS}/audits").json()
    assert other["open"] is None and other["why_not"]["code"] == "busy"
    the_load_says(db, run_id)
    github.begins("completed", "success")
    place = site.get(f"{RUNS}/debt_timeline").json()
    assert place["open"] is None and place["last"]["id"] == run_id and place["last"]["state"] == "finished"


@pytest.mark.parametrize(("error", "meta", "code"), [
    ("Client error '403 Forbidden'", {}, "publisher_turned_away"), ("postgresql://user:secret@host", {}, "unknown"),
    ("Invalid domain result", {"publisher_no_answer": [{"kind": "TooSlow"}]}, None)])
def test_a_run_that_fails_says_why_without_raw_words(site, db, github, error, meta, code):
    job = IngestionJob(domain="debt_timeline", status=IngestionStatus.FAILED, started_at=datetime(2027, 1, 1, 14, 1),
                       finished_at=datetime(2027, 1, 1, 14, 4), dry_run=True, errors=[error], meta=meta)
    db.add(job)
    db.commit()
    run_id = tried(site, db, github, state="failed", job_id=job.id)
    run = site.look(run_id)
    assert run["state"] == "failed" and run["result"] is None and run["load_until"] is None
    assert run["reason"]["text"] and "secret" not in json.dumps(run)
    if code:
        assert run["reason"]["code"] == code


def test_a_run_that_dies_while_reading_is_failed_and_over(site, db, github):
    run_id = site.ask().json()["id"]
    github.begins()
    assert site.look(run_id)["state"] == "started"
    github.begins("completed", "cancelled")
    run = site.look(run_id)
    assert (run["state"], run["reason"]["code"], run["over"]) == ("failed", "stopped_on_github", True)


@pytest.mark.parametrize(("ended", "said"), [("success", True), ("failure", False), (None, None)])
def test_a_load_says_if_the_pages_were_refreshed(site, db, github, ended, said):
    of = tried(site, db, github)
    run_id = site.ask(kind="load", of=of).json()["id"]
    github.begins()
    the_load_says(db, run_id)
    assert site.look(run_id)["pages_refreshed"] is None
    github.jobs[77] = [{"name": REFRESH_JOB, "status": "completed", "conclusion": ended}] if ended else []
    github.begins("completed", "success")
    run = site.look(run_id)
    assert (run["state"], run["over"], run["pages_refreshed"], run["of"]) == ("finished", True, said, of)


def test_github_going_silent_at_the_end_is_asked_again_and_not_for_ever(site, db, github, clock):
    of = tried(site, db, github)
    run_id = site.ask(kind="load", of=of).json()["id"]
    the_load_says(db, run_id)
    github.silent = True
    run = site.look(run_id)
    assert (run["state"], run["over"]) == ("finished", False)
    clock.on(hours=3, seconds=1)
    assert site.look(run_id)["over"] is True


def test_what_cant_be_told_is_said_in_a_sentence(site, db, github):
    run_id = tried(site, db, github, "audits", changes_sha256=None)
    change_run(db, run_id, result={"report": None, "read": None, "would_change": None, "cant_tell": "plan_only"})
    run = site.look(run_id)
    assert run["result"]["cant_tell"].startswith("A try of this source only makes a plan") and run["load_until"] is None
    refused(site.ask("audits", kind="load", of=run_id), "cant_tell_changes")


def test_an_unknown_run_is_not_found(site):
    assert site.get(f"{RUNS}/run/{uuid4()}").status_code == 404


# ── Before the button ───────────────────────────────────────────────────────

def night_job(source, minutes, day=30, meta=None, status=IngestionStatus.COMPLETED):
    began = datetime(2026, 12, day, 2, 5)
    return IngestionJob(domain=source, status=status, started_at=began, finished_at=began + timedelta(minutes=minutes),
                        dry_run=False, errors=[], meta=meta or {"execution_plan": {"planned_domains": list(LEGACY_DOMAINS)}})


def test_how_long_it_usually_takes_counts_githubs_getting_ready(site, db, monkeypatch):
    db.add_all([night_job("audits", 2.2), night_job("audits", 9.1, 29), night_job("audits", 40, 28, status=IngestionStatus.FAILED),
                night_job("audits", 55, 27, {"bootstrap": True}), night_job("audits", 70, 26), night_job("fiscal_summary", 0.2)])
    db.commit()
    minutes = lambda source: site.get(f"{RUNS}/{source}").json()["usual_minutes"]  # noqa: E731
    assert minutes("audits") is None, "without GitHub's part it would promise too little"
    # Asked for two minutes before the first source was read. Nobody knows about the 26th.
    known = tuple(Run(day, "", datetime(2026, 12, day, 2, 3, tzinfo=timezone.utc), True) for day in (27, 28, 29, 30))
    monkeypatch.setattr(github_runs, "_snapshot", Snapshot(NOW, True, known))
    assert minutes("audits") == {"from": 4, "to": 11} and minutes("fiscal_summary") == {"from": 2, "to": 2}
    assert minutes("cra") is None
    assert site.get(f"{RUNS}/audits").json()["next_night_at"] == "2027-01-02T02:00:00Z"


def test_on_a_database_without_our_tables_the_page_still_answers(site, db):
    db.execute(text("DROP TABLE admin_source_runs"))
    db.execute(text("DROP TABLE admin_source_switches"))
    db.commit()
    place = site.get(f"{RUNS}/audits").json()
    assert (place["can_run"], place["nightly"], place["open"]) == (False, None, None)
    assert [row["state"] for row in nights.read_night(db, date(2026, 12, 31), now=NOW)["sources"]] == ["not_started"] * 15


# ── Read it every night ─────────────────────────────────────────────────────

def switch(site, source, on):
    return site.put(f"{RUNS}/{source}/nightly", json={"on": on})


def test_switched_off_and_on_again(site, db, history):
    assert site.get(f"{RUNS}/audits").json()["nightly"] == {"on": True, "changed_at": None, "can_switch": True}
    assert switch(site, "audits", False).json() == {"on": False, "changed_at": "2027-01-01T14:00:00Z", "can_switch": True}
    assert switch(site, "audits", False).status_code == 200 and len(read_switches(db)) == 1  # nothing changed, nothing written
    assert switch(site, "audits", True).json()["on"] is True
    assert [entry[1:4] for entry in history] == [("sources.night_off", "source", "audits"), ("sources.night_on", "source", "audits")]
    assert site.get(f"{RUNS}/cra").json()["nightly"] is None and switch(site, "cra", False).status_code == 409


def test_the_last_two_cant_be_switched_off(site, db):
    for source in LEGACY_DOMAINS[2:]:
        assert switch(site, source, False).status_code == 200
    assert site.get(f"{RUNS}/{LEGACY_DOMAINS[0]}").json()["nightly"]["can_switch"] is False
    refused(switch(site, LEGACY_DOMAINS[0], False), "last_ones")
    assert switch(site, LEGACY_DOMAINS[5], True).status_code == 200


def a_night(db, *, off=(), failed=(), day=30):
    plan = {"execution_plan": {"planned_domains": [source for source in LEGACY_DOMAINS if source not in off]}}
    for index, source in enumerate(LEGACY_DOMAINS):
        if source not in off:
            row = night_job(source, 1, day, plan, IngestionStatus.FAILED if source in failed else IngestionStatus.COMPLETED)
            row.started_at += timedelta(minutes=index)
            row.finished_at += timedelta(minutes=index)
            db.add(row)
    db.commit()
    return nights.read_night(db, date(2026, 12, day), now=NOW)


def test_a_night_without_a_source_you_switched_off_is_whole(db, clock):
    add_switch(db, "audits", False, by="owner", at=datetime(2026, 12, 29, tzinfo=timezone.utc))
    night = a_night(db, off=("audits",))
    row = next(row for row in night["sources"] if row["source"] == "audits")
    assert (row["state"], row["reason"]) == ("switched_off", {"code": "switched_off", "text": "You switched it off."})
    assert (night["state"], night["sources_total"], night["sources_loaded"], len(night["sources"])) == ("loaded", 14, 14, 15)


def test_one_that_failed_before_you_switched_it_off_still_says_so(db, clock):
    add_switch(db, "audits", False, by="owner", at=datetime(2026, 12, 30, 9, tzinfo=timezone.utc))
    night = a_night(db, failed=("audits",))
    assert next(row for row in night["sources"] if row["source"] == "audits")["state"] == "failed"
    assert (night["state"], night["sources_total"], night["sources_loaded"]) == ("partly", 15, 14)


def test_switched_off_while_the_night_was_on_its_way(db, clock):
    """Due at 2:00. Switched off at 2:03, before the load read the switches."""
    add_switch(db, "audits", False, by="owner", at=datetime(2026, 12, 30, 2, 3, tzinfo=timezone.utc))
    assert a_night(db, off=("audits",))["sources_total"] == 14


def test_a_run_from_the_page_is_never_a_night(db, clock):
    for source in LEGACY_DOMAINS[1:]:
        add_switch(db, source, False, by="owner", at=datetime(2026, 12, 1, tzinfo=timezone.utc))
    db.add(night_job(LEGACY_DOMAINS[0], 1, meta={"execution_plan": {"planned_domains": [LEGACY_DOMAINS[0]]}}))
    db.commit()
    assert nights.read_night(db, date(2026, 12, 30), now=NOW)["state"] == "not_started"


def test_every_reason_is_plain():
    for code, words in admin_runs.REASONS.items():
        assert words.endswith(".") and not any(word in words.lower() for word in ("job", "domain", "token", "dispatch", "workflow"))
    assert admin_runs.reason("no_key")["code"] == "no_key" and Unreadable and runs.c.id is not None
