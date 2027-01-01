"""Is the site OK? What can't be read is never "up" and never 0."""
import threading
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import supabase_auth
from database import get_db
from models import Country, Entity, EntityType, NewsletterSubscriber
from routers import admin_site
from services import admin_alerts, admin_health
from services.admin_health import Kept, Outside
from services.github_runs import Run, Snapshot, Start, Unreadable, github_runs
from social.models import SocialAccount, SocialControls, SocialPost, SocialPostTarget, SocialPublication

HEALTH = "/api/v1/admin/health"
NOW = datetime(2027, 1, 1, 15, 0, tzinfo=timezone.utc)


def at(moment):
    return datetime.fromisoformat(moment).replace(tzinfo=timezone.utc)


def answer(status=200, **headers):
    return lambda url, **_: httpx.Response(status, headers=headers, request=httpx.Request("GET", url))


def read_once(read):
    """A part that was read a moment ago, and isn't read again."""
    kept = Kept("test", read, timedelta(hours=1))
    kept.refresh()
    return kept


@pytest.fixture(autouse=True)
def nothing_real(monkeypatch):
    for name in ("SENTRY_READ_TOKEN", "VERCEL_READ_TOKEN", "ADMIN_ALERTS_ENABLED"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(github_runs, "refresh_soon", lambda: False)
    monkeypatch.setattr(github_runs, "_snapshot", Snapshot(None, False))


def outside(**parts):
    return Outside(**{"website": read_once(lambda: admin_health.read_website(answer())), "updates": read_once(lambda: 1),
                      "errors": read_once(lambda: {"new": 0, "more": False}), "visitors": read_once(lambda: "normal"),
                      "version": read_once(lambda: "2026-12-29T18:21:00Z"), **parts})


def read(db, out=None, **more):
    return admin_health.read_health(db, out=out or outside(), now=NOW, **more)


# ── The website ──────────────────────────────────────────────────────────────

def test_it_is_up_only_when_both_addresses_open():
    asked = []

    def get(url, **_):
        asked.append(url)
        return answer()(url)

    assert admin_health.read_website(get) == {"state": "up", "addresses": [
        {"address": "auditgava.com", "state": "up"}, {"address": "auditgava.org", "state": "up"}]}
    assert asked == ["https://www.auditgava.com/", "https://auditgava.org/"]


@pytest.mark.parametrize("status", [404, 500, 502, 503])
def test_one_address_that_does_not_open_is_named(status):
    told = admin_health.read_website(lambda url, **_: answer(status if ".org" in url else 200)(url))
    assert told["state"] == "down" and told["addresses"][1] == {"address": "auditgava.org", "state": "down"}


def test_no_answer_at_all_is_down():
    def nobody(url, **_):
        raise httpx.ConnectTimeout("no")
    assert admin_health.read_website(nobody)["state"] == "down"


def test_being_turned_away_is_not_the_site_being_down():
    turned_away = answer(403, **{"x-vercel-mitigated": "challenge"})
    assert admin_health.read_website(turned_away)["state"] == "unknown"
    assert admin_health.read_website(answer(429))["state"] == "unknown"


# ── Asked in the background, kept with its time ──────────────────────────────

def test_a_page_never_waits_and_one_question_is_enough_for_everybody():
    go, asked = threading.Event(), []

    def slow():
        asked.append(1)
        go.wait(5)
        return "read"

    kept = Kept("test", slow, timedelta(minutes=10), now=lambda: NOW)
    for _ in range(5):
        kept.refresh_soon()
    assert kept.answer is None and kept.reading
    go.set()
    for thread in threading.enumerate():
        if thread.name == "admin-test":
            thread.join(5)
    assert kept.answer == "read" and kept.read_at == NOW and len(asked) == 1


def test_it_asks_again_only_when_old_and_the_button_has_a_limit_too():
    clock, asked = [NOW], []
    kept = Kept("test", lambda: asked.append(1), timedelta(minutes=10), now=lambda: clock[0])
    started = []
    kept._refresh = lambda: (started.append(1), setattr(kept, "reading", False))

    def after(seconds, again=False):
        clock[0] = NOW + timedelta(seconds=seconds)
        kept.refresh_soon(again=again)
        for thread in threading.enumerate():
            if thread.name == "admin-test":
                thread.join(5)
        return len(started)

    assert [after(0), after(5), after(5, again=True), after(10, again=True), after(599), after(611)] == [1, 1, 1, 2, 2, 3]


def test_an_answer_that_stops_coming_keeps_its_old_time_and_says_so():
    answers = [lambda: 1, lambda: 1 / 0]
    clock = [NOW]
    kept = Kept("test", lambda: answers.pop(0)(), timedelta(0), now=lambda: clock[0])
    kept.refresh()
    clock[0] += timedelta(hours=1)
    kept.refresh()
    assert (kept.answer, kept.read_at, kept.failed) == (1, NOW, True)


def test_github_is_not_asked_more_often_because_somebody_clicks():
    assert Outside().updates._at_most == timedelta(minutes=10)


# ── GitHub ───────────────────────────────────────────────────────────────────

def test_an_update_waits_when_a_release_branch_has_an_open_pull_request():
    asked = []

    def get(path):
        asked.append(path)
        return [{"head": {"ref": "release/b1-night-9"}}, {"head": {"ref": "admin/today"}}, {"head": None}, "odd"], 50

    assert admin_health.read_updates(get) == 1 and asked == ["/pulls?state=open&per_page=100"]
    with pytest.raises(Unreadable):
        admin_health.read_updates(lambda path: ({"message": "no"}, 50))


class GitHub:
    def __init__(self, runs=(), starts=(), asked_at="2027-01-01T14:55:00", readable=True):
        self.known = Snapshot(at(asked_at), readable, tuple(runs), tuple(starts), at("2026-12-01T00:00:00"))

    def snapshot(self):
        return self.known

    def refresh_soon(self):
        return False


def start(moment, worked=True, lock=False):
    return Start(1, "https://github.com/Rodgers31/audit_app/actions/runs/1", at(moment), True, worked, lock)


def run(moment):
    return Run(2, "https://github.com/Rodgers31/audit_app/actions/runs/2", at(moment), True, "passed", 11, True, at(moment), True)


def test_locked_over_billing(db_session):
    told = read(db_session, github=GitHub(starts=[start("2027-01-01T02:05:00", worked=False, lock=True)]))["github"]
    assert told == {"state": "locked", "asked_at": "2027-01-01T14:55:00Z", "last_load": "not_started"}


def test_before_githubs_answer_nothing_is_said_about_it(db_session):
    assert read(db_session, github=GitHub(asked_at="2026-12-31T20:00:00"))["github"]["state"] == "unreadable"


# ── The parts that need a login ──────────────────────────────────────────────

def test_without_a_login_it_says_not_connected_and_gives_no_number(db_session):
    told = read(db_session)
    assert told["errors"] == {"state": "not_connected", "found": None}
    assert told["visitors"] == {"state": "not_connected", "now": None}
    assert told["version"]["state"] == "not_connected" and told["version"]["since"] is None
    assert told["version"]["updates_waiting"] == 1


def test_with_a_login_it_says_what_was_read_and_never_shows_the_login(db_session, monkeypatch):
    monkeypatch.setenv("SENTRY_READ_TOKEN", "made-up-sentry")
    monkeypatch.setenv("VERCEL_READ_TOKEN", "made-up-vercel")
    told = read(db_session)
    assert told["errors"] == {"state": "ok", "found": {"new": 0, "more": False}}
    assert told["visitors"] == {"state": "ok", "now": "normal"}
    assert told["version"]["since"] == "2026-12-29T18:21:00Z"
    assert "made-up" not in str(told)


def test_a_login_that_stopped_working_is_unknown_not_zero(db_session, monkeypatch):
    monkeypatch.setenv("SENTRY_READ_TOKEN", "made-up-sentry")
    broken = Kept("errors", lambda: 1 / 0, timedelta(hours=1))
    broken.refresh()
    assert read(db_session, outside(errors=broken))["errors"] == {"state": "unknown", "found": None}


def test_the_error_log_counts_only_what_is_new(monkeypatch):
    monkeypatch.setenv("SENTRY_READ_TOKEN", "made-up-sentry")
    asked = {}

    def get(url, token, params):
        asked.update(url=url, token=token, **params)
        return [{"firstSeen": "2027-01-01T10:00:00Z"}, {"firstSeen": "2026-12-20T10:00:00Z"}]

    assert admin_health.read_errors(get, now=lambda: NOW) == {"new": 1, "more": False}
    assert asked["token"] == "made-up-sentry" and asked["environment"] == "production"
    assert asked["query"] == "is:unresolved firstSeen:-24h"
    with pytest.raises(Unreadable):
        admin_health.read_errors(lambda *_: {"detail": "no"}, now=lambda: NOW)


@pytest.mark.parametrize("jumps, said", [([], "normal"), ([{"startTime": 1, "endTime": 2}], "normal"),
                                         ([{"startTime": 1, "endTime": None}], "jump"), ([{"startTime": 1}], "jump")])
def test_a_jump_from_robots_counts_while_it_lasts(jumps, said):
    assert admin_health.read_visitors(lambda *_: {"anomalies": jumps}) == said


def test_an_answer_vercel_changed_is_not_used():
    for read_part in (admin_health.read_visitors, admin_health.read_version):
        with pytest.raises(Unreadable):
            read_part(lambda *_: {"error": "no"})


def test_the_version_is_the_newest_one_readers_were_moved_to():
    rows = [{"readySubstate": "STAGED", "aliasAssigned": 1_798_600_000_000}, {"readySubstate": "PROMOTED", "aliasAssigned": True},
            {"readySubstate": "PROMOTED", "aliasAssigned": 1_798_568_460_000}, {"readySubstate": "PROMOTED", "aliasAssigned": 1_798_000_000_000}]
    assert admin_health.read_version(lambda *_: {"deployments": rows}) == "2026-12-29T18:21:00Z"


def test_a_private_read_that_is_refused_says_nothing_of_the_login(monkeypatch):
    monkeypatch.setattr(admin_health.httpx, "get", lambda url, **_: httpx.Response(403, text="made-up-login", request=httpx.Request("GET", url)))
    with pytest.raises(Unreadable) as refused:
        admin_health._private_get("https://sentry.io/", "made-up-login", {})
    assert str(refused.value) == "HTTP 403"


# ── Our own database ─────────────────────────────────────────────────────────

def test_the_counts_come_from_the_database(db_session):
    db_session.add(country := Country(iso_code="KEN", name="Kenya", currency="KES", timezone="Africa/Nairobi", default_locale="en_KE"))
    db_session.flush()
    db_session.add_all([Entity(country_id=country.id, type=EntityType.COUNTY, canonical_name="Nairobi", slug="nairobi"),
                        Entity(country_id=country.id, type=EntityType.NATIONAL, canonical_name="Kenya", slug="kenya")])
    db_session.commit()
    assert read(db_session)["database"] == {"state": "up", "findings": 0, "counties": 1, "loans": 0}


def test_a_database_that_does_not_answer_is_down_and_the_rest_still_answers(caplog):
    class Gone:
        def __getattr__(self, name):
            raise ConnectionError("postgresql://user:made-up-password@host")

    told = read(Gone())
    assert told["database"] == {"state": "down", "findings": None, "counties": None, "loans": None}
    assert told["github"] is None and told["posts"] is None and told["readers"] is None
    assert told["website"]["state"] == "up" and told["server"] == {"state": "up"}
    assert "made-up-password" not in caplog.text


def publication(db, account, state, **more):
    post, ids = SocialPost(id=uuid4(), title="A post", content_type="general"), uuid4()
    db.add(post)
    db.add(SocialPublication(id=ids, post_id=post.id, revision_id=uuid4(), approved_by=uuid4(), approved_at=NOW, approved_hash="a", **more))
    proof = {"primary_remote_id": str(ids), "confirmation_kind": "read", "published_at": NOW, "visibility_state": "public"}
    db.add(SocialPostTarget(publication_id=ids, account_id=account.id, resolved_payload={}, payload_hash="a",
                            capability_version="1", state=state, **(proof if state == "published" else {})))


def page_account(**more):
    return SocialAccount(**{"id": uuid4(), "platform": "facebook", "api_product": "pages", "connection_method": "oauth",
                            "external_account_id": "1", "display_name": "A page", "connection_state": "connected",
                            "publishing_enabled": True, **more})


def test_posts_scheduled_posted_and_where_posting_is_on(db_session):
    from sqlalchemy import text
    db_session.execute(text("PRAGMA foreign_keys=OFF"))
    db_session.execute(text("PRAGMA defer_foreign_keys=ON"))
    assert read(db_session)["posts"] == {"scheduled": 0, "posted": 0, "platforms": [
        {"platform": "facebook", "on": False}, {"platform": "instagram", "on": False}]}
    account = page_account()
    db_session.add_all([account, SocialControls(id=1, publishing_enabled=True, platform_controls={})])
    publication(db_session, account, "queued")
    publication(db_session, account, "queued", revoked_at=NOW)
    publication(db_session, account, "published")
    publication(db_session, account, "failed")
    db_session.flush()
    told = read(db_session)["posts"]
    assert (told["scheduled"], told["posted"]) == (1, 1)
    assert told["platforms"] == [{"platform": "facebook", "on": True}, {"platform": "instagram", "on": False}]


@pytest.mark.parametrize("controls, account", [
    ({"publishing_enabled": False}, {}), ({"platform_controls": {"facebook": {"publishing_enabled": False}}}, {}),
    ({}, {"publishing_enabled": False}), ({}, {"connection_state": "expired"})])
def test_any_one_switch_turns_posting_off(db_session, controls, account):
    db_session.add_all([page_account(**account), SocialControls(**{"id": 1, "publishing_enabled": True, "platform_controls": {}, **controls})])
    db_session.flush()
    assert read(db_session)["posts"]["platforms"][0] == {"platform": "facebook", "on": False}


def test_readers_who_signed_up_and_who_can_be_written_to(db_session):
    db_session.add_all([NewsletterSubscriber(email="a@example.invalid", confirmed=True),
                        NewsletterSubscriber(email="b@example.invalid", confirmed=False),
                        NewsletterSubscriber(email="c@example.invalid", confirmed=True, unsubscribed_at=datetime(2026, 12, 1))])
    db_session.flush()
    assert read(db_session)["readers"] == {"sign_ups": 3, "confirmed": 1, "newsletters_sent": 0}


# ── The route ────────────────────────────────────────────────────────────────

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


def test_who_may_read_it(site, monkeypatch):
    monkeypatch.setattr(admin_health.outside, "parts", lambda: [])
    for headers, expected in ((None, 401), ({"Authorization": "Bearer x"}, 401), ({"Authorization": "Bearer reader"}, 403),
                              ({"Authorization": "Bearer admin"}, 200)):
        given = site.get(HEALTH, headers=headers)
        assert given.status_code == expected and given.headers["cache-control"] == "private, no-store"


def test_the_emails_are_on_only_when_they_really_go_out(site, monkeypatch):
    monkeypatch.setattr(admin_health.outside, "parts", lambda: [])
    emails = lambda: site.get(HEALTH, headers={"Authorization": "Bearer admin"}).json()["emails"]  # noqa: E731
    assert emails() == {"site_down": False, "load_not_started": False}
    monkeypatch.setenv("ADMIN_ALERTS_ENABLED", "true")
    monkeypatch.setattr(admin_alerts, "_smtp_configured", lambda: True)
    assert emails() == {"site_down": True, "load_not_started": True}
