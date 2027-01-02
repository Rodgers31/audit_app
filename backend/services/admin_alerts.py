"""The emails to the admins: one for each thing that goes wrong, and a note every morning.

Nothing goes out unless ``ADMIN_ALERTS_ENABLED=true`` and the email settings are there.

**Never twice.** What was sent is written in the admin history, and the entry comes
first: one copy of the server at a time takes the database's lock, looks for the
entry, writes it and commits. Only then does it send. So a restart, or two copies
side by side, can lose an email but can't repeat one. When the email server took
it, a second entry says so. An entry without that second one means we don't know
if it arrived, and it is never tried again.

If this server is down it can't write to anybody. The website's own five-minute
check (``frontend/app/api/cron/server-watch``) is for that.
"""
from __future__ import annotations

import logging
import os
import threading
from datetime import datetime, time, timedelta, timezone
from typing import Any, Callable, Iterable, Optional
from zoneinfo import ZoneInfo

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from models import AdminAuditLog
from routers.corrections import corrections_enabled
from services import admin_alert_words as words
from services.admin_health import outside, read_website, utc_now
from services.admin_waiting import read_waiting
from services.correction_targets import page_title
from services.corrections import corrections, tables_ready
from services.email_service import _smtp_configured, send_transactional_email
from services.nights import LATE_AFTER, read_nights
from social.models import SocialAccount, SocialPost, SocialPostTarget, SocialPublication
from utils.audit_policy import ALERT_CHOICES, safe_audit_payload

logger = logging.getLogger(__name__)

EVERY = timedelta(minutes=5)
SETTINGS, SENT = "alerts.settings", "alerts.sent"
#: Who the history names for what nobody clicked.
OURSELVES = "auditgava"
#: Any number will do, as long as every copy of the server uses the same one and nothing else does.
LOCK = 1344_0700_2027

MORNING_FROM, MORNING_UNTIL = time(7, 0), time(11, 0)
#: GitHub's answer may still be on its way. After this the note goes out without it.
MORNING_WAITS_UNTIL = time(7, 30)
#: A load that didn't start is news this long after it was due. Later, the morning note says it.
STILL_NEWS = timedelta(hours=6)
#: With no answer from GitHub we wait longer, because then only our own records say it didn't start.
SURE_WITHOUT_GITHUB = timedelta(minutes=90)
IN_A_ROW = 3
LOOK_BACK = 31
WEEK = timedelta(days=7)
POST_IS_NEWS = timedelta(days=2)
MISTAKE_IS_NEWS = timedelta(days=2)


# ── On or off ────────────────────────────────────────────────────────────────

def why_off() -> Optional[str]:
    """Why no email can go out, or nothing when they can."""
    if os.getenv("ADMIN_ALERTS_ENABLED", "").strip().lower() != "true":
        return "switched_off"
    return None if _smtp_configured() else "no_email"


def _zone(name: Any) -> Optional[str]:
    try:
        return ZoneInfo(name).key if isinstance(name, str) and name else None
    except (KeyError, ValueError, OSError):  # not a place on the list
        return None


def first_zone() -> str:
    return _zone(os.getenv("ADMIN_TIMEZONE", "").strip()) or "America/Chicago"


# ── The history holds the choices and what was sent ──────────────────────────

def _one_at_a_time(db: Session) -> None:
    """Wait for any other copy. It holds until this step commits or rolls back."""
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(:lock)"), {"lock": LOCK})
    else:
        db.execute(text("BEGIN IMMEDIATE"))


def _write(db: Session, action: str, payload: dict, *, key: Optional[str] = None,
           actor_id: str = OURSELVES, actor_email: Optional[str] = None) -> None:
    db.add(AdminAuditLog(actor_id=actor_id, actor_email=actor_email, action=action, target_type="alert",
                         target_id=key, payload=safe_audit_payload(action, payload)))


def read_choices(db: Session) -> dict:
    """What the owner ticked: the newest entry. Before the first one, everything is ticked."""
    kept = db.execute(select(AdminAuditLog.payload).where(AdminAuditLog.action == SETTINGS)
                      .order_by(AdminAuditLog.id.desc()).limit(1)).scalar()
    kept = kept if isinstance(kept, dict) else {}
    return {**{choice: kept.get(choice) is not False for choice in ALERT_CHOICES},
            "time_zone": _zone(kept.get("time_zone")) or first_zone()}


