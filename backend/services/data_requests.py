"""Requests to see or delete a person's data that reached an admin by email.

A request is a few entries in the admin's own history, which can only be added
to. Each step is one entry, and a request is what its entries add up to, so
there is no table of its own. An entry holds the numbers of the account, the
sign-ups and the messages, never the address: once those are gone, nothing here says who it was.

A deletion needs two people. The rule is checked when the second one agrees,
and again each time the entries are read: an agreement by the person who added
the request counts for nothing.
"""
from dataclasses import dataclass, field
from datetime import datetime
from threading import Lock

from sqlalchemy import select
from sqlalchemy.orm import Session

from models import AdminAuditLog
from services import admin_audit_storage

TARGET = "data_request"
ADDED, AGREED, DONE = "privacy.request_added", "privacy.request_agreed", "privacy.request_done"
COPIED, ANSWERED, DROPPED = "privacy.request_copied", "privacy.request_answered", "privacy.request_dropped"

# One server process answers the site, so this is enough to keep two people from
# changing the same request at once.
CHANGING = Lock()


@dataclass
class DataRequest:
    id: str
    kind: str  # "see" or "delete"
    covers: list[str]  # "account", "sign_up", "messages"
    asked_on: str | None
    account_id: str | None
    sign_up_ids: list[int]
    message_ids: list[str]
    added_at: datetime
    added_by: str
    agreed_at: datetime | None = None
    finished_at: datetime | None = None
    outcome: str | None = None  # "done", "answered" or "dropped"
    removed: list[str] = field(default_factory=list)

    @property
    def state(self) -> str:
        if self.outcome:
            return self.outcome
        if self.kind == "see":
            return "to_answer"
        return "unfinished" if self.agreed_at else "needs_second"


def read_requests(audit: Session) -> list[DataRequest]:
    """Every request, newest first."""
    if audit.get_bind().dialect.name == "postgresql":
        admin_audit_storage.capability(audit)
    found: dict[str, DataRequest] = {}
    for row in audit.scalars(select(AdminAuditLog).where(
            AdminAuditLog.target_type == TARGET).order_by(AdminAuditLog.id)):
        entry, request = row.payload or {}, found.get(row.target_id)
        if row.action == ADDED:
            if request is None and entry.get("kind") in {"see", "delete"}:
                found[row.target_id] = DataRequest(
                    id=row.target_id, kind=entry["kind"], covers=entry.get("covers", []), asked_on=entry.get("asked_on"),
                    account_id=entry.get("account_id"), sign_up_ids=entry.get("sign_up_ids", []),
                    message_ids=entry.get("message_ids", []),
                    added_at=row.created_at, added_by=row.actor_id)
        elif request is None or request.outcome:
            continue
        elif row.action == AGREED and request.kind == "delete" and row.actor_id != request.added_by:
            request.agreed_at = request.agreed_at or row.created_at
        elif row.action == DONE and request.agreed_at:
            request.outcome, request.finished_at, request.removed = "done", row.created_at, entry.get("removed", [])
        elif row.action == ANSWERED and request.kind == "see":
            request.outcome, request.finished_at = "answered", row.created_at
        elif row.action == DROPPED and not request.agreed_at:
            request.outcome, request.finished_at = "dropped", row.created_at
    return sorted(found.values(), key=lambda request: request.added_at, reverse=True)
