"""Durable private intake, moderation, and explicitly projected corrections."""

import hashlib
import hmac
from collections.abc import Callable
from datetime import date, datetime, timezone
from typing import Annotated, Literal
from urllib.parse import urlsplit
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, field_validator
from sqlalchemy import (
    BigInteger, CheckConstraint, Column, DateTime, ForeignKey, Index, Integer, MetaData,
    String, Table, Text, delete, select, update,
)
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from models import Audit
from services.publication_gate import publishable_audit_criterion

# An explicit migration owns this table. The application's model registry and
# create_all paths must keep working on the previous production schema.
metadata = MetaData(schema="auditgava_private")
corrections = Table(
    "corrections",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("request_key", String(64), unique=True),
    Column("request_digest", String(64)),
    Column("page", String(2048), nullable=False),
    Column("finding_id", BigInteger),
    Column("kind", String(8), nullable=False),
    Column("name", String(150)),
    Column("email", String(254)),
    Column("organisation", String(200)),
    Column("message", Text),
    Column("evidence", String(2048)),
    Column("redacted_at", DateTime(timezone=True)),
    Column("status", String(12), nullable=False),
    Column("revision", Integer, nullable=False),
    Column("received_at", DateTime(timezone=True), nullable=False),
    Column("reviewed_at", DateTime(timezone=True)),
    Column("reviewed_by", String(36)),
    Column("published_at", DateTime(timezone=True)),
    Column("published_by", String(36)),
    Column("public_summary", Text),
    Column("named_body", String(200)),
    CheckConstraint("kind IN ('error', 'reply')", name="corrections_kind"),
    CheckConstraint("kind <> 'reply' OR finding_id > 0 AND finding_id IS NOT NULL", name="corrections_reply_target"),
    CheckConstraint("status IN ('received', 'accepted', 'rejected', 'published')", name="corrections_status"),
    CheckConstraint("revision > 0", name="corrections_revision"),
    CheckConstraint(
        "(redacted_at IS NULL AND request_key IS NOT NULL AND request_digest IS NOT NULL "
        "AND name IS NOT NULL AND email IS NOT NULL AND message IS NOT NULL) OR "
        "(redacted_at IS NOT NULL AND status = 'published' AND request_key IS NULL "
        "AND request_digest IS NULL AND name IS NULL AND email IS NULL AND organisation IS NULL "
        "AND message IS NULL AND evidence IS NULL)",
        name="corrections_private_payload",
    ),
    CheckConstraint(
        "status <> 'published' OR reviewed_by IS NOT NULL AND published_by IS NOT NULL "
        "AND published_at IS NOT NULL AND public_summary IS NOT NULL "
        "AND (kind <> 'reply' OR named_body IS NOT NULL)",
        name="corrections_publication",
    ),
)
Index("ix_corrections_queue", corrections.c.status, corrections.c.received_at, corrections.c.id)
Index("ix_corrections_published", corrections.c.published_at, corrections.c.id,
      postgresql_where=corrections.c.status == "published")
Index("ix_corrections_finding_replies", corrections.c.finding_id, corrections.c.published_at, corrections.c.id,
      postgresql_where=(corrections.c.status == "published") & (corrections.c.kind == "reply"))

notifications = Table(
    "correction_notifications",
    metadata,
    Column("correction_id", String(36), ForeignKey(corrections.c.id, ondelete="CASCADE"), primary_key=True),
    Column("recipient", String(12), primary_key=True),
    Column("attempted_at", DateTime(timezone=True)),
    Column("outcome", String(12)),
    CheckConstraint("recipient IN ('submitter', 'maintainer')", name="correction_notification_recipient"),
    CheckConstraint(
        "(attempted_at IS NULL AND outcome IS NULL) OR "
        "(attempted_at IS NOT NULL AND outcome IS NOT NULL AND outcome IN ('unconfirmed', 'sent'))",
        name="correction_notification_outcome",
    ),
)
rate_buckets = Table(
    "correction_rate_buckets",
    metadata,
    Column("scope", String(16), primary_key=True),
    Column("identity", String(64), primary_key=True),
    Column("window", DateTime(timezone=True), primary_key=True),
    Column("accepted", Integer, nullable=False),
    CheckConstraint("accepted > 0", name="correction_rate_count"),
)
Index("ix_correction_rate_window", rate_buckets.c.window)