def save_choice(db: Session, *, actor: Any, choice: str, on: bool, time_zone: Optional[str]) -> dict:
    """Change one box. Two admins ticking at once both keep their change."""
    _one_at_a_time(db)
    new = {**read_choices(db), choice: on}
    if zone := _zone(time_zone):
        new["time_zone"] = zone
    _write(db, SETTINGS, {**new, "changed": choice}, key=choice, actor_id=actor.id, actor_email=actor.email)
    db.commit()
    return new


def _told(db: Session, *events: str) -> list[AdminAuditLog]:
    """What was written about, newest first. The entries that only say an email arrived are left out."""
    rows = db.execute(select(AdminAuditLog).where(AdminAuditLog.action == SENT)
                      .order_by(AdminAuditLog.id.desc())).scalars()
    return [row for row in rows if isinstance(row.payload, dict) and row.payload.get("event") in events
            and row.payload.get("outcome") != "sent"]


def _items(rows: Iterable[AdminAuditLog]) -> set[str]:
    return {item for row in rows for item in row.payload.get("items") or []}


# ── Who gets them ────────────────────────────────────────────────────────────

def admin_addresses() -> list[str]:
    """Every admin's own confirmed address. Raises when the list can't be read, so nothing is marked as sent."""
    from routers.admin_users import _all_users, _parse_iso, _profile_map

    users = _all_users()
    profiles = _profile_map([user["id"] for user in users])

    def gets_them(user: dict) -> bool:
        banned = _parse_iso(user.get("banned_until"))
        return bool(user.get("email") and user.get("email_confirmed_at") and not (banned and banned > utc_now())
                    and "admin" in profiles.get(user["id"], {}).get("roles", []))

    return sorted({user["email"] for user in users if gets_them(user)})


# ── What to say ──────────────────────────────────────────────────────────────

def _what_waits(db: Session) -> dict:
    """The counts of the morning note, the same ones as on Today. ``None`` when one can't be told."""
    waiting = read_waiting(db)
    return {name: part and part["count"] for name, part in (("posts", waiting["posts_to_check"]), ("new_reports", waiting["new_reports"]))}


def morning_note(db: Session, *, website: Optional[str], zone: ZoneInfo, now: Optional[datetime] = None) -> dict:
    waits = _what_waits(db)
    return words.morning_note(read_nights(db, 14, now=now)["nights"], website=website, zone=zone, **waits)


