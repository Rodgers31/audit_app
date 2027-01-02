"""The emails to the admins: each once, whatever restarts or runs twice, and never with the switch off."""
import asyncio
import os
import threading
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

import supabase_auth
from database import get_db
from models import AdminAuditLog, Base
from routers import admin_site
from seeding.source_plan import LEGACY_DOMAINS
from services import admin_alert_words as words
from services import admin_alerts
from services.admin_alerts import Alerts
from services.admin_health import Kept, Outside, outside
from services.github_runs import Snapshot, github_runs
from social.models import SocialAccount, SocialPost, SocialPostRevision, SocialPostTarget, SocialPublication

CENTRAL = ZoneInfo("America/Chicago")
SEVEN = "2027-01-01T13:01:00"          # 7:01 am in Chicago
UP = {"state": "up", "addresses": [{"address": "auditgava.com", "state": "up"}, {"address": "auditgava.org", "state": "up"}]}
DOWN = {"state": "down", "addresses": [{"address": "auditgava.com", "state": "down"}, {"address": "auditgava.org", "state": "up"}]}
UNKNOWN = {"state": "unknown", "addresses": []}


def at(moment):
    return datetime.fromisoformat(moment).replace(tzinfo=timezone.utc)


def night(day, *missed, state=None, github="ok", code=None, checks="passed", refreshed=True):
    """One night as ``services.nights`` gives it."""
    began = state not in ("not_started", "due")
    loaded = len(LEGACY_DOMAINS) - len(missed) if began else 0
    return {"night": day, "due_at": f"{day}T02:00:00Z", "github": github,
            "state": state or ("partly" if missed else "loaded"), "sources_total": 15, "sources_loaded": loaded,
            "checks": {"state": checks, "total": 11} if began else None, "pages_refreshed": refreshed if began else None,
            "reason": {"code": code, "text": "…"} if code else None,
            "sources": [{"source": name, "reason": None,
                         "state": "not_started" if not began else "failed" if name in missed else "loaded"}
                        for name in LEGACY_DOMAINS]}


GOOD = [night(f"2026-12-{day}") for day in range(31, 20, -1)]
LOCKED = [night("2027-01-01", state="not_started", code="github_billing_lock"), *GOOD]


@pytest.fixture(autouse=True)
def nothing_real(monkeypatch):
    monkeypatch.setenv("ADMIN_ALERTS_ENABLED", "true")
    monkeypatch.delenv("ADMIN_TIMEZONE", raising=False)
    monkeypatch.setattr(admin_alerts, "_smtp_configured", lambda: True)
    monkeypatch.setattr(github_runs, "refresh_soon", lambda: False)
    monkeypatch.setattr(github_runs, "_snapshot", Snapshot(None, False))
    monkeypatch.setattr(outside.website, "refresh_soon", lambda **_: None)
    monkeypatch.setattr(outside.website, "answer", UP)


def postgres():
    """The test server's own PostgreSQL, when there is one on this computer. Never any other."""
    for name in ("ALERTS_TEST_DATABASE_URL", "DATABASE_URL"):
        url = os.getenv(name, "")
        if url.startswith("postgresql") and make_url(url).host in {"localhost", "127.0.0.1"}:
            return make_url(url).set(drivername="postgresql+psycopg2")
    return None


@pytest.fixture(params=["sqlite", "postgresql"])
def make(request, tmp_path):
    """Sessions on one database that several copies of the server can share."""
    if request.param == "sqlite":
        engine = create_engine(f"sqlite:///{tmp_path}/alerts.sqlite", connect_args={"timeout": 30})
        drop = lambda: None  # noqa: E731
    else:
        url, schema = postgres(), f"alerts_{uuid4().hex[:12]}"
        if url is None:
            pytest.skip("no PostgreSQL on this computer")
        whole = create_engine(url)
        with whole.begin() as connection:
            connection.execute(text(f"CREATE SCHEMA {schema}"))
        engine = create_engine(url, connect_args={"options": f"-csearch_path={schema}"})

        def drop():
            with whole.begin() as connection:
                connection.execute(text(f"DROP SCHEMA {schema} CASCADE"))
            whole.dispose()
    Base.metadata.create_all(engine)
    yield sessionmaker(engine, autoflush=False)
    engine.dispose()
    drop()