TargetResolver = Callable[[str, int | None], bool]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)]
Organisation = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Summary = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3000)]


class CorrectionDraft(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    name: Name
    email: Annotated[EmailStr, Field(max_length=254)]
    organisation: Organisation | None = None
    page: Annotated[str, Field(min_length=1, max_length=2048)]
    finding_id: Annotated[int, Field(strict=True, ge=1, le=9_007_199_254_740_991)] | None = Field(default=None, alias="findingId")
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000)]
    evidence: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2048)] | None = None
    kind: Literal["error", "reply"]

    @field_validator("page")
    @classmethod
    def require_local_path(cls, value: str) -> str:
        parsed = urlsplit(value)
        if (
            not value.startswith("/") or value.startswith("//") or parsed.fragment or "\\" in value
            or "%" in parsed.path or any(char.isspace() or ord(char) < 32 for char in value)
            or any(segment in {".", ".."} for segment in parsed.path.split("/"))
        ):
            raise ValueError("A local public page is required")
        return value

    @field_validator("evidence")
    @classmethod
    def require_link(cls, value: str | None) -> str | None:
        if value is not None:
            parsed = urlsplit(value)
            if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username is not None:
                raise ValueError("Use an HTTP or HTTPS link without credentials")
        return value


class Publication(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    summary: Summary
    named_body: Organisation | None = Field(default=None, alias="namedBody")


class ModerationEntry(CorrectionDraft):
    id: UUID
    revision: int
    status: Literal["received", "accepted", "rejected", "published"]


class PublicCorrection(BaseModel):
    id: UUID
    date: date
    path: str
    summary: str
    kind: Literal["error", "reply"]
    status: Literal["published"] = "published"
    named_body: str | None = Field(default=None, serialization_alias="namedBody")
    finding_id: int | None = Field(default=None, serialization_alias="findingId")


class CorrectionTargetUnavailable(ValueError):
    """The cited page or finding could not be verified against public data."""


class CorrectionConflict(ValueError):
    """The request key, revision, or proposed transition conflicts with the stored state."""


class CorrectionRateLimited(ValueError):
    """Intake is temporarily at capacity for this window."""


def admit_new_submission(db: Session, now: datetime, secret: str, peer: str, email: str) -> None:
    """Debit the durable intake quota only inside the new submission transaction."""
    window = now.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
    for scope, identity, limit in (("peer", peer, 6), ("recipient", email.casefold(), 3), ("overall", "", 60)):
        digest = hmac.new(secret.encode(), f"{scope}:{identity}".encode(), hashlib.sha256).hexdigest()
        accepted = db.execute(
            insert(rate_buckets)
            .values(scope=scope, identity=digest, window=window, accepted=1)
            .on_conflict_do_update(
                index_elements=[rate_buckets.c.scope, rate_buckets.c.identity, rate_buckets.c.window],
                set_={"accepted": rate_buckets.c.accepted + 1},
                where=rate_buckets.c.accepted < limit,
            )
            .returning(rate_buckets.c.accepted)
        ).scalar_one_or_none()
        if accepted is None:
            raise CorrectionRateLimited()


def submit_correction(
    db: Session, draft: CorrectionDraft, key: UUID | str, now: datetime, resolve_target: TargetResolver,
) -> tuple[UUID, bool]:
    """Persist the intake and its delivery jobs in one transaction."""
    digest = hashlib.sha256(draft.model_dump_json().encode()).hexdigest()
    lookup = select(corrections.c.id, corrections.c.request_digest).where(corrections.c.request_key == str(key))
    previous = db.execute(lookup).one_or_none()
    if previous is not None:
        return _duplicate_receipt(previous, digest)
    if (draft.kind == "reply" and draft.finding_id is None) or not resolve_target(draft.page, draft.finding_id):
        raise CorrectionTargetUnavailable()
    inserted = db.execute(
        insert(corrections)
        .values(
            **draft.model_dump(), id=str(uuid4()), request_key=str(key), request_digest=digest,
            received_at=now, status="received", revision=1,
        )
        .on_conflict_do_nothing(index_elements=[corrections.c.request_key])
        .returning(corrections.c.id)
    ).scalar_one_or_none()
    if inserted is not None:
        db.execute(notifications.insert(), [
            {"correction_id": inserted, "recipient": "submitter"},
            {"correction_id": inserted, "recipient": "maintainer"},
        ])
        return UUID(inserted), True
    return _duplicate_receipt(db.execute(lookup).one(), digest)


def _duplicate_receipt(previous, digest: str) -> tuple[UUID, bool]:
    if not hmac.compare_digest(previous.request_digest, digest):
        raise CorrectionConflict()
    return UUID(previous.id), False


def review_correction(
    db: Session, correction_id: UUID, revision: int, reviewer: UUID,
    decision: Literal["accepted", "rejected"], now: datetime,
) -> int:
    if decision not in {"accepted", "rejected"}:
        raise CorrectionConflict()
    result = db.execute(
        update(corrections)
        .where(corrections.c.id == str(correction_id), corrections.c.revision == revision,
               corrections.c.status == "received")
        .values(status=decision, revision=revision + 1, reviewed_by=str(reviewer), reviewed_at=now)
        .returning(corrections.c.revision)
    ).scalar_one_or_none()
    if result is None:
        raise CorrectionConflict()
    return result


def publish_correction(
    db: Session, correction_id: UUID, revision: int, publisher: UUID, publication: Publication,
    now: datetime, resolve_target: TargetResolver,
) -> int:
    row = db.execute(
        select(corrections.c.kind, corrections.c.page, corrections.c.finding_id)
        .where(corrections.c.id == str(correction_id), corrections.c.revision == revision,
               corrections.c.status == "accepted")
        .with_for_update()
    ).one_or_none()
    if row is None:
        raise CorrectionConflict()
    if (row.kind == "reply") != (publication.named_body is not None):
        raise CorrectionConflict()
    private = db.execute(select(corrections.c.email, corrections.c.message, corrections.c.evidence)
                         .where(corrections.c.id == str(correction_id))).one()
    authored = (publication.summary + "\n" + (publication.named_body or "")).casefold()
    if (any(value and value.casefold() in authored for value in (private.email, private.evidence))
            or publication.summary.casefold() == private.message.casefold()):
        raise CorrectionConflict()
    if not resolve_target(row.page, row.finding_id):
        raise CorrectionTargetUnavailable()
    return db.execute(
        update(corrections)
        .where(corrections.c.id == str(correction_id), corrections.c.revision == revision,
               corrections.c.status == "accepted")
        .values(status="published", revision=revision + 1, published_at=now, published_by=str(publisher),
                public_summary=publication.summary, named_body=publication.named_body)
        .returning(corrections.c.revision)
    ).scalar_one()


def list_moderation_queue(db: Session, *, limit: int = 50, offset: int = 0) -> list[ModerationEntry]:
    """Return contact details to the guarded admin caller."""
    if not 1 <= limit <= 100 or offset < 0:
        raise ValueError("Invalid corrections page range")
    query = (
        select(
            corrections.c.id, corrections.c.revision, corrections.c.status, corrections.c.name,
            corrections.c.email, corrections.c.organisation, corrections.c.page, corrections.c.finding_id,
            corrections.c.message, corrections.c.evidence, corrections.c.kind,
        )
        .where(corrections.c.status.in_(("received", "accepted")))
        .order_by(corrections.c.received_at, corrections.c.id)
        .offset(offset).limit(limit)
    )
    return [ModerationEntry.model_validate(row) for row in db.execute(query).mappings()]


def list_published_corrections(
    db: Session, *, limit: int = 50, offset: int = 0, finding_id: int | None = None,
    require_visible_finding: bool = False,
) -> list[PublicCorrection]:
    if not 1 <= limit <= 100 or offset < 0:
        raise ValueError("Invalid corrections page range")
    query = (
        select(corrections.c.id, corrections.c.published_at, corrections.c.page, corrections.c.public_summary,
               corrections.c.kind, corrections.c.named_body, corrections.c.finding_id)
        .where(corrections.c.status == "published")
    )
    if finding_id is not None:
        query = query.where(corrections.c.kind == "reply", corrections.c.finding_id == finding_id)
    if require_visible_finding:
        visible = select(Audit.id).where(Audit.id == corrections.c.finding_id, publishable_audit_criterion())
        query = query.where((corrections.c.kind == "error") | visible.exists())
    rows = db.execute(query.order_by(corrections.c.published_at.desc(), corrections.c.id.desc())
                      .offset(offset).limit(limit))
    return [
        PublicCorrection(id=row.id, date=_publication_date(row.published_at), path=row.page, summary=row.public_summary,
                         kind=row.kind, named_body=row.named_body, finding_id=row.finding_id if row.kind == "reply" else None)
        for row in rows
    ]


def _publication_date(value: datetime) -> date:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(ZoneInfo("Africa/Nairobi")).date()


def deliver_next_notification(
    db: Session, now: datetime, maintainer: str, send: Callable[[str, str, str], bool],
) -> Literal["empty", "sent", "unconfirmed"]:
    """Claim once before calling the externally supplied transactional adapter."""
    with db.begin():
        job = db.execute(
            select(notifications.c.correction_id, notifications.c.recipient, corrections.c.email)
            .join(corrections, corrections.c.id == notifications.c.correction_id)
            .where(notifications.c.attempted_at.is_(None), corrections.c.redacted_at.is_(None))
            .order_by(corrections.c.received_at, notifications.c.correction_id, notifications.c.recipient)
            .limit(1).with_for_update(skip_locked=True, of=notifications)
        ).one_or_none()
        if job is None:
            return "empty"
        identity = (notifications.c.correction_id == job.correction_id,
                    notifications.c.recipient == job.recipient)
        db.execute(update(notifications).where(*identity).values(attempted_at=now, outcome="unconfirmed"))
    if job.recipient == "maintainer":
        address, subject = maintainer, "New AuditGava corrections submission"
        body = "A new submission is in the private corrections queue. Sign in to AuditGava to review it."
    else:
        address, subject = job.email, "AuditGava received your submission"
        body = "We received your corrections or right-of-reply submission."
    # Ambiguous delivery keeps its committed state. It needs an operator
    # decision before another send because SMTP may already have accepted it.
    try:
        sent = send(address, subject, body)
    except Exception:
        return "unconfirmed"
    if sent is not True:
        return "unconfirmed"
    with db.begin():
        db.execute(update(notifications).where(*identity).values(outcome="sent"))
    return "sent"


def expire_private_corrections(
    db: Session, *, received_before: datetime, buckets_before: datetime, now: datetime,
) -> None:
    """Use the operator-approved cutoff, retaining only the editorial publication."""
    expired = corrections.c.received_at < received_before
    db.execute(delete(notifications).where(notifications.c.correction_id.in_(
        select(corrections.c.id).where(expired)
    )))
    db.execute(delete(corrections).where(expired, corrections.c.status != "published"))
    db.execute(update(corrections).where(expired, corrections.c.status == "published",
                                         corrections.c.redacted_at.is_(None)).values(
        request_key=None, request_digest=None, name=None, email=None, organisation=None,
        message=None, evidence=None, redacted_at=now,
    ))
    db.execute(delete(rate_buckets).where(rate_buckets.c.window < buckets_before))