class Alerts:
    """Looks around once every five minutes, and writes about what is new."""

    def __init__(self, make: Optional[Callable[[], Session]] = None, *, now: Callable[[], datetime] = utc_now,
                 people: Callable[[], list[str]] = admin_addresses,
                 send: Callable[[str, str, str], bool] = send_transactional_email,
                 website: Callable[[], dict] = read_website,
                 nights: Callable[..., dict] = read_nights):
        self._make, self._now, self._people, self._send = make, now, people, send
        self._website, self._nights = website, nights
        self._down_in_a_row = 0

    def _session(self) -> Session:
        if self._make is None:
            from database import SessionLocal
            return SessionLocal()
        return self._make()

    def look(self) -> None:
        """One round. What fails here waits for the next one, and doesn't stop the rest."""
        if why_off():
            return
        now = self._now()
        with self._session() as db:
            choices = read_choices(db)
            nights = self._nights(db, LOOK_BACK, now=now)["nights"]
        zone = ZoneInfo(choices["time_zone"])
        website = self._website()
        for part in (self._site, self._load, self._three_nights, self._posts_not_out, self._mistakes,
                     self._posts_waiting, self._morning):
            try:
                part(choices, nights, website, zone, now)
            except Exception as error:
                logger.error("An alert could not be worked out (%s): %s", part.__name__.strip("_"), type(error).__name__)

    def _tell(self, event: str, key: str, new: Callable[[Session], list[str]], note: Callable[[list[str]], dict],
              *, quiet: bool = False) -> bool:
        """Write the entry, then send. ``new`` says what nobody was told yet, and is asked again under the lock."""
        with self._session() as db:
            if not new(db):
                return False
        people = [] if quiet else self._people()
        if not people and not quiet:
            logger.error("No admin has an address to write to.")
            return False
        with self._session() as db:
            _one_at_a_time(db)
            items = new(db)
            if not items:
                db.rollback()
                return False
            words_to_send = None if quiet else note(items)
            _write(db, SENT, {"event": event, "outcome": "not_sent" if quiet else "sending", "items": items}, key=key)
            db.commit()
        if quiet:
            return False
        reached = sum([self._send(person, words_to_send["subject"], words.body(words_to_send)) is True for person in people])
        if reached:
            with self._session() as db:
                _write(db, SENT, {"event": event, "outcome": "sent", "people": len(people), "reached": reached}, key=key)
                db.commit()
        return True

    def _tell_once(self, event: str, key: str, note: dict) -> bool:
        return self._tell(event, key, lambda db: [] if key in _items(_told(db, event)) else [key], lambda _: note)

    # Each of these is one line on the Alerts page.

    def _site(self, choices: dict, nights: list, website: dict, zone: ZoneInfo, now: datetime) -> None:
        self._down_in_a_row = self._down_in_a_row + 1 if website["state"] == "down" else 0
        at, on = now.strftime("%Y-%m-%dT%H:%MZ"), choices["site_down"]

        def last_said(db: Session) -> Optional[str]:
            return next((row.payload["event"] for row in _told(db, "site_down", "site_back")), None)

        if self._down_in_a_row >= 2 and on:
            self._tell("site_down", f"site-down:{at}", lambda db: [] if last_said(db) == "site_down" else [at],
                       lambda _: words.site_down(website, now, zone))
        elif website["state"] == "up":
            # With the box unticked nobody is told, but it is written down, or a later tick would send old news.
            self._tell("site_back", f"site-back:{at}", lambda db: [at] if last_said(db) == "site_down" else [],
                       lambda _: words.site_back(now, zone), quiet=not on)

    def _load(self, choices: dict, nights: list, website: dict, zone: ZoneInfo, now: datetime) -> None:
        night = nights[0]
        late = now - words.moment(night["due_at"])
        sure = LATE_AFTER if night["github"] == "ok" else SURE_WITHOUT_GITHUB
        if choices["load_not_started"] and night["state"] == "not_started" and sure <= late < STILL_NEWS:
            self._tell_once("load_not_started", f"load-not-started:{night['night']}",
                            words.load_not_started(night, nights[1:], website=website["state"], zone=zone))

    def _three_nights(self, choices: dict, nights: list, website: dict, zone: ZoneInfo, now: datetime) -> None:
        # A night that never began, or isn't over, says nothing about a source.
        over = [night for night in nights if night["state"] in ("loaded", "partly", "failed")]
        if not choices["three_nights"] or len(over) < IN_A_ROW:
            return
        came = [(night["night"], {row["source"]: row["state"] for row in night["sources"]}) for night in over]
        since: dict[str, str] = {}  # the source, and the first night of the nights it has missed
        for source, newest in came[0][1].items():
            if newest == "switched_off":
                continue
            # A night it was switched off says nothing about it, like a night that never began.
            read = [(date, states.get(source)) for date, states in came if states.get(source) != "switched_off"]
            missed = next((i for i, (_, state) in enumerate(read) if state == "loaded"), len(read))
            if missed >= IN_A_ROW:
                since[source] = read[missed - 1][0] if missed < len(read) else ""

        def new(db: Session) -> list[str]:
            told = [item.rpartition(":") for item in _items(_told(db, "three_nights"))]
            return [f"{source}:{over[0]['night']}" for source, first in sorted(since.items())
                    if not any(name == source and night >= first for name, _, night in told)]

        self._tell("three_nights", f"three-nights:{over[0]['night']}", new,
                   lambda items: words.three_nights([item.rpartition(":")[0] for item in items]))

    def _posts_not_out(self, choices: dict, nights: list, website: dict, zone: ZoneInfo, now: datetime) -> None:
        if not choices["post_not_out"]:
            return
        with self._session() as db:
            rows = db.execute(
                select(SocialPublication.id, SocialPostTarget.id.label("target"), SocialPostTarget.state,
                       SocialAccount.platform, SocialPost.title)
                .join(SocialPostTarget, SocialPostTarget.publication_id == SocialPublication.id)
                .join(SocialAccount, SocialAccount.id == SocialPostTarget.account_id)
                .join(SocialPost, SocialPost.id == SocialPublication.post_id)
                .where(SocialPostTarget.state.in_(("failed", "blocked", "outcome_unknown")),
                       SocialPublication.revoked_at.is_(None), SocialPublication.cancel_requested_at.is_(None),
                       SocialPostTarget.updated_at >= now - POST_IS_NEWS)
                .order_by(SocialPostTarget.updated_at)).all()
        for publication in dict.fromkeys(row.id for row in rows):
            mine = {str(row.target): row for row in rows if row.id == publication}

            def note(items: list[str], mine: dict = mine) -> dict:
                places = [mine[item] for item in items]
                return words.post_not_out(places[0].title, [row.platform for row in places if row.state != "outcome_unknown"],
                                          [row.platform for row in places if row.state == "outcome_unknown"])

            self._tell("post_not_out", f"post:{publication}", self._untold("post_not_out", mine), note)

    def _mistakes(self, choices: dict, nights: list, website: dict, zone: ZoneInfo, now: datetime) -> None:
        """Names the page, and nothing the reader wrote or said about themselves."""
        if not choices["mistake_reported"] or not corrections_enabled():
            return
        with self._session() as db:
            if not tables_ready(db):
                return
            pages = dict(db.execute(
                select(corrections.c.id, corrections.c.page)
                .where(corrections.c.done_at.is_(None), corrections.c.received_at >= now - MISTAKE_IS_NEWS)
                .order_by(corrections.c.received_at).limit(200)).all())
            titles = {page: page_title(db, page) for page in set(pages.values())}
        self._tell("mistake_reported", f"mistakes:{now:%Y-%m-%dT%H:%MZ}", self._untold("mistake_reported", pages),
                   lambda items: words.mistake_reported([titles[pages[item]] for item in items]))

    def _posts_waiting(self, choices: dict, nights: list, website: dict, zone: ZoneInfo, now: datetime) -> None:
        if not choices["post_waiting"]:
            return
        with self._session() as db:
            titles = {str(row.id): row.title for row in db.execute(
                select(SocialPost.id, SocialPost.title)
                .where(SocialPost.editorial_state == "pending_review", SocialPost.archived_at.is_(None),
                       SocialPost.created_at <= now - WEEK)
                .order_by(SocialPost.created_at).limit(200)).all()}
        self._tell("post_waiting", f"post-waiting:{now:%Y-%m-%dT%H:%MZ}", self._untold("post_waiting", titles),
                   lambda items: words.post_waiting([titles[item] for item in items]))

    def _morning(self, choices: dict, nights: list, website: dict, zone: ZoneInfo, now: datetime) -> None:
        there = now.astimezone(zone)
        if not choices["morning"] or not MORNING_FROM <= there.time() < MORNING_UNTIL:
            return
        if nights[0]["github"] != "ok" and there.time() < MORNING_WAITS_UNTIL:
            return
        with self._session() as db:
            waits = _what_waits(db)
        self._tell_once("morning", f"morning:{there.date().isoformat()}",
                        words.morning_note(nights, website=website["state"], zone=zone, **waits))

    @staticmethod
    def _untold(event: str, now_true: dict) -> Callable[[Session], list[str]]:
        def new(db: Session) -> list[str]:
            told = _items(_told(db, event))
            return [item for item in now_true if item not in told]

        return new


