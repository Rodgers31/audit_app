"""Is the site OK? Every line is something this server just read, never assumed.

Nothing here makes a page wait for an outside site. Each answer is kept with the
time it was read, a page that finds it old has it read again in the background,
and a part that could not be read is ``None`` or "unknown", never "up" and never 0.

Three parts need a login that only the owner can give:

* ``SENTRY_READ_TOKEN`` (``event:read``) for the error log;
* ``VERCEL_READ_TOKEN`` for visitors and for when the live version went up.

Without it that part says "not_connected".
"""
from __future__ import annotations

import logging
import os
import threading
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Optional

import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from models import Audit, Entity, EntityType, Loan, NewsletterSubscriber
from services.admin_waiting import _github
from services.github_runs import GitHubRuns, Unreadable, github_runs, parse_time, public_get
from services.nights import LATE_AFTER, read_nights
from social.models import SocialAccount, SocialControls, SocialPostTarget, SocialPublication

logger = logging.getLogger(__name__)

ADDRESSES = {"auditgava.com": "https://www.auditgava.com/", "auditgava.org": "https://auditgava.org/"}
SENTRY_ISSUES = "https://sentry.io/api/0/organizations/audit-gava/issues/"
VERCEL = "https://api.vercel.com"
#: Which project to read. Vercel shows both in its own addresses: they open nothing by themselves.
VERCEL_PROJECT = {"projectId": "prj_8DRNgYWVnpZbigeNI0wDd2uMicSB", "teamId": "team_w5WdISLIQDy7oenQZAZ5rvtN"}
#: Where a post can go today. One that isn't connected yet is simply off.
PLATFORMS = ("facebook", "instagram")
#: A post on its way: every state a publication can still move out of by itself or by a person's choice.
STILL_TO_GO = ("ready", "queued", "claimed", "dispatching", "processing", "retry_wait", "reconciling")


def iso(value: Optional[datetime]) -> Optional[str]:
    return value.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z") if value else None


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Kept:
    """One answer from outside, read in the background and kept with its time."""

    def __init__(self, name: str, read: Callable[[], Any], every: timedelta,
                 at_most: timedelta = timedelta(seconds=10), now: Callable[[], datetime] = utc_now):
        self._name, self._read, self._every, self._at_most, self._now = name, read, every, at_most, now
        self._lock = threading.Lock()
        self._tried_at: Optional[datetime] = None
        self.reading = False
        self.answer: Any = None
        self.read_at: Optional[datetime] = None
        self.failed = False

    def refresh_soon(self, *, again: bool = False) -> None:
        """Read it in the background if it is old. ``again`` is the button, which still can't ask all the time."""
        if self._claim(self._at_most if again else self._every):
            threading.Thread(target=self._refresh, name=f"admin-{self._name}", daemon=True).start()

    def refresh(self) -> Any:
        """Read it now, on this thread."""
        if self._claim(timedelta(0)):
            self._refresh()
        return self.answer

    def _claim(self, wait: timedelta) -> bool:
        with self._lock:
            now = self._now()
            if self.reading or (self._tried_at is not None and now - self._tried_at < wait):
                return False
            self.reading, self._tried_at = True, now
            return True

    def _refresh(self) -> None:
        try:
            answer = self._read()
            self.answer, self.read_at, self.failed = answer, self._now(), False
        except Exception as error:  # what was read before stays, with its time
            logger.warning("The admin could not read %s: %s", self._name, type(error).__name__)
            self.failed = True
        finally:
            with self._lock:
                self.reading = False


# ── The website ──────────────────────────────────────────────────────────────

def _opens(url: str, get: Callable[..., httpx.Response]) -> str:
    """Does a reader get a page here? "unknown" when it is us who were turned away, not the site that is down."""
    try:
        answer = get(url, timeout=10, follow_redirects=True, headers={"User-Agent": "AuditGava-site-check"})
    except httpx.HTTPError:
        return "down"
    if answer.status_code == 200:
        return "up"
    if answer.headers.get("x-vercel-mitigated") or answer.status_code in (401, 403, 429):
        return "unknown"
    return "down"


def read_website(get: Callable[..., httpx.Response] = httpx.get) -> dict:
    """Open both addresses, as a reader would."""
    found = {address: _opens(url, get) for address, url in ADDRESSES.items()}
    states = set(found.values())
    state = "down" if "down" in states else "up" if states == {"up"} else "unknown"
    return {"state": state, "addresses": [{"address": address, "state": at} for address, at in found.items()]}