class Copy(Alerts):
    """One copy of the server, with a mailbox in place of an email server."""

    def __init__(self, make, now=SEVEN, nights=GOOD, website=UP, arrives=True, people=lambda: ["one@example.invalid"], box=None):
        self.box, self.clock, self.shown, self.site = [] if box is None else box, at(now), nights, website

        def send(to, subject, body):
            self.box.append((to, subject, body))
            return arrives

        super().__init__(make, now=lambda: self.clock, people=people, send=send, website=lambda: self.site,
                         nights=lambda db, count, now: {"nights": self.shown})

    def at(self, moment=None, **changed):
        if moment:
            self.clock = at(moment)
        self.__dict__.update(changed)
        self.look()
        return self

    @property
    def subjects(self):
        return [subject for _, subject, _ in self.box]


def entries(make, action="alerts.sent"):
    with make() as db:
        return [(row.target_id, row.payload) for row in
                db.scalars(select(AdminAuditLog).where(AdminAuditLog.action == action).order_by(AdminAuditLog.id))]


def choose(make, choice, on, zone=None):
    class Owner:
        id, email = "owner", "owner@example.invalid"
    with make() as db:
        return admin_alerts.save_choice(db, actor=Owner, choice=choice, on=on, time_zone=zone)


# ── Once, and only once ──────────────────────────────────────────────────────

def test_two_copies_on_one_database_send_one_email(make):
    """Both have looked, and both found nothing sent. Only then may either go on."""
    box, both_looked = [], threading.Barrier(2, timeout=20)

    def people():
        both_looked.wait()
        return ["one@example.invalid"]

    copies = [Copy(make, people=people, box=box) for _ in range(2)]
    threads = [threading.Thread(target=copy.look) for copy in copies]
    [thread.start() for thread in threads]
    [thread.join(40) for thread in threads]
    assert [subject for _, subject, _ in box] == ["Everything loaded last night"]
    assert entries(make) == [
        ("morning:2027-01-01", {"event": "morning", "outcome": "sending", "items": ["morning:2027-01-01"]}),
        ("morning:2027-01-01", {"event": "morning", "outcome": "sent", "people": 1, "reached": 1})]


def test_a_restart_never_sends_again(make):
    assert Copy(make).at().subjects == ["Everything loaded last night"]
    assert Copy(make).at("2027-01-01T13:06:00").at("2027-01-01T16:50:00").subjects == []


def test_an_email_nobody_confirmed_is_not_tried_again_and_not_called_sent(make):
    assert len(Copy(make, arrives=False).at().box) == 1
    assert [payload["outcome"] for _, payload in entries(make)] == ["sending"]
    assert Copy(make).at().box == []


def test_a_server_that_stops_in_the_middle_of_sending_does_not_repeat_it(make):
    def stops():
        raise KeyboardInterrupt

    class Stops(Copy):
        pass

    copy = Stops(make)
    copy._send = lambda *_: stops()
    with pytest.raises(KeyboardInterrupt):
        copy.look()
    assert [payload["outcome"] for _, payload in entries(make)] == ["sending"]
    assert Copy(make).at().box == []


def test_nothing_is_marked_as_sent_when_we_cant_tell_who_the_admins_are(make):
    def unreadable():
        raise RuntimeError("no list")

    assert Copy(make, people=unreadable).at().box == [] and Copy(make, people=lambda: []).at().box == []
    assert entries(make) == []
    assert len(Copy(make).at().box) == 1


def test_every_admin_gets_it_at_their_own_address(make):
    copy = Copy(make, people=lambda: ["one@example.invalid", "two@example.invalid"]).at()
    assert [to for to, _, _ in copy.box] == ["one@example.invalid", "two@example.invalid"]
    assert entries(make)[-1][1] == {"event": "morning", "outcome": "sent", "people": 2, "reached": 2}
    assert "@" not in str(entries(make))


