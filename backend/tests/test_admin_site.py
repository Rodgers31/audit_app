"""The redesigned admin: closed to everybody else, and each waiting count read on its own."""
import asyncio
from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.routing import iter_route_contexts
from fastapi.testclient import TestClient

import main
import supabase_auth
from database import get_db
from routers import admin_site
from services import admin_waiting
from services.github_runs import Snapshot, Start, github_runs
from social.models import SocialPost

NIGHTS, WAITING = "/api/v1/admin/nights", "/api/v1/admin/waiting"


@pytest.fixture(autouse=True)
def github_is_not_asked(monkeypatch):
    monkeypatch.setattr(github_runs, "refresh_soon", lambda: False)
    monkeypatch.setattr(github_runs, "_snapshot", Snapshot(None, False))


@pytest.fixture
def login(monkeypatch):
    """Two real logins, "admin" and "reader". Every other token is refused the way the site refuses it."""
    real = supabase_auth._decode_supabase_jwt
    monkeypatch.setattr(supabase_auth, "_decode_supabase_jwt",
                        lambda token: {"sub": token} if token in {"admin", "reader"} else real(token))
    monkeypatch.setattr(supabase_auth, "_fetch_roles",
                        lambda uid: ("nobody@example.invalid", ["admin"] if uid == "admin" else ["user"]))


@pytest.fixture
def site(db_session, login):
    app = FastAPI()
    app.include_router(admin_site.router)
    app.dependency_overrides[get_db] = lambda: db_session
    return TestClient(app, raise_server_exceptions=False)


def bearer(who):
    return {"Authorization": f"Bearer {who}"}


def every_route(app):
    for context in iter_route_contexts(app.routes):
        for method in sorted((context.methods or set()) - {"HEAD", "OPTIONS"}):
            if context.path.startswith("/api/"):
                yield method, context.path


def call(client, method, path, **more):
    filled = path.replace("{night}", "2026-12-30")
    for name in ("{source}", "{job_id}", "{post_id}", "{id}"):
        filled = filled.replace(name, "1")
    return client.request(method, filled, **more)


def unguarded(app):
    """Every route that answers somebody who is not an admin."""
    client = TestClient(app, raise_server_exceptions=False)
    found = []
    for method, path in every_route(app):
        answers = {"no login": call(client, method, path), "a made-up login": call(client, method, path, headers=bearer("x")),
                   "a reader": call(client, method, path, headers=bearer("reader"))}
        found += [f"{method} {path} answers {who} with {answer.status_code}"
                  for who, answer in answers.items() if answer.status_code not in (401, 403)]
    return found


def test_every_route_here_is_for_admins_only(site):
    routes = list(every_route(site.app))
    assert ("GET", NIGHTS) in routes and ("GET", NIGHTS + "/{night}") in routes and ("GET", WAITING) in routes
    assert unguarded(site.app) == []


def test_that_check_notices_an_open_route(login):
    """The test above has to be able to fail."""
    app, open_part = FastAPI(), APIRouter()
    open_part.add_api_route("/api/v1/admin/open", lambda: {"ok": True})
    app.include_router(open_part)
    assert len(unguarded(app)) == 3


def test_a_route_added_without_its_own_check_is_still_closed(login, monkeypatch):
    forgotten = APIRouter()
    forgotten.add_api_route("/api/v1/admin/forgotten", lambda: {"ok": True})
    app, whole = FastAPI(), APIRouter(dependencies=admin_site.router.dependencies)
    whole.include_router(forgotten)
    app.include_router(whole)
    assert unguarded(app) == []


@pytest.mark.parametrize("path", [NIGHTS, NIGHTS + "/2026-12-30", WAITING])
def test_who_gets_in(site, path):
    for headers, expected in ((None, 401), (bearer("x"), 401), (bearer("reader"), 403), (bearer("admin"), 200)):
        answer = site.get(path, headers=headers)
        assert answer.status_code == expected
        assert answer.headers["cache-control"] == "private, no-store"
        if expected != 200:
            assert set(answer.json()) == {"detail"}


def test_the_live_app_has_them_and_they_are_closed_there_too(client, login):
    mounted = set(every_route(main.app))
    assert {("GET", NIGHTS), ("GET", NIGHTS + "/{night}"), ("GET", WAITING)} <= mounted
    for path in (NIGHTS, WAITING):
        assert client.get(path, headers=bearer("x")).status_code == 401


def test_bad_requests_say_little(site):
    for path, status in ((NIGHTS + "?count=0", 422), (NIGHTS + "?count=32", 422), (NIGHTS + "/yesterday", 422),
                         (NIGHTS + "/2026-09-06", 404), (NIGHTS + "/2999-01-01", 404)):
        answer = site.get(path, headers=bearer("admin"))
        assert answer.status_code == status and isinstance(answer.json()["detail"], str)


def test_fourteen_nights_unless_asked(site):
    assert len(site.get(NIGHTS, headers=bearer("admin")).json()["nights"]) == 14
    assert len(site.get(NIGHTS + "?count=3", headers=bearer("admin")).json()["nights"]) == 3