# ── What waits on GitHub ─────────────────────────────────────────────────────

def read_updates(get: Callable[[str], tuple[Any, Optional[int]]] = public_get) -> int:
    """How many updates are ready: open pull requests from a ``release/`` branch."""
    rows, _ = get("/pulls?state=open&per_page=100")
    if not isinstance(rows, list):
        raise Unreadable("pulls")
    heads = [row.get("head") for row in rows if isinstance(row, dict)]
    return sum(str(head.get("ref")).startswith("release/") for head in heads if isinstance(head, dict))


# ── The parts that need a login ──────────────────────────────────────────────

def _login(name: str) -> str:
    return os.getenv(name, "").strip()


def _private_get(url: str, token: str, params: dict) -> Any:
    answer = httpx.get(url, params=params, timeout=10, follow_redirects=False,
                       headers={"Authorization": f"Bearer {token}", "Accept": "application/json"})
    if answer.status_code != 200:
        raise Unreadable(f"HTTP {answer.status_code}")
    return answer.json()


def read_errors(get: Callable[..., Any] = _private_get, now: Callable[[], datetime] = utc_now) -> dict:
    """Problems first seen in the last day, on the site or on this server."""
    rows = get(SENTRY_ISSUES, _login("SENTRY_READ_TOKEN"), {
        "query": "is:unresolved firstSeen:-24h", "environment": "production", "project": "-1",
        "statsPeriod": "24h", "sort": "new", "limit": "100"})
    if not isinstance(rows, list):
        raise Unreadable("issues")
    since = now() - timedelta(hours=24)
    new = [row for row in rows if isinstance(row, dict) and (parse_time(row.get("firstSeen")) or since) >= since]
    return {"new": len(new), "more": len(rows) >= 100}


def read_visitors(get: Callable[..., Any] = _private_get) -> str:
    """Does Vercel see a sudden jump from robots right now?"""
    body = get(f"{VERCEL}/v1/security/firewall/attack-status", _login("VERCEL_READ_TOKEN"), VERCEL_PROJECT)
    jumps = body.get("anomalies") if isinstance(body, dict) else None
    if not isinstance(jumps, list):
        raise Unreadable("anomalies")
    return "jump" if any(isinstance(jump, dict) and not jump.get("endTime") for jump in jumps) else "normal"


def read_version(get: Callable[..., Any] = _private_get) -> str:
    """When readers started to get the version they get now."""
    body = get(f"{VERCEL}/v7/deployments", _login("VERCEL_READ_TOKEN"),
               {**VERCEL_PROJECT, "target": "production", "state": "READY", "limit": "20"})
    rows = body.get("deployments") if isinstance(body, dict) else None
    if not isinstance(rows, list):
        raise Unreadable("deployments")
    times = [row.get("aliasAssigned") for row in rows if isinstance(row, dict) and row.get("readySubstate") == "PROMOTED"]
    # ``true`` is also a number to Python, and means "yes, but not when".
    times = [moment for moment in times if type(moment) in (int, float)]
    if not times:
        raise Unreadable("promoted")
    return iso(datetime.fromtimestamp(max(times) / 1000, timezone.utc))


class Outside:
    """Everything that is read from outside, once for the whole server."""

    def __init__(self, **given: Kept):
        minute, ten = timedelta(seconds=60), timedelta(minutes=10)
        self.website = given.get("website") or Kept("website", read_website, minute)
        # GitHub counts calls by internet address, so the button doesn't hurry this one.
        self.updates = given.get("updates") or Kept("updates", read_updates, ten, at_most=ten)
        self.errors = given.get("errors") or Kept("errors", read_errors, minute * 5)
        self.visitors = given.get("visitors") or Kept("visitors", read_visitors, minute * 5)
        self.version = given.get("version") or Kept("version", read_version, minute * 5)

    def parts(self) -> list[Kept]:
        parts = [self.website, self.updates]
        if _login("SENTRY_READ_TOKEN"):
            parts.append(self.errors)
        if _login("VERCEL_READ_TOKEN"):
            parts += [self.visitors, self.version]
        return parts


#: One reader for the whole server.
outside = Outside()


# ── What our own database says ───────────────────────────────────────────────

def _database(db: Session) -> dict:
    return {
        "state": "up",
        "findings": db.query(func.count(Audit.id)).scalar(),
        "counties": db.query(func.count(Entity.id)).filter(Entity.type == EntityType.COUNTY).scalar(),
        "loans": db.query(func.count(Loan.id)).scalar(),
    }


