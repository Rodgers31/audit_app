"""Private newsletter receipt storage shared by intake and maintenance."""

from datetime import datetime, timedelta

from sqlalchemy import (
    CheckConstraint, Column, DateTime, MetaData, String, Table, Text, delete, literal, select, tuple_,
)
from sqlalchemy.orm import Session

MAX_EXPIRY_BATCH = 500


metadata = MetaData(schema="auditgava_private")
requests = Table(
    "newsletter_consent_requests",
    metadata,
    Column("email", String(254), primary_key=True),
    Column("wording_version", String(80), primary_key=True),
    Column("language", String(8), nullable=False),
    Column("wording", Text, nullable=False),
    Column("privacy_version", String(80), nullable=False),
    Column("privacy_label", String(80), nullable=False),
    Column("privacy_path", String(100), nullable=False),
    Column("token_digest", String(64), unique=True, nullable=False),
    Column("requested_at", DateTime(timezone=True), nullable=False),
    Column("expires_at", DateTime(timezone=True), nullable=False),
    Column("confirmed_at", DateTime(timezone=True)),
    CheckConstraint("language IN ('en', 'sw', 'plain')", name="newsletter_consent_language"),
    CheckConstraint("expires_at > requested_at", name="newsletter_consent_expiry"),
    CheckConstraint(
        "confirmed_at IS NULL OR confirmed_at >= requested_at AND confirmed_at < expires_at",
        name="newsletter_consent_confirmation_window",
    ),
)


def _expired_pending(now: datetime):
    return (
        requests.c.confirmed_at.is_(None),
        requests.c.requested_at <= now - timedelta(days=30),
        requests.c.expires_at <= now,
    )


def expire_pending_confirmations(db: Session, now: datetime, *, limit: int = MAX_EXPIRY_BATCH) -> int:
    """Delete one bounded batch, leaving concurrently locked requests for another run."""
    if type(limit) is not int or not 1 <= limit <= MAX_EXPIRY_BATCH:
        raise ValueError("Newsletter expiry batch size is out of range")
    eligible = _expired_pending(now)
    candidates = (
        select(requests.c.email, requests.c.wording_version)
        .where(*eligible)
        .order_by(requests.c.requested_at, requests.c.email, requests.c.wording_version)
        .limit(limit)
    )
    if db.get_bind().dialect.name == "postgresql":
        candidates = candidates.with_for_update(skip_locked=True)
    batch = candidates.cte("expired_newsletter_batch")
    deleted = db.scalars(
        delete(requests)
        .where(
            *eligible,
            tuple_(requests.c.email, requests.c.wording_version).in_(
                select(batch.c.email, batch.c.wording_version)
            ),
        )
        .returning(literal(1))
    )
    return len(deleted.all())


def has_expired_confirmations(db: Session, now: datetime) -> bool:
    return db.scalar(select(select(requests.c.email).where(*_expired_pending(now)).exists()))
