"""Keeps the promise on the form: what readers send is deleted after ``DAYS_WE_KEEP_DETAILS`` days.

It runs in the server itself, a few minutes after it starts and then every six
hours. It goes on when "Report a mistake" is switched off: what was sent before
still has to go. ``scripts/corrections_operations.py`` does the same by hand.
"""
import logging
import threading
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Callable, Optional

from sqlalchemy.orm import Session

from models import AdminAuditLog
from services.corrections import expire_private_corrections, tables_ready
from utils.audit_policy import safe_audit_payload

logger = logging.getLogger(__name__)
FIRST, EVERY = timedelta(minutes=5), timedelta(hours=6)
DELETED = "mistakes.details_deleted"


def delete_old_details(db: Session, now: Optional[datetime] = None) -> Optional[int]:
    """How many reports lost their details, or ``None`` when the tables aren't there yet. Written to the history."""
    if not tables_ready(db):
        db.rollback()
        return None
    gone = expire_private_corrections(db, now or datetime.now(timezone.utc))
    if gone:
        # In the same step: no deleting without its entry, and no entry without the deleting.
        db.add(AdminAuditLog(actor_id="auditgava", action=DELETED, target_type="mistake",
                             payload=safe_audit_payload(DELETED, {"reports": gone})))
    db.commit()
    return gone


def _run(make: Callable[[], Session], stopped: threading.Event) -> None:
    wait = FIRST
    while not stopped.wait(wait.total_seconds()):
        try:
            with make() as db:
                delete_old_details(db)
        except Exception as error:
            logger.error("Old reports could not be deleted: %s", type(error).__name__)
        wait = EVERY


@asynccontextmanager
async def keeper(_app):
    """Starts and stops with the server. A thread of its own, so no reader waits for it."""
    from database import SessionLocal

    stopped = threading.Event()
    threading.Thread(target=_run, args=(SessionLocal, stopped), name="mistake-keeper", daemon=True).start()
    try:
        yield
    finally:
        stopped.set()