# ── What is waiting ──────────────────────────────────────────────────────────

def post(state, created, **more):
    return SocialPost(id=uuid4(), title="A post", content_type="general", editorial_state=state,
                      created_at=datetime.fromisoformat(created).replace(tzinfo=timezone.utc), **more)


def waiting(site):
    answer = site.get(WAITING, headers=bearer("admin"))
    assert answer.status_code == 200
    return answer.json()


def test_only_posts_sent_for_a_check_are_counted(site, db_session, monkeypatch):
    monkeypatch.setattr(admin_waiting, "count_findings_to_decide", lambda db: 2)
    monkeypatch.setattr(admin_waiting, "how_many_wait", lambda db: 1)
    db_session.add_all([post("pending_review", "2026-11-01T08:00:00"), post("pending_review", "2026-12-01T08:00:00"),
                        post("draft", "2026-10-01T08:00:00"), post("approved", "2026-10-01T08:00:00"),
                        post("archived", "2026-10-01T08:00:00")])
    db_session.commit()
    assert waiting(site) == {
        "posts_to_check": {"count": 2, "oldest_at": "2026-11-01T08:00:00Z"}, "findings_held_back": {"count": 2},
        "new_reports": {"count": 1}, "mistakes": {"on": False, "count": None}, "github": {"state": "unreadable", "url": None, "asked_at": None}}


def test_nothing_waiting_is_a_zero_and_not_a_blank(site, monkeypatch):
    monkeypatch.setattr(admin_waiting, "count_findings_to_decide", lambda db: 0)
    answer = waiting(site)
    assert answer["posts_to_check"] == {"count": 0, "oldest_at": None} and answer["findings_held_back"] == {"count": 0}


@pytest.mark.parametrize("broken, part", [("count_findings_to_decide", "findings_held_back"), ("SocialPost", "posts_to_check"),
                                          ("how_many_wait", "new_reports")])
def test_a_part_that_fails_is_blank_and_the_rest_answers(site, monkeypatch, broken, part, caplog):
    def fail(*args):
        raise RuntimeError("postgresql://owner:hunter2@db.example.com")
    monkeypatch.setattr(admin_waiting, "count_findings_to_decide", lambda db: 2)
    monkeypatch.setattr(admin_waiting, "how_many_wait", lambda db: 0)
    monkeypatch.setattr(admin_waiting, broken, object() if broken == "SocialPost" else fail)
    answer = waiting(site)
    assert answer[part] is None and sum(value is not None for value in answer.values()) == 4
    assert "hunter2" not in caplog.text


def test_new_reports_cant_be_told_before_their_table_is_there(site):
    """The live database has no such table yet. That isn't the same as none waiting."""
    answer = waiting(site)
    assert answer["new_reports"] is None and answer["posts_to_check"] == {"count": 0, "oldest_at": None}


def test_reported_mistakes_work_without_their_table(site, monkeypatch):
    """The live database has no such table yet."""
    monkeypatch.setenv("AUDITGAVA_CORRECTIONS_ENABLED", "true")
    answer = waiting(site)
    assert answer["mistakes"] is None and answer["posts_to_check"] == {"count": 0, "oldest_at": None}


@pytest.mark.parametrize("lock, state", [(True, "locked"), (False, "ok"), (None, "ok")])
def test_whether_github_can_start_a_load(site, monkeypatch, lock, state):
    asked = datetime.now(timezone.utc).replace(microsecond=0)
    older = Start(1, "https://github.com/a", asked - timedelta(days=2), True, True, False)
    last = Start(2, "https://github.com/b", asked - timedelta(days=1), True, False, lock)
    monkeypatch.setattr(github_runs, "_snapshot", Snapshot(asked, True, (), (last, older), older.created_at))
    assert waiting(site)["github"] == {"state": state, "url": "https://github.com/b",
                                       "asked_at": asked.isoformat().replace("+00:00", "Z")}


# ── Starting and stopping with the server ────────────────────────────────────

def test_the_server_starts_and_stops_the_admins_parts(monkeypatch):
    said = []

    async def note(word):
        said.append(word)

    monkeypatch.setattr(admin_site.alerts, "start", lambda: note("started"))
    monkeypatch.setattr(admin_site.alerts, "stop", lambda: note("stopped"))
    asyncio.run(admin_site.start())
    asyncio.run(admin_site.stop())
    assert said == ["started", "stopped"]


def test_a_part_that_will_not_start_does_not_stop_the_site(monkeypatch):
    def fail():
        raise RuntimeError("no")
    monkeypatch.setattr(admin_site.alerts, "start", fail)
    monkeypatch.setattr(admin_site.alerts, "stop", fail)
    asyncio.run(admin_site.start())
    asyncio.run(admin_site.stop())


def test_main_calls_them_around_serving():
    import inspect
    body = inspect.getsource(main._app_lifespan)
    assert body.index("await admin_site.start()") < body.index("yield") < body.index("await admin_site.stop()")