# ── For the page ─────────────────────────────────────────────────────────────

def for_the_page(db: Session) -> dict:
    """The choices, whether emails can go out, and the morning note as it would read now."""
    choices = read_choices(db)
    outside.website.refresh_soon()
    website = outside.website.answer
    try:
        note = morning_note(db, website=website and website["state"], zone=ZoneInfo(choices["time_zone"]))
    except Exception as error:
        logger.warning("The morning note could not be shown: %s", type(error).__name__)
        db.rollback()
        note = None
    time_zone = choices.pop("time_zone")
    return {"choices": choices, "time_zone": time_zone, "off": why_off(), "note": note}


def working(db: Session) -> dict:
    """Which emails really would go out today, for the health page's own sentence."""
    choices = read_choices(db)
    on = why_off() is None
    return {"site_down": on and choices["site_down"], "load_not_started": on and choices["load_not_started"]}


# ── Started and stopped with the server ──────────────────────────────────────

_stopped = threading.Event()
_thread: Optional[threading.Thread] = None


def _run(alerts: Alerts, stopped: threading.Event, first_wait: float) -> None:
    wait = first_wait
    while not stopped.wait(wait):
        try:
            alerts.look()
        except Exception as error:
            logger.error("The alerts could not look around: %s", type(error).__name__)
        wait = EVERY.total_seconds()


async def start() -> None:
    """Begin, unless the emails are off. A thread of its own, so no reader ever waits for it."""
    global _stopped, _thread
    if why_off() or (_thread is not None and _thread.is_alive() and not _stopped.is_set()):
        return
    _stopped = threading.Event()
    _thread = threading.Thread(target=_run, args=(Alerts(), _stopped, 60), name="admin-alerts", daemon=True)
    _thread.start()


async def stop() -> None:
    _stopped.set()
