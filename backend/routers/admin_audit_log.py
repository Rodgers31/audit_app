"""Private, bounded read access to recorded administrator evidence."""
from datetime import datetime, timedelta, timezone
from typing import List, Literal, Optional
import re

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from models import AdminAuditLog, AdminAuditProvenance
from pydantic import BaseModel, ConfigDict
from sqlalchemy import desc, func, text as sql_text
from sqlalchemy.orm import Session

from database import get_db
from supabase_auth import require_admin
from utils.audit import safe_audit_payload
from services import admin_audit_storage as durable
from services.admin_history import read_cursor, read_history

PRIVATE = {"Cache-Control": "private, no-store", "Vary": "Authorization"}


class PrivateAuditRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()
        async def private_handler(request):
            try:
                response = await handler(request)
            except RequestValidationError:
                return JSONResponse(status_code=422, content={"detail": "Invalid audit filters."}, headers=PRIVATE)
            except HTTPException as exc:
                if exc.status_code in {401, 403}:
                    exc.detail = "Administrator access required."
                elif exc.status_code >= 500:
                    exc.detail = "Audit evidence is unavailable."
                exc.headers = {**(exc.headers or {}), **PRIVATE}
                raise
            except Exception:
                # Storage/serialization failures must not masquerade as no
                # activity or expose SQL parameters in a client response.
                return JSONResponse(status_code=503, content={"detail": "Audit evidence is unavailable."}, headers=PRIVATE)
            response.headers.update(PRIVATE)
            return response
        return private_handler


router = APIRouter(prefix="/api/v1/admin/audit-log", tags=["Admin"],
                   dependencies=[Depends(require_admin)], route_class=PrivateAuditRoute)


class AuditLogEntry(BaseModel):
    id: int
    actor_id: str
    actor_email: Optional[str]
    action: str
    target_type: Optional[str]
    target_id: Optional[str]
    payload: dict
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


class AuditLogList(BaseModel):
    entries: List[AuditLogEntry]
    total: int
    page: int
    page_size: int
    has_more: bool
    snapshot_id: int
    as_of: datetime
    visibility_snapshot: Optional[str] = None


def utc(value: datetime) -> datetime:
    # The existing column is timestamp without timezone; its writer uses UTC.
    try:
        return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)
    except (OverflowError, ValueError):
        raise HTTPException(422, "Invalid audit timestamp.") from None


def visibility_filter(snapshot: str) -> str:
    """Validate PostgreSQL's bounded xmin:xmax:xip representation.

    Current audit writers use top-level transactions. Fail closed after XID
    epoch wrap: interpreting the column's 32-bit xmin as xid8 would lie then.
    """
    if len(snapshot) > 4096 or not re.fullmatch(r"[0-9]{1,10}:[0-9]{1,10}:(?:[0-9]{1,10}(?:,[0-9]{1,10})*)?", snapshot):
        raise HTTPException(422, "Invalid audit visibility snapshot.")
    low, high, active = snapshot.split(':')
    low, high = int(low), int(high)
    ids = [int(i) for i in active.split(',')] if active else []
    if not 3 <= low <= high < 2**32 or ids != sorted(set(ids)) or any(i < low or i >= high for i in ids):
        raise HTTPException(422, "Unsupported audit visibility snapshot.")
    return snapshot