# ── Off means off ────────────────────────────────────────────────────────────

@pytest.mark.parametrize("switch, email, why", [("", True, "switched_off"), ("false", True, "switched_off"),
                                                ("1", True, "switched_off"), ("true", False, "no_email")])
def test_nothing_is_read_written_or_sent_while_it_is_off(make, monkeypatch, switch, email, why):
    monkeypatch.setenv("ADMIN_ALERTS_ENABLED", switch)
    monkeypatch.setattr(admin_alerts, "_smtp_configured", lambda: email)
    copy = Copy(make)
    copy._website = lambda: pytest.fail("it looked")
    assert copy.at().box == [] and entries(make) == [] and admin_alerts.why_off() == why
    asyncio.run(admin_alerts.start())
    assert admin_alerts._thread is None


def test_it_starts_and_stops_with_the_server_and_keeps_nobody_waiting(monkeypatch):
    looked = threading.Event()
    monkeypatch.setattr(admin_alerts.Alerts, "look", lambda self: looked.set())
    real = admin_alerts._run
    monkeypatch.setattr(admin_alerts, "_run", lambda alerts, stopped, _: real(alerts, stopped, 0))
    monkeypatch.setattr(admin_alerts, "_thread", None)
    asyncio.run(admin_alerts.start())
    first = admin_alerts._thread
    asyncio.run(admin_alerts.start())
    assert admin_alerts._thread is first and first.daemon and looked.wait(5)
    asyncio.run(admin_alerts.stop())
    first.join(5)
    assert not first.is_alive()


def test_one_round_that_fails_does_not_end_the_rest(make, monkeypatch, caplog):
    copy = Copy(make, now=SEVEN)
    monkeypatch.setattr(Copy, "_load", lambda *_: 1 / 0)
    assert copy.at().subjects == ["Everything loaded last night"]
    assert "ZeroDivisionError" in caplog.text


@pytest.mark.parametrize("choice", ["load_not_started", "site_down", "three_nights", "post_not_out", "post_waiting", "morning"])
def test_an_unticked_box_sends_nothing(make, choice):
    """Everything is wrong at once, and each box stops its own email and no other."""
    with make() as db:
        put_posts(db)
    week = [night("2027-01-01", state="not_started", code="github_billing_lock"),
            *(night(f"2026-12-{day}", "population") for day in (31, 30, 29))]
    # 8 pm in Chicago is 4 am in Istanbul, so there the load is due close to 7 am.
    choose(make, choice, False, "Asia/Almaty")
    copy = Copy(make, now="2027-01-01T02:35:00", nights=week, website=DOWN).at().at()
    sent = {payload["event"] for _, payload in entries(make) if payload["outcome"] == "sent"}
    assert sent == {"load_not_started", "site_down", "three_nights", "post_not_out", "post_waiting", "morning"} - {choice}


# ── The load didn't start ────────────────────────────────────────────────────

def test_a_load_that_did_not_start_is_told_half_an_hour_after_it_was_due(make):
    copy = Copy(make, nights=LOCKED)
    assert copy.at("2027-01-01T02:29:00").box == []
    assert copy.at("2027-01-01T02:30:00").at("2027-01-01T02:35:00").subjects == ["The night’s load didn’t start"]
    assert copy.box[0][2] == (
        "It was due at 8 pm on Thursday. GitHub locked the account over billing.\n\n"
        "The site is up and showing Wednesday’s figures.\n\nOpen the admin: https://www.auditgava.com/admin\n")


def test_old_news_is_left_to_the_morning_note(make):
    assert Copy(make, nights=LOCKED).at("2027-01-01T09:00:00").box == []


def test_without_githubs_word_it_waits_longer_and_gives_no_reason(make):
    unread = [night("2027-01-01", state="not_started", github="unreadable"), *GOOD]
    copy = Copy(make, nights=unread)
    assert copy.at("2027-01-01T03:00:00").box == []
    assert "It was due at 8 pm on Thursday. We can’t tell why." in copy.at("2027-01-01T03:30:00").box[0][2]


