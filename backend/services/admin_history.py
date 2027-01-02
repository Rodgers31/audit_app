"""The admin's own list and the posting list, read as one: newest first, a page at a time.

Nothing is copied or changed. Only what the page shows leaves here: never a
stored payload, and never an address in full.
"""
import re
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.orm import Session, aliased

from models import AdminAuditLog
from services import admin_audit_storage
from social.models import SocialAuditEvent
from utils.audit_policy import safe_audit_payload
from utils.hidden_address import hidden_address

GROUPS = {
    "people": ("users.", "privacy.", "newsletter.", "mistakes."),
    "data": ("etl.", "sources.", "reports."),
    "settings": ("controls.", "automation.", "generation.controls_updated", "connection.", "platform_connection.",
                 "credential.", "account.", "alerts.", "posting.", "provider_events."),
}
ASKED = ("generation.detected", "generation.reports_detected")
# Written along with "asked for drafts", which says how many there were.
PART_OF_ASKING = ("generation.draft_created", "generation.baseline")
# What the server did by itself, in the admin's own list.
OURSELVES = "auditgava"
ALERT, ALERT_OUTCOMES = "alerts.sent", ("sending", "sent", "not_sent")
ADDRESS = re.compile(r"[^\s@<>()\"',;:]+@[^\s@<>()\"',;:]+")


def _starts(action, prefixes):
    return or_(*(action.startswith(prefix, autoescape=True) for prefix in prefixes))


def _in_group(action, group, posting):
    if group == "everything":
        return True
    if group != "posts":
        return _starts(action, GROUPS[group])
    if not posting:
        return _starts(action, ("posts.", "post."))
    # Everything in the posting list is about a post unless another group has it.
    return ~_starts(action, [prefix for prefixes in GROUPS.values() for prefix in prefixes])


def _older_than(table, source, before, as_stored):
    if before is None:
        return True
    at, other, ident = before
    at = as_stored(at)
    same_moment = source < other if source != other else table.id < ident
    return or_(table.created_at < at, and_(table.created_at == at, same_moment))


def _not_said_again():
    """An email writes one entry before it goes and one after. Once the second is there, the first is left out."""
    after = aliased(AdminAuditLog)
    arrived = exists().where(after.action == ALERT, after.target_id == AdminAuditLog.target_id, after.id > AdminAuditLog.id,
                             after.payload["outcome"].astext == "sent")
    # An entry that doesn't say how it went is never left out.
    return ~and_(AdminAuditLog.action == ALERT, func.coalesce(AdminAuditLog.payload["outcome"].astext, "") == "sending", arrived)


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def read_cursor(text: str | None):
    """Where the last page ended. Raises ValueError for anything this module didn't write."""
    if text is None:
        return None
    at, source, ident = text.split("~")
    moment = datetime.fromisoformat(at)
    if source not in {"admin", "posting"} or moment.tzinfo is None:
        raise ValueError(text)
    number = int(ident) if source == "admin" else UUID(ident)
    if source == "admin" and not 0 < number <= 2**31 - 1:
        raise ValueError(text)
    return moment.astimezone(timezone.utc), source, number


def _cursor(entry) -> str:
    return f"{entry['at'].isoformat()}~{entry['key'].replace(':', '~')}"


def _admin_entry(row, reader_id):
    payload, target = safe_audit_payload(row.action, row.payload), row.target_type
    target_id = row.target_id or ""
    alert, outcome = (payload.get("event"), payload.get("outcome")) if row.action == ALERT else (None, None)
    return dict(
        key=f"admin:{row.id}", at=_utc(row.created_at), action=row.action,
        who="site" if row.actor_id == OURSELVES else "you" if row.actor_id == reader_id else "admin",
        who_address=hidden_address(row.actor_email),
        post_id=None, person_id=row.target_id if target == "user" and row.action != "users.delete" else None,
        request_id=row.target_id if target == "data_request" else None,
        about=(target_id if re.fullmatch(r"[a-z_]{1,40}", target_id) else None) if target == "source"
        else hidden_address(payload.get("email") or payload.get("deleted_email")),
        roles_before=payload.get("old"), roles_after=payload.get("new"), only_tried=payload.get("dry_run"),
        request_kind=payload.get("kind"), reason=None, drafts=None,
        alert=alert if isinstance(alert, str) and re.fullmatch(r"[a-z_]{1,40}", alert) else None,
        alert_outcome=outcome if outcome in ALERT_OUTCOMES else None)


def _posting_entry(row, reader_id, addresses, drafts):
    actor = str(row.actor_id) if row.actor_id else None
    person = row.actor_kind in {"admin", "human"}
    return dict(
        key=f"posting:{row.id}", at=_utc(row.created_at), action=row.action,
        who=("you" if actor == reader_id else "admin") if person else "nightly" if row.actor_kind == "pipeline" else "site",
        who_address=hidden_address(addresses.get(actor)) if person else None,
        post_id=str(row.post_id) if row.post_id else None, person_id=None, request_id=None, about=None,
        roles_before=None, roles_after=None, only_tried=None, request_kind=None,
        reason=ADDRESS.sub(lambda found: hidden_address(found[0]) or "••••", row.reason[:500]) if row.reason else None,
        drafts=drafts.get(row.request_id, 0) if row.action in ASKED else None,
        alert=None, alert_outcome=None)


def read_history(audit: Session, db: Session, *, reader_id: str, group: str, before, limit: int):
    if audit.get_bind().dialect.name == "postgresql":
        admin_audit_storage.capability(audit)
    asked = aliased(SocialAuditEvent)
    own = audit.scalars(select(AdminAuditLog).where(
        _in_group(AdminAuditLog.action, group, False),
        _older_than(AdminAuditLog, "admin", before, lambda at: at.replace(tzinfo=None)),
        _not_said_again(),
    ).order_by(AdminAuditLog.created_at.desc(), AdminAuditLog.id.desc()).limit(limit + 1)).all()
    posting = db.scalars(select(SocialAuditEvent).where(
        _in_group(SocialAuditEvent.action, group, True),
        _older_than(SocialAuditEvent, "posting", before, lambda at: at),
        ~and_(SocialAuditEvent.action.in_(PART_OF_ASKING),
              exists().where(asked.request_id == SocialAuditEvent.request_id, asked.action.in_(ASKED))),
    ).order_by(SocialAuditEvent.created_at.desc(), SocialAuditEvent.id.desc()).limit(limit + 1)).all()

    drafts = dict(db.execute(select(SocialAuditEvent.request_id, func.count()).where(
        SocialAuditEvent.action == "generation.draft_created",
        SocialAuditEvent.request_id.in_([row.request_id for row in posting if row.action in ASKED]),
    ).group_by(SocialAuditEvent.request_id)).all())
    addresses = dict(audit.execute(select(AdminAuditLog.actor_id, func.max(AdminAuditLog.actor_email)).where(
        AdminAuditLog.actor_id.in_({str(row.actor_id) for row in posting if row.actor_id}),
    ).group_by(AdminAuditLog.actor_id)).all())

    both = [(_utc(row.created_at), "admin", row.id, _admin_entry(row, reader_id)) for row in own]
    both += [(_utc(row.created_at), "posting", row.id, _posting_entry(row, reader_id, addresses, drafts)) for row in posting]
    # Time, then list, then number. Two rows of different lists never compare numbers.
    both.sort(key=lambda row: row[:3], reverse=True)
    shown = [row[3] for row in both[:limit]]
    return {"entries": shown, "older": _cursor(shown[-1]) if len(both) > limit else None}