def _posts(db: Session) -> dict:
    """Scheduled: approved and still to go out somewhere. Posted: it is out in at least one place."""
    def publications(*states: str) -> Any:
        return (db.query(func.count(func.distinct(SocialPublication.post_id)))
                .join(SocialPostTarget, SocialPostTarget.publication_id == SocialPublication.id)
                .filter(SocialPostTarget.state.in_(states)))

    controls = db.get(SocialControls, 1)
    rows = db.execute(select(SocialAccount.platform, SocialAccount.publishing_enabled)
                      .where(SocialAccount.connection_state == "connected")).all()

    def on(platform: str) -> bool:
        if controls is None or controls.publishing_enabled is not True:
            return False
        each = controls.platform_controls if isinstance(controls.platform_controls, dict) else {}
        own = each.get(platform)
        paused = isinstance(own, dict) and own.get("publishing_enabled") is False
        return not paused and any(row.platform == platform and row.publishing_enabled for row in rows)

    connected = sorted({row.platform for row in rows} - set(PLATFORMS))
    return {
        "scheduled": publications(*STILL_TO_GO).filter(
            SocialPublication.revoked_at.is_(None), SocialPublication.cancel_requested_at.is_(None)).scalar(),
        "posted": publications("published").scalar(),
        "platforms": [{"platform": platform, "on": on(platform)} for platform in (*PLATFORMS, *connected)],
    }


def _readers(db: Session) -> dict:
    """Everybody who ever signed up, and who of them can be written to."""
    still = NewsletterSubscriber.unsubscribed_at.is_(None)
    return {
        "sign_ups": db.query(func.count(NewsletterSubscriber.id)).scalar(),
        "confirmed": db.query(func.count(NewsletterSubscriber.id))
        .filter(NewsletterSubscriber.confirmed.is_(True), still).scalar(),
        # Nothing in this code sends a newsletter, so none has gone out.
        "newsletters_sent": 0,
    }


def _github_part(db: Session, github: GitHubRuns, now: datetime) -> dict:
    """Is GitHub working for us, and did it start the last load on time?"""
    told = _github(github, now)
    last = next((night for night in read_nights(db, 2, now=now, github=github)["nights"] if night["state"] != "due"), None)
    started = parse_time(last["started_at"]) if last else None
    load = None
    if last and last["state"] == "not_started":
        load = "not_started"
    elif started:
        load = "on_time" if started - parse_time(last["due_at"]) <= LATE_AFTER else "late"
    return {"state": told["state"], "asked_at": told["asked_at"], "last_load": load}


def read_health(db: Session, *, again: bool = False, out: Outside = outside, github: GitHubRuns = github_runs,
                now: Optional[datetime] = None) -> dict:
    now = now or utc_now()
    for kept in out.parts():
        kept.refresh_soon(again=again)

    def part(name: str, read: Callable[..., dict], *given: Any) -> Optional[dict]:
        try:
            return read(db, *given)
        except Exception as error:
            logger.warning("The admin's health page could not read %s: %s", name, type(error).__name__)
            try:
                db.rollback()
            except Exception:
                pass  # the database is what is down
            return None

    def told(kept: Kept, token: str, name: str) -> dict:
        if not _login(token):
            return {"state": "not_connected", name: None}
        known = kept.answer is not None and not kept.failed
        return {"state": "ok" if known else "unknown", name: kept.answer if known else None}

    website = out.website.answer if not out.website.failed else None
    return {
        "checked_at": iso(out.website.read_at),
        # Something is being read right now: ask again in a moment.
        "checking": any(kept.reading for kept in (out.website, out.errors, out.visitors, out.version)) or website is None,
        "website": website or {"state": "unknown", "addresses": []},
        "server": {"state": "up"},
        "database": part("the database", _database) or {"state": "down", "findings": None, "counties": None, "loans": None},
        "github": part("GitHub's nights", _github_part, github, now),
        "errors": told(out.errors, "SENTRY_READ_TOKEN", "found"),
        "visitors": told(out.visitors, "VERCEL_READ_TOKEN", "now"),
        "version": {**told(out.version, "VERCEL_READ_TOKEN", "since"),
                    "updates_waiting": out.updates.answer, "updates_asked_at": iso(out.updates.read_at)},
        "posts": part("the posts", _posts),
        "readers": part("the readers", _readers),
    }