# ── The site is down ─────────────────────────────────────────────────────────

def test_two_failed_checks_then_one_email_then_one_when_it_is_back(make):
    copy = Copy(make, now="2027-01-01T18:00:00", website=DOWN)
    assert copy.at().box == []
    copy.at("2027-01-01T18:05:00")
    assert copy.subjects == ["The site is down"]
    assert copy.box[0][2].startswith("auditgava.com didn’t open when we tried twice, five minutes apart. "
                                     "The second try was at 12:05 pm.\n\nWe’ll write once more when it is back.")
    for minute in (10, 15, 20):
        copy.at(f"2027-01-01T18:{minute}:00")
    assert len(copy.box) == 1
    copy.at("2027-01-01T18:25:00", site=UP).at("2027-01-01T18:30:00")
    assert copy.subjects == ["The site is down", "The site is back"]


def test_one_failed_check_or_an_answer_we_cant_read_is_not_down(make):
    copy = Copy(make, now="2027-01-01T18:00:00", website=DOWN).at()
    copy.at(site=UNKNOWN).at(site=DOWN).at(site=UP).at(site=DOWN)
    assert copy.box == []


def test_another_copy_that_finds_it_down_too_adds_nothing_and_a_restarted_one_says_it_is_back(make):
    Copy(make, now="2027-01-01T18:00:00", website=DOWN).at().at("2027-01-01T18:05:00")
    other = Copy(make, now="2027-01-01T18:06:00", website=DOWN).at().at("2027-01-01T18:11:00")
    assert other.box == []
    assert Copy(make, now="2027-01-01T18:16:00").at().subjects == ["The site is back"]


def test_a_box_ticked_again_later_does_not_send_old_news(make):
    copy = Copy(make, now="2027-01-01T18:00:00", website=DOWN).at().at("2027-01-01T18:05:00")
    choose(make, "site_down", False)
    copy.at("2027-01-01T18:10:00", site=UP)
    choose(make, "site_down", True)
    assert copy.at("2027-01-01T18:15:00").subjects == ["The site is down"]
    assert entries(make)[-1][1]["outcome"] == "not_sent"


# ── A source misses three nights in a row ────────────────────────────────────

def missing(*days, source="pending_bills", until=20):
    return [night(f"2026-12-{day}", *((source,) if day in days else ())) for day in range(31, until, -1)]


def test_three_nights_in_a_row_is_one_email_until_it_loads_again(make):
    copy = Copy(make, now="2026-12-31T18:00:00", nights=missing(31, 30))
    assert copy.at().box == []
    copy.at(shown=missing(31, 30, 29))
    assert copy.subjects == ["Unpaid bills missed three nights in a row"]
    assert copy.box[0][2].startswith("The site shows the figures we already had for it.")
    later = [night("2027-01-01", "pending_bills"), *missing(31, 30, 29)]
    copy.at("2027-01-01T18:00:00", shown=later)
    assert len(copy.box) == 1
    again = [*(night(f"2027-01-0{day}", "pending_bills") for day in (5, 4, 3)), night("2027-01-02"), *later]
    assert len(copy.at("2027-01-05T18:00:00", shown=again).box) == 2


def test_a_night_that_did_not_start_is_not_a_miss(make):
    shown = [night("2027-01-01", state="not_started", code="github_billing_lock"), *missing(31, 30)]
    assert Copy(make, now="2027-01-01T18:00:00", nights=shown).at().box == []
    shown = [night("2027-01-01", "pending_bills"), night("2026-12-31", state="not_started"), *missing(30, 29)[1:]]
    assert len(Copy(make, now="2027-01-01T18:00:00", nights=shown).at().box) == 1


def test_a_source_that_has_missed_for_longer_than_we_look_back_is_told_once(make):
    always = missing(*range(1, 32), until=3)
    copy = Copy(make, now="2026-12-31T18:00:00", nights=always).at()
    copy.at("2027-02-15T18:00:00", shown=[{**one, "night": one["night"].replace("2026-12", "2027-02")} for one in always])
    assert len(copy.box) == 1