@router.get("", response_model=AuditLogList, summary="List admin audit-log entries")
async def list_audit_log(
    actor_id: Optional[str] = Query(None, max_length=64),
    action: Optional[str] = Query(None, max_length=80),
    target_type: Optional[str] = Query(None, max_length=40),
    target_id: Optional[str] = Query(None, max_length=64),
    days: int = Query(30, ge=0, le=36500, description="Look-back days; 0 = all time"),
    page: int = Query(1, ge=1, le=10000),
    page_size: int = Query(20, ge=1, le=100),
    snapshot_id: Optional[int] = Query(None, ge=0, le=2**31 - 1),
    as_of: Optional[datetime] = Query(None, description="UTC snapshot time returned on the first page"),
    since: Optional[datetime] = Query(None, description="Inclusive date-range start"),
    until: Optional[datetime] = Query(None, description="Inclusive date-range end"),
    visibility_snapshot: Optional[str] = Query(None, max_length=4096),
    actor=Depends(require_admin),
    db: Session = Depends(durable.get_audit_db),
):
    now = datetime.now(timezone.utc)
    captured = utc(as_of) if as_of is not None else now
    if captured.year < 1970 or captured > now + timedelta(seconds=5):
        raise HTTPException(422, "Invalid audit snapshot.")
    if (snapshot_id is None) != (as_of is None):
        raise HTTPException(422, "Both snapshot fields are required together.")
    if snapshot_id is None and visibility_snapshot is not None:
        raise HTTPException(422, "All audit snapshot fields are required together.")
    postgres = db.get_bind().dialect.name == 'postgresql'
    visibility = None
    scope = key = None
    if postgres:
        if snapshot_id is not None and visibility_snapshot is None:
            raise HTTPException(422, "Refresh to obtain an audit visibility snapshot.")
        if now - captured > timedelta(minutes=15):
            raise HTTPException(422, "Audit snapshot expired. Refresh the log.")
        legacy_bookmark = visibility_snapshot is not None and not visibility_snapshot.startswith('v3:')
        if legacy_bookmark:
            visibility_filter(visibility_snapshot)
        supplied = durable.bookmark(visibility_snapshot) if visibility_snapshot is not None and not legacy_bookmark else None
        scope, key = durable.capability(db)
        if legacy_bookmark:
            raise HTTPException(422, "Refresh to obtain an audit visibility snapshot.")
        current_visibility = durable.snapshot8(db.scalar(sql_text('SELECT pg_current_snapshot()::text')))
        if supplied:
            import hmac
            if supplied[0] != scope or not hmac.compare_digest(
                supplied[2], durable.signature(scope, supplied[1], captured, snapshot_id, actor.id, key)
            ) or int(supplied[1].split(':')[1]) > int(current_visibility.split(':')[1]):
                raise HTTPException(422, "Audit snapshot changed. Refresh the log.")
        visibility = supplied[1] if supplied else current_visibility
    elif visibility_snapshot is not None:
        raise HTTPException(422, "Unsupported audit visibility snapshot.")
    start = utc(since) if since is not None else None
    end = utc(until) if until is not None else None
    if start is not None and end is not None and start > end:
        raise HTTPException(422, "Invalid audit date range.")
    q = db.query(AdminAuditLog)
    if visibility is not None:
        q = q.join(AdminAuditProvenance, AdminAuditProvenance.audit_id == AdminAuditLog.id).filter(sql_text('pg_visible_in_snapshot(admin_audit_provenance.root_xid, CAST(:audit_visibility AS pg_snapshot))')).params(audit_visibility=visibility)
    # Keep the ceiling shared across filter transfers within this population.
    ceiling = snapshot_id if snapshot_id is not None else (q.with_entities(func.max(AdminAuditLog.id)).scalar() or 0)
    for column, value in ((AdminAuditLog.actor_id, actor_id), (AdminAuditLog.action, action),
                          (AdminAuditLog.target_type, target_type), (AdminAuditLog.target_id, target_id)):
        if value:
            q = q.filter(column == value)
    # Timestamp plus high-water ID stabilizes both moving day windows and new
    # backdated rows across offset pages. PostgreSQL rows and provenance are database-enforced append-only.
    q = q.filter(AdminAuditLog.id <= ceiling, AdminAuditLog.created_at <= captured.replace(tzinfo=None))
    if days > 0:
        q = q.filter(AdminAuditLog.created_at >= (captured - timedelta(days=days)).replace(tzinfo=None))
    if start is not None:
        q = q.filter(AdminAuditLog.created_at >= start.replace(tzinfo=None))
    if end is not None:
        q = q.filter(AdminAuditLog.created_at <= end.replace(tzinfo=None))
    total = q.count()
    rows = q.order_by(desc(AdminAuditLog.created_at), desc(AdminAuditLog.id)).offset((page - 1) * page_size).limit(page_size).all()
    entries = [AuditLogEntry(id=r.id, actor_id=r.actor_id, actor_email=r.actor_email,
                            action=r.action, target_type=r.target_type, target_id=r.target_id,
                            payload=safe_audit_payload(r.action, r.payload), created_at=utc(r.created_at)) for r in rows]
    return AuditLogList(entries=entries, total=total, page=page, page_size=page_size,
                        has_more=page * page_size < total, snapshot_id=ceiling, as_of=captured, visibility_snapshot=durable.issue_bookmark(scope, visibility, captured, ceiling, actor.id, key) if visibility is not None else None)


class HistoryEntry(BaseModel):
    key: str
    at: datetime
    action: str
    who: Literal["you", "admin", "nightly", "site"]
    who_address: Optional[str]
    post_id: Optional[str]
    person_id: Optional[str]
    request_id: Optional[str]
    about: Optional[str]
    roles_before: Optional[List[str]]
    roles_after: Optional[List[str]]
    only_tried: Optional[bool]
    request_kind: Optional[str]
    reason: Optional[str]
    drafts: Optional[int]
    alert: Optional[str]
    alert_outcome: Optional[Literal["sending", "sent", "not_sent"]]


class History(BaseModel):
    entries: List[HistoryEntry]
    older: Optional[str]


@router.get("/history", response_model=History, summary="Who changed what, from both lists")
def who_changed_what(
    group: Literal["everything", "posts", "data", "people", "settings"] = "everything",
    before: Optional[str] = Query(None, max_length=120),
    limit: int = Query(50, ge=1, le=100),
    actor=Depends(require_admin),
    audit: Session = Depends(durable.get_audit_db),
    db: Session = Depends(get_db),
):
    try:
        cursor = read_cursor(before)
    except ValueError:
        raise HTTPException(422, "Invalid audit filters.") from None
    return read_history(audit, db, reader_id=actor.id, group=group, before=cursor, limit=limit)
