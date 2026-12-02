"""Durable newsletter confirmation. The legacy routes do not use this store yet."""

import hashlib
import re
import secrets
from datetime import datetime, timedelta
from typing import Annotated, Literal

from pydantic import BaseModel, EmailStr, StringConstraints, TypeAdapter
from sqlalchemy import (
    CheckConstraint, Column, DateTime, MetaData, String, Table, Text, delete, func, select, update,
)
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from models import NewsletterSubscriber

metadata = MetaData(schema="auditgava_private")
requests = Table(
    "newsletter_consent_requests",
    metadata,
    Column("email", String(254), primary_key=True),
    Column("wording_version", String(80), primary_key=True),
    Column("language", String(8), nullable=False),
    Column("wording", Text, nullable=False),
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
_subscribers = NewsletterSubscriber.__table__
_email = TypeAdapter(EmailStr)
_token = re.compile(r"[A-Za-z0-9_-]{43}")


class ConsentNotice(BaseModel, frozen=True):
    """The caller selects the server's reviewed notice, including the displayed text and language."""

    version: Annotated[str, StringConstraints(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9._-]+$")]
    language: Literal["en", "sw", "plain"]
    wording: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3000)]


def _digest(token: str) -> str:
    return hashlib.sha256(b"auditgava:newsletter-confirm:v1\0" + token.encode("ascii")).hexdigest()


def begin_confirmation(db: Session, email: str, notice: ConsentNotice, now: datetime) -> str | None:
    """Reserve one link and its notice. Deliver only after the caller commits."""
    address = _email.validate_python(email).lower()
    if len(address) > 254:
        raise ValueError("Newsletter address is too long")
    if db.execute(
        select(_subscribers.c.id).where(func.lower(_subscribers.c.email) == address,
                                       _subscribers.c.unsubscribed_at.is_not(None)).limit(1)
    ).scalar_one_or_none() is not None:
        return None

    token = secrets.token_urlsafe(32)
    fields = {
        "language": notice.language,
        "wording": notice.wording,
        "token_digest": _digest(token),
        "requested_at": now,
        "expires_at": now + timedelta(hours=24),
    }
    accepted = db.execute(
        insert(requests).values(email=address, wording_version=notice.version, **fields)
        .on_conflict_do_update(
            index_elements=[requests.c.email, requests.c.wording_version], set_=fields,
            where=requests.c.confirmed_at.is_(None) & (requests.c.expires_at <= now),
        )
        .returning(requests.c.token_digest)
    ).scalar_one_or_none()
    return token if accepted is not None else None


def confirm_subscription(
    db: Session, token: str, now: datetime,
) -> Literal["confirmed", "already_confirmed"] | None:
    """Promote the subscriber and the consent receipt in one caller-owned transaction."""
    if not _token.fullmatch(token):
        return None

    digest = _digest(token)
    row = db.execute(
        select(requests.c.email, requests.c.confirmed_at)
        .where(requests.c.token_digest == digest, requests.c.requested_at <= now, requests.c.expires_at > now)
        .with_for_update()
    ).one_or_none()
    if row is None:
        return None
    if row.confirmed_at is not None:
        return "already_confirmed"

    subscriber = db.execute(
        select(_subscribers.c.id, _subscribers.c.unsubscribed_at)
        .where(func.lower(_subscribers.c.email) == row.email)
        .with_for_update()
    ).one_or_none()
    if subscriber is None:
        db.execute(
            insert(_subscribers)
            .values(email=row.email, confirmed=True, subscribed_at=now)
            .on_conflict_do_nothing(index_elements=[_subscribers.c.email])
        )
        subscriber = db.execute(
            select(_subscribers.c.id, _subscribers.c.unsubscribed_at)
            .where(_subscribers.c.email == row.email)
            .with_for_update()
        ).one()
    if subscriber.unsubscribed_at is not None:
        return None
    db.execute(
        update(_subscribers).where(_subscribers.c.id == subscriber.id).values(confirmed=True)
        .returning(_subscribers.c.id)
    ).scalar_one()
    db.execute(
        update(requests).where(requests.c.token_digest == digest).values(confirmed_at=now)
        .returning(requests.c.token_digest)
    ).scalar_one()
    return "confirmed"


def discard_unsent_confirmation(db: Session, token: str) -> bool:
    """Release a reservation only after a known delivery failure, with no change to a confirmed receipt."""
    if not _token.fullmatch(token):
        return False
    return db.execute(
        delete(requests).where(requests.c.token_digest == _digest(token), requests.c.confirmed_at.is_(None))
        .returning(requests.c.email)
    ).scalar_one_or_none() is not None


def expire_pending_confirmations(db: Session, now: datetime) -> int:
    """Remove expired confirmations that never became consent evidence."""
    return db.execute(
        delete(requests).where(requests.c.confirmed_at.is_(None), requests.c.expires_at <= now)
    ).rowcount