def test_sources_that_fail_together_share_one_email(make):
    shown = [night(f"2026-12-{day}", "pending_bills", "counties_budget", "fiscal_summary") for day in (31, 30, 29)]
    copy = Copy(make, now="2026-12-31T18:00:00", nights=shown).at()
    assert copy.subjects == ["3 sources missed three nights in a row"]
    assert copy.box[0][2].startswith("County budgets, yearly budget totals and unpaid bills.\n\n"
                                     "The site shows the figures we already had for them.")


# ── Posts ────────────────────────────────────────────────────────────────────

def put_posts(db, now="2027-01-01T02:00:00", state="failed"):
    """One post that failed on Facebook, and one that has waited since November."""
    ids = {name: uuid4() for name in ("sent", "waits", "revision", "publication", "target", "account")}
    db.execute(text("SELECT 1"))
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SET session_replication_role = replica"))
    account = SocialAccount(id=ids["account"], platform="facebook", api_product="pages", connection_method="oauth",
                            external_account_id="1", display_name="A page", connection_state="connected")
    db.add_all([SocialPost(id=ids["sent"], title="Who owes the county", content_type="general", editorial_state="approved"),
                SocialPost(id=ids["waits"], title="Where the money went", content_type="general",
                           editorial_state="pending_review", created_at=at("2026-11-01T10:00:00")), account])
    db.flush()
    db.add(SocialPostRevision(id=ids["revision"], post_id=ids["sent"], revision_no=1, document={}, content_hash="a"))
    db.flush()
    db.add(SocialPublication(id=ids["publication"], post_id=ids["sent"], revision_id=ids["revision"],
                             approved_by=uuid4(), approved_at=at(now), approved_hash="a"))
    db.flush()
    db.add(SocialPostTarget(id=ids["target"], publication_id=ids["publication"], account_id=ids["account"],
                            resolved_payload={}, payload_hash="a", capability_version="1", state=state, updated_at=at(now)))
    db.commit()
    return ids


def test_a_post_that_did_not_go_out_and_one_that_waits_are_told_once_each(make):
    with make() as db:
        put_posts(db)
    copy = Copy(make, now="2027-01-01T02:10:00").at().at("2027-01-01T02:15:00")
    assert copy.subjects == ["A post didn’t go out", "A post has waited a week"]
    assert copy.box[0][2].startswith("“Who owes the county” didn’t go out on Facebook.\n\n")
    assert copy.box[1][2].startswith("“Where the money went”\n\nIt is waiting for your check.\n\n")


def test_a_post_we_cant_be_sure_about_is_not_called_failed(make):
    with make() as db:
        put_posts(db, state="outcome_unknown")
    copy = Copy(make, now="2027-01-01T02:10:00").at()
    assert copy.subjects[0] == "We can’t tell if a post went out"
    assert "Look there before you try again." in copy.box[0][2]


def test_an_old_failure_is_not_news(make):
    with make() as db:
        put_posts(db, now="2026-12-20T02:00:00")
    assert Copy(make, now="2027-01-01T02:10:00").at().subjects == ["A post has waited a week"]


# ── The note every morning ───────────────────────────────────────────────────

def test_the_morning_note_goes_out_once_after_seven_where_the_reader_is(make):
    copy = Copy(make, now="2027-01-01T12:59:00")
    assert copy.at().box == []
    copy.at("2027-01-01T13:00:00").at("2027-01-01T13:05:00")
    assert len(copy.box) == 1
    assert len(copy.at("2027-01-02T13:00:00").box) == 2
    assert Copy(make, now="2027-01-03T17:00:00").at().box == []     # 11 am is too late for a morning note


def test_seven_o_clock_moves_with_the_reader(make):
    choose(make, "morning", True, "Africa/Nairobi")
    assert Copy(make, now="2027-01-01T04:00:00").at().subjects == ["Everything loaded last night"]


