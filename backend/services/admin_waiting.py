"""What waits for the owner. Each part is read on its own, so one that fails is
``None`` and the rest still answers. ``None`` is never shown as 0.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Callable, Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from routers.corrections import corrections_enabled
from services.corrections import corrections
from services.github_runs import GitHubRuns, github_runs
from services.new_reports import how_many_wait
from services.nights import due_at, last_due
from services.publication_gate import count_findings_to_decide
from social.models import SocialPost

logger = logging.getLogger(__name__)


def _posts_to_check(db: Session) -> dict:
    """Posts sent for a check. One still being written is not waiting for anybody."""
    count, oldest = (
        db.query(func.count(SocialPost.id), func.min(SocialPost.created_at))
        .filter(SocialPost.editorial_state == "pending_review", SocialPost.archived_at.is_(None))
        .one()
    )
    if oldest is not None:
        oldest = oldest.replace(tzinfo=timezone.utc) if oldest.tzinfo is None else oldest.astimezone(timezone.utc)
        oldest = oldest.isoformat(timespec="seconds").replace("+00:00", "Z")
    return {"count": count, "oldest_at": oldest}


def _findings_held_back(db: Session) -> dict:
    return {"count": count_findings_to_decide(db)}


def _new_reports(db: Session) -> dict:
    return {"count": how_many_wait(db)}


def _mistakes(db: Session) -> dict:
    if not corrections_enabled():
        return {"on": False, "count": None}
    # The same rows as "New" in the list the owner works through.
    return {"on": True, "count": db.query(func.count(corrections.c.id)).filter(corrections.c.done_at.is_(None)).scalar()}


def _github(github: GitHubRuns, now: Optional[datetime] = None) -> dict:
    """Can GitHub start the next load? Told from its own last attempt to start one."""
    known = github.snapshot()
    asked_at = known.asked_at.isoformat(timespec="seconds").replace("+00:00", "Z") if known.asked_at else None
    last = max(known.starts, key=lambda start: start.created_at, default=None)
    # The last answer holds until the next load is due, even if a later call failed.
    due = due_at(last_due(now or datetime.now(timezone.utc)))
    if last is None or known.asked_at < due:
        return {"state": "unreadable", "url": None, "asked_at": asked_at}
    return {"state": "locked" if last.billing_lock else "ok", "url": last.url, "asked_at": asked_at}


def read_waiting(db: Session, *, github: GitHubRuns = github_runs) -> dict:
    github.refresh_soon()

    def part(name: str, read: Callable[[Any], dict], source: Any) -> Optional[dict]:
        try:
            return read(source)
        except Exception as error:
            logger.warning("What is waiting could not be read (%s): %s", name, type(error).__name__)
            db.rollback()
            return None

    return {
        "posts_to_check": part("posts", _posts_to_check, db),
        "findings_held_back": part("findings", _findings_held_back, db),
        "new_reports": part("new reports", _new_reports, db),
        "mistakes": part("mistakes", _mistakes, db),
        "github": part("github", _github, github),
    }
