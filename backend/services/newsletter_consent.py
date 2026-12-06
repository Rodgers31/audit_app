"""Purpose-bound newsletter confirmation and durable notice receipts."""

import hashlib
import hmac
import json
import re
import secrets
from datetime import datetime, timedelta
from typing import Annotated, Literal

from pydantic import BaseModel, EmailStr, StringConstraints, TypeAdapter, computed_field
from sqlalchemy import (
    CheckConstraint, Column, DateTime, MetaData, String, Table, Text, delete, func, select, update,
)
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from config.settings import settings
from models import NewsletterSubscriber
from services.email_service import _hmac_key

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
_subscribers = NewsletterSubscriber.__table__
_email = TypeAdapter(EmailStr)
_token = re.compile(r"[A-Za-z0-9_-]{43}")
Language = Literal["en", "sw", "plain"]
Version = Annotated[str, StringConstraints(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9._-]+$")]


class ConsentNotice(BaseModel, frozen=True):
    """The caller selects the server's reviewed notice, including the displayed text and language."""

    version: Version
    language: Language
    wording: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3000)]
    privacy_version: Version
    privacy_label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    privacy_path: Annotated[str, StringConstraints(pattern=r"^/privacy/[A-Za-z0-9][A-Za-z0-9._-]{0,79}$")]

    @computed_field
    @property
    def sha256(self) -> str:
        content = json.dumps([
            self.version, self.language, self.wording, self.privacy_version, self.privacy_label, self.privacy_path,
        ], ensure_ascii=False, separators=(",", ":"))
        return hashlib.sha256(content.encode("utf-8")).hexdigest()


# The deployment switch stays off until the owner approves this exact notice
# and the intended host's receipt storage, link origin and expiry are verified.
_NOTICES = tuple(
    ConsentNotice(
        version="2026-12-06-v1", language=language, wording=wording,
        privacy_version="2026-10-22-sentry-disclosure", privacy_label=privacy_label,
        privacy_path="/privacy/2026-10-22-sentry-disclosure",
    )
    for language, wording, privacy_label in (
        ("en", "Use your own email address. We’ll send a link to confirm. You can unsubscribe at any time.", "Privacy policy"),
        ("sw", "Tumia anwani yako ya barua pepe. Tutakutumia kiungo cha kuthibitisha usajili. Unaweza kujiondoa wakati wowote.", "Sera ya faragha"),
        ("plain", "Use your own email. We’ll send you a link to join. You can leave the list at any time.", "Privacy policy"),
    )
)


def reviewed_newsletter_notices() -> tuple[ConsentNotice, ...]:
    return _NOTICES if settings.NEWSLETTER_CONFIRMATION_ENABLED else ()


def _digest(token: str) -> str:
    return hmac.new(
        _hmac_key(), b"auditgava:newsletter-confirm:v1\0" + token.encode("ascii"), hashlib.sha256,
    ).hexdigest()


def begin_confirmation(db: Session, email: str, notice: ConsentNotice, now: datetime) -> str | None:
    """Reserve one link and its notice. Deliver only after the caller commits."""
    address = _email.validate_python(email).lower()
    if len(address) > 254:
        raise ValueError("Newsletter address is too long")
    if db.get_bind().dialect.name == "postgresql":
        # Serialize normalized addresses across wording revisions and languages.
        lock = hashlib.sha256(f"newsletter-confirm:{address}".encode()).digest()
        db.execute(select(func.pg_advisory_xact_lock(int.from_bytes(lock[:8], "big", signed=True))))
    existing = db.execute(
        select(_subscribers.c.unsubscribed_at).where(func.lower(_subscribers.c.email) == address)
    ).all()
    # Legacy duplicates can differ only by email casing. An ambiguous or
    # opted-out address stays suppressed until a reviewed transition exists.
    if len(existing) > 1 or any(row.unsubscribed_at is not None for row in existing):
        return None
    if db.scalar(select(
        select(requests.c.email).where(
            requests.c.email == address,
            requests.c.confirmed_at.is_not(None) | (requests.c.expires_at > now),
        ).exists(),
    )):
        return None

    token = secrets.token_urlsafe(32)
    fields = {
        "language": notice.language,
        "wording": notice.wording,
        "privacy_version": notice.privacy_version,
        "privacy_label": notice.privacy_label,
        "privacy_path": notice.privacy_path,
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
    subscribers = db.execute(
        select(_subscribers.c.id, _subscribers.c.confirmed, _subscribers.c.unsubscribed_at)
        .where(func.lower(_subscribers.c.email) == row.email)
        .with_for_update()
    ).all()
    if len(subscribers) > 1:
        return None
    if row.confirmed_at is not None:
        if subscribers and subscribers[0].confirmed and subscribers[0].unsubscribed_at is None:
            return "already_confirmed"
        return None
    if subscribers:
        subscriber = subscribers[0]
    else:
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


def expire_pending_confirmations(db: Session, now: datetime) -> int:
    """Remove unconfirmed requests 30 days after collection."""
    return db.execute(
        delete(requests).where(
            requests.c.confirmed_at.is_(None),
            requests.c.requested_at <= now - timedelta(days=30),
            requests.c.expires_at <= now,
        )
    ).rowcount


def consented_digest_recipients():
    """Select only active subscriber addresses supported by a confirmation receipt."""
    duplicate = _subscribers.alias("duplicate_subscriber")
    return select(_subscribers.c.email).where(
        _subscribers.c.confirmed.is_(True),
        _subscribers.c.unsubscribed_at.is_(None),
        select(requests.c.email)
        .where(requests.c.email == func.lower(_subscribers.c.email), requests.c.confirmed_at.is_not(None))
        .exists(),
        ~select(duplicate.c.id)
        .where(
            func.lower(duplicate.c.email) == func.lower(_subscribers.c.email),
            duplicate.c.id != _subscribers.c.id,
        )
        .exists(),
    )


def has_current_confirmation_request(db: Session, address: str, now: datetime) -> bool:
    return db.execute(select(
        select(requests.c.email).where(
            requests.c.email == address,
            requests.c.requested_at <= now,
            requests.c.expires_at > now,
            requests.c.confirmed_at.is_(None),
        ).exists(),
    )).scalar_one()