def test_the_note_gives_github_half_an_hour_to_answer(make):
    unread = [night("2027-01-01", state="not_started", github="unreadable"), *GOOD]
    copy = Copy(make, nights=unread)
    assert copy.at("2027-01-01T13:25:00").box == []
    assert copy.at("2027-01-01T13:30:00").subjects == ["Last night’s load didn’t start"]


def note(nights, website="up", posts=3, new_reports=0):
    return words.morning_note(nights, website=website, posts=posts, new_reports=new_reports, zone=CENTRAL)


def test_the_drawn_note_word_for_word():
    assert note(LOCKED) == {"subject": "Last night’s load didn’t start", "lines": [
        "GitHub locked the account over billing. The site is up and showing Wednesday’s figures.",
        "3 posts are waiting for you."]}


@pytest.mark.parametrize("nights, subject, line", [
    (GOOD, "Everything loaded last night", "Every source was read and every check passed. The site is up and up to date."),
    ([night("2027-01-01", refreshed=False), *GOOD], "Everything loaded last night",
     "Every source was read and every check passed. The site is up."),
    ([night("2027-01-01", checks="failed"), *GOOD], "Everything loaded, but a check failed",
     "Every source was read, but a check found a problem. The site is up."),
    ([night("2027-01-01", "pending_bills", "counties_budget", "fiscal_summary"), *GOOD], "3 of 15 sources didn’t load",
     "County budgets, yearly budget totals and unpaid bills didn’t load. "
     "The site shows the figures we already had for them. The site is up."),
    ([night("2027-01-01", *LEGACY_DOMAINS, state="failed"), *GOOD], "None of the 15 sources loaded last night",
     "The site shows the figures we already had. The site is up."),
    ([night("2027-01-01", *LEGACY_DOMAINS[:3], state="running"), *GOOD], "Last night’s load hasn’t finished yet",
     "12 of 15 sources loaded so far. The site is up."),
])
def test_the_note_on_other_mornings(nights, subject, line):
    assert note(nights) == {"subject": subject, "lines": [line, "3 posts are waiting for you."]}


def test_the_note_says_what_it_cant_tell():
    lines = note(LOCKED, website=None, posts=None)["lines"]
    assert lines == ["GitHub locked the account over billing. We can’t tell right now if the site is up.",
                     "We can’t tell how many posts are waiting for you."]
    assert note(GOOD, website="down", posts=1)["lines"][1] == "1 post is waiting for you."
    assert "The site didn’t open for us just now." in note(GOOD, website="down")["lines"][0]
    assert note(GOOD, posts=0)["lines"][1] == "No posts are waiting for you."


@pytest.mark.parametrize("count, line", [
    (1, "1 new report is waiting for you. Readers don’t see it yet."),
    (2, "2 new reports are waiting for you. Readers don’t see them yet."),
    (None, "We can’t tell if a new report is waiting for you."),
])
def test_the_note_says_after_the_posts_if_a_new_report_waits(count, line):
    assert note(GOOD, new_reports=count)["lines"][1:] == ["3 posts are waiting for you.", line]


def test_the_note_says_nothing_of_new_reports_when_none_waits():
    assert note(GOOD, new_reports=0)["lines"][1:] == ["3 posts are waiting for you."]


def test_figures_from_long_ago_have_a_date_not_a_weekday():
    off = [night(f"2027-01-{day:02d}", state="not_started", code="github_billing_lock") for day in range(9, 0, -1)]
    assert "showing the figures of 30 December." in note([*off, *GOOD])["lines"][0]


def test_every_source_has_a_name_to_say():
    assert set(words.SOURCES) == set(LEGACY_DOMAINS)


# ── Who gets them ────────────────────────────────────────────────────────────

def test_only_admins_with_a_confirmed_address_get_them(monkeypatch):
    import admin_users_provider

    def user(**more):
        uid = str(uuid4())
        return {"id": uid, "email": f"{uid[:4]}@example.invalid", "email_confirmed_at": "2026-01-01T00:00:00Z",
                "created_at": "2026-01-01T00:00:00Z", **more}

    admin, reader, unconfirmed = user(), user(), user(email_confirmed_at=None)
    shut_out = user(banned_until="2099-01-01T00:00:00Z")
    roles = {admin["id"]: ["admin"], reader["id"]: ["citizen"], unconfirmed["id"]: ["admin"], shut_out["id"]: ["admin"]}
    monkeypatch.setattr(admin_users_provider, "list_users", lambda **_: {"users": [admin, reader, unconfirmed, shut_out]})
    monkeypatch.setattr(admin_users_provider, "get_profiles", lambda ids: [{"id": uid, "roles": roles[uid]} for uid in ids])
    assert admin_alerts.admin_addresses() == [admin["email"]]


# ── The page ─────────────────────────────────────────────────────────────────

@pytest.fixture
def site(make, monkeypatch):
    real = supabase_auth._decode_supabase_jwt
    monkeypatch.setattr(supabase_auth, "_decode_supabase_jwt",
                        lambda token: {"sub": token} if token in {"admin", "reader"} else real(token))
    monkeypatch.setattr(supabase_auth, "_fetch_roles",
                        lambda uid: ("nobody@example.invalid", ["admin"] if uid == "admin" else ["user"]))

    def session():
        with make() as db:
            yield db

    app = FastAPI()
    app.include_router(admin_site.router)
    app.dependency_overrides[get_db] = session
    return TestClient(app, raise_server_exceptions=False)


ALERTS = "/api/v1/admin/alerts"


def bearer(who):
    return {"Authorization": f"Bearer {who}"}


def test_who_may_read_and_change_them(site, make):
    for headers, expected in ((None, 401), (bearer("x"), 401), (bearer("reader"), 403), (bearer("admin"), 200)):
        assert site.get(ALERTS, headers=headers).status_code == expected
        assert site.patch(ALERTS, headers=headers, json={"choice": "morning", "on": False}).status_code == expected
    assert len(entries(make, "alerts.settings")) == 1


def test_everything_is_ticked_until_somebody_unticks_it(site):
    answer = site.get(ALERTS, headers=bearer("admin")).json()
    assert answer["choices"] == {name: True for name in
                                 ("load_not_started", "site_down", "three_nights", "post_not_out", "mistake_reported", "post_waiting", "morning")}
    assert answer["time_zone"] == "America/Chicago" and answer["off"] is None
    # This database has no table for new reports, and that is never told as "none".
    assert answer["note"]["lines"][-2:] == ["No posts are waiting for you.", "We can’t tell if a new report is waiting for you."]


def test_one_change_is_saved_at_once_and_written_in_the_history(site, make):
    sent = {"choice": "three_nights", "on": False, "time_zone": "Africa/Nairobi"}
    answer = site.patch(ALERTS, headers=bearer("admin"), json=sent).json()
    assert answer["choices"]["three_nights"] is False and answer["choices"]["site_down"] is True
    assert answer["time_zone"] == "Africa/Nairobi"
    site.patch(ALERTS, headers=bearer("admin"), json={"choice": "morning", "on": False})
    again = site.get(ALERTS, headers=bearer("admin")).json()
    assert [name for name, on in again["choices"].items() if not on] == ["three_nights", "morning"]
    assert again["time_zone"] == "Africa/Nairobi"
    key, payload = entries(make, "alerts.settings")[0]
    assert key == payload["changed"] == "three_nights" and payload["three_nights"] is False


@pytest.mark.parametrize("sent", [{"choice": "a_mistake", "on": True}, {"choice": "morning", "on": "no"}, {"choice": "morning"},
                                  {"choice": "morning", "on": True, "to": "somebody@example.invalid"}])
def test_it_takes_nothing_else(site, make, sent):
    assert site.patch(ALERTS, headers=bearer("admin"), json=sent).status_code == 422
    assert entries(make, "alerts.settings") == []


@pytest.mark.parametrize("zone", ["Mars/Base", "../../etc/passwd", "", "America"])
def test_a_time_zone_that_is_not_one_is_left_alone(site, zone):
    answer = site.patch(ALERTS, headers=bearer("admin"), json={"choice": "morning", "on": True, "time_zone": zone})
    assert answer.status_code == 200 and answer.json()["time_zone"] == "America/Chicago"


def test_two_admins_ticking_at_once_both_keep_their_change(make):
    names = ("site_down", "three_nights", "post_waiting", "morning")
    threads = [threading.Thread(target=choose, args=(make, name, False)) for name in names]
    [thread.start() for thread in threads]
    [thread.join(40) for thread in threads]
    with make() as db:
        assert [name for name, on in admin_alerts.read_choices(db).items() if on is False] == list(names)


def test_the_page_says_when_emails_are_off(site, monkeypatch):
    monkeypatch.setenv("ADMIN_ALERTS_ENABLED", "false")
    assert site.get(ALERTS, headers=bearer("admin")).json()["off"] == "switched_off"


# ── A source somebody switched off ───────────────────────────────────────────

def switched_off(one, source="pending_bills"):
    """The same night, with one source switched off: it isn't in the count, and nobody missed it."""
    rows = [dict(row, state="switched_off", reason={"code": "switched_off", "text": "You switched it off."})
            if row["source"] == source else row for row in one["sources"]]
    return dict(one, sources=rows, sources_total=sum(row["state"] != "switched_off" for row in rows),
                sources_loaded=sum(row["state"] == "loaded" for row in rows))


OFF = [switched_off(night(f"2026-12-{day}")) for day in (31, 30, 29, 28, 27, 26, 25)]


def test_a_source_that_is_off_for_a_week_sends_nothing(make):
    assert Copy(make, now="2026-12-31T18:00:00", nights=OFF).at().box == []
    # Nor when it had been missing before somebody switched it off.
    before = [night(f"2026-12-{day}", "pending_bills") for day in (24, 23, 22)]
    assert Copy(make, now="2026-12-31T18:00:00", nights=[*OFF, *before]).at().box == []


def test_a_night_it_was_off_says_nothing_either_way(make):
    """Off and on again: two misses, a night off, and a miss are three in a row, and two are not."""
    off = switched_off(night("2026-12-30"))
    two = [night("2026-12-31", "pending_bills"), off, night("2026-12-29", "pending_bills"), night("2026-12-28")]
    copy = Copy(make, now="2026-12-31T18:00:00", nights=two)
    assert copy.at().box == []
    three = [night("2026-12-31", "pending_bills"), off, *(night(f"2026-12-{day}", "pending_bills") for day in (29, 28)),
             night("2026-12-27")]
    assert copy.at(shown=three).subjects == ["Unpaid bills missed three nights in a row"]
    # The first night it missed is found right across the skip, so the next night isn't told again.
    assert len(copy.at("2027-01-01T18:00:00", shown=[night("2027-01-01", "pending_bills"), *three]).box) == 1


def test_loading_again_after_it_was_off_ends_the_misses(make):
    shown = [night("2026-12-31", "pending_bills"), night("2026-12-30"), switched_off(night("2026-12-29")),
             *(night(f"2026-12-{day}", "pending_bills") for day in (28, 27))]
    assert Copy(make, now="2026-12-31T18:00:00", nights=shown).at().box == []


def test_one_off_and_one_failed_is_one_miss():
    shown = switched_off(night("2026-12-31", "population"))
    assert note([shown])["subject"] == "1 of 14 sources didn’t load"


def test_the_note_never_says_a_switched_off_source_did_not_load():
    partly = switched_off(night("2026-12-31", "population"))
    lines = note([partly])["lines"]
    assert lines[0].startswith("Population didn’t load. The site shows the figures we already had for it.")
    assert "npaid bills" not in lines[0]


def test_the_note_does_not_say_every_source_was_read_when_one_is_off():
    assert note([switched_off(GOOD[0])])["lines"][0].startswith("Every source that is switched on was read and every check passed.")


def test_the_morning_email_says_all_is_well_with_one_off_and_the_rest_loaded():
    assert note([switched_off(GOOD[0])])["subject"] == "Everything loaded last night"
