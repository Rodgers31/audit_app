"""User features router — watchlist, alerts, newsletter.

Endpoints:
  GET/POST/DELETE  /api/v1/user/watchlist     — Manage pinned items
  GET              /api/v1/user/alerts        — Get data alerts
  PATCH            /api/v1/user/alerts/:id    — Mark alert as read
  GET              /api/v1/user/export        — Download personal data
  GET              /api/v1/newsletter/consent-notice — Get the active notice
  POST             /api/v1/newsletter/subscribe   — Subscribe (no auth)
  POST             /api/v1/newsletter/confirm — Confirm a request
  POST             /api/v1/newsletter/unsubscribe-request — Request a signed link
  POST              /api/v1/newsletter/unsubscribe-verify — Verify token & unsubscribe
"""

from __future__ import annotations

import hashlib
import logging
import re
import secrets
from collections import OrderedDict
from datetime import datetime, timezone
from threading import BoundedSemaphore, Lock
from typing import List, Literal, Optional

from database import get_db
import supabase_admin
from supabase_admin import SupabaseAdminError
from supabase_auth import get_current_db_user as get_current_user
from supabase_auth import get_verified_account_id
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response, status
from middleware.security import _memory_allows
from models import DataAlert, NewsletterSubscriber, User, WatchlistItem
from pydantic import ConfigDict, BaseModel, EmailStr, Field, SecretStr, StrictBool, ValidationError
from services.account_export import AccountExport, export_account
from services.newsletter_consent import (
    ConsentNotice, Language, Version, begin_confirmation, confirm_subscription, reviewed_newsletter_notices,
)
from services.signup_consent import (
    AcceptedSignupNotice, Digest, Language as SignupLanguage, SignupNotice, TermsAcceptance,
    Version as SignupVersion, reviewed_account_notices, reviewed_signup_notices,
)
from sqlalchemy.orm import Session
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

router = APIRouter(tags=["user-features"])
logger = logging.getLogger(__name__)


# ── Schemas ─────────────────────────────────────────────────────────


class WatchlistItemCreate(BaseModel):
    item_type: str = Field(..., pattern="^(county|national_category|budget_programme)$")
    item_id: str = Field(..., max_length=100)
    label: str = Field(..., max_length=200)
    notify: bool = True


class WatchlistItemOut(BaseModel):
    id: int
    item_type: str
    item_id: str
    label: str
    notify: bool
    created_at: str

    model_config = ConfigDict(from_attributes=True)


class AlertOut(BaseModel):
    id: int
    alert_type: str
    title: str
    body: Optional[str]
    item_type: Optional[str]
    item_id: Optional[str]
    read: bool
    created_at: str

    model_config = ConfigDict(from_attributes=True)


class NewsletterRequest(BaseModel):
    email: EmailStr
    token: Optional[str] = None
    notice_version: Version | None = None
    notice_language: Language | None = None
    notice_sha256: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")


class NewsletterResponse(BaseModel):
    status: str
    message: str


@router.get("/api/v1/user/export", response_model=AccountExport)
def get_account_export(
    response: Response,
    account_id: str = Depends(get_verified_account_id),
    db: Session = Depends(get_db),
):
    """Export only the authenticated caller's saved account data."""
    headers = {"Cache-Control": "private, no-store"}
    try:
        account = export_account(account_id, db)
    except SupabaseAdminError as exc:
        if exc.status_code == 404:
            raise HTTPException(401, "Account is unavailable.", headers=headers) from None
        raise HTTPException(502, "Account data is unavailable.", headers=headers) from None
    except ValidationError:
        raise HTTPException(502, "Account data is unavailable.", headers=headers) from None
    response.headers.update(headers)
    return account


class SignupOffer(BaseModel):
    active: bool
    notice: AcceptedSignupNotice | None = None


class SignupAgreement(BaseModel):
    model_config = ConfigDict(extra="forbid")

    accepted: StrictBool
    notice_version: SignupVersion
    notice_language: SignupLanguage
    notice_sha256: Digest


class SignupIntentRequest(SignupAgreement):
    email: EmailStr


class SignupIntent(BaseModel):
    token: str


_SIGNUP_PRIVATE = {"Cache-Control": "private, no-store"}


def _approved_signup_notice(body: SignupAgreement, notices: tuple[SignupNotice, ...]) -> SignupNotice:
    if not body.accepted:
        raise HTTPException(422, "Registration agreement required.", headers=_SIGNUP_PRIVATE)
    if not notices:
        raise HTTPException(503, "Registration agreement unavailable.", headers=_SIGNUP_PRIVATE)
    notice = next((item for item in notices if item.language == body.notice_language), None)
    if notice and (notice.version, notice.digest()) == (body.notice_version, body.notice_sha256):
        return notice
    raise HTTPException(409, "Registration notice has changed.", headers=_SIGNUP_PRIVATE)


@router.get("/api/v1/signup/consent-notice", response_model=SignupOffer)
def get_signup_consent_notice(
    response: Response,
    language: SignupLanguage = "en",
    purpose: Literal["signup", "account"] = "signup",
):
    response.headers.update(_SIGNUP_PRIVATE)
    notices = reviewed_account_notices() if purpose == "account" else reviewed_signup_notices()
    try:
        active = bool(notices) and supabase_admin.signup_consent_enabled()
    except SupabaseAdminError:
        raise HTTPException(503, "Registration agreement unavailable.", headers=_SIGNUP_PRIVATE) from None
    notice = next((item for item in notices if item.language == language), None) if active else None
    return SignupOffer(active=active, notice=notice.reviewed_payload() if notice else None)


@router.post("/api/v1/signup/consent-intent", response_model=SignupIntent)
def post_signup_consent_intent(body: SignupIntentRequest, response: Response):
    notice = _approved_signup_notice(body, reviewed_signup_notices())
    try:
        token = supabase_admin.issue_signup_intent(body.email, notice.reviewed_payload())
    except SupabaseAdminError:
        token = None
    if not isinstance(token, str) or re.fullmatch(r"[0-9a-f]{64}", token) is None:
        raise HTTPException(503, "Registration agreement unavailable.", headers=_SIGNUP_PRIVATE)
    response.headers.update(_SIGNUP_PRIVATE)
    return SignupIntent(token=token)


@router.post("/api/v1/user/terms-acceptance", response_model=TermsAcceptance)
def post_account_terms_acceptance(
    body: SignupAgreement,
    response: Response,
    account_id: str = Depends(get_verified_account_id),
):
    notice = _approved_signup_notice(body, reviewed_account_notices())
    try:
        receipt = supabase_admin.accept_account_terms(account_id, notice.reviewed_payload())
        if receipt is None:
            raise HTTPException(409, "Registration agreement unavailable.", headers=_SIGNUP_PRIVATE)
        acceptance = TermsAcceptance.model_validate(receipt)
    except (SupabaseAdminError, ValidationError):
        raise HTTPException(503, "Registration agreement unavailable.", headers=_SIGNUP_PRIVATE) from None
    response.headers.update(_SIGNUP_PRIVATE)
    return acceptance


@router.get("/api/v1/user/terms-acceptance", response_model=TermsAcceptance | None)
def get_account_terms_acceptance(
    response: Response, account_id: str = Depends(get_verified_account_id),
):
    try:
        receipt = supabase_admin.account_terms_receipt(account_id)
        acceptance = TermsAcceptance.model_validate(receipt) if receipt is not None else None
    except (SupabaseAdminError, ValidationError):
        raise HTTPException(502, "Account data is unavailable.", headers=_SIGNUP_PRIVATE) from None
    response.headers.update(_SIGNUP_PRIVATE)
    return acceptance


# ── Watchlist ───────────────────────────────────────────────────────


@router.get("/api/v1/user/watchlist", response_model=List[WatchlistItemOut])
def get_watchlist(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return all items in the user's watchlist."""
    items = (
        db.query(WatchlistItem)
        .filter(WatchlistItem.user_id == current_user.id)
        .order_by(WatchlistItem.created_at.desc())
        .all()
    )
    return [
        WatchlistItemOut(
            id=i.id,
            item_type=i.item_type,
            item_id=i.item_id,
            label=i.label,
            notify=i.notify,
            created_at=i.created_at.isoformat(),
        )
        for i in items
    ]


@router.post("/api/v1/user/watchlist", response_model=WatchlistItemOut, status_code=201)
def add_to_watchlist(
    body: WatchlistItemCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Add a county or category to the user's watchlist."""
    existing = (
        db.query(WatchlistItem)
        .filter_by(
            user_id=current_user.id, item_type=body.item_type, item_id=body.item_id
        )
        .first()
    )
    if existing:
        raise HTTPException(status_code=409, detail="Item already in watchlist.")

    item = WatchlistItem(
        user_id=current_user.id,
        item_type=body.item_type,
        item_id=body.item_id,
        label=body.label,
        notify=body.notify,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return WatchlistItemOut(
        id=item.id,
        item_type=item.item_type,
        item_id=item.item_id,
        label=item.label,
        notify=item.notify,
        created_at=item.created_at.isoformat(),
    )


@router.delete("/api/v1/user/watchlist/{item_id}", status_code=204)
def remove_from_watchlist(
    item_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Remove an item from the watchlist."""
    item = (
        db.query(WatchlistItem)
        .filter(WatchlistItem.id == item_id, WatchlistItem.user_id == current_user.id)
        .first()
    )
    if not item:
        raise HTTPException(status_code=404, detail="Watchlist item not found.")
    db.delete(item)
    db.commit()


# ── Alerts ──────────────────────────────────────────────────────────


@router.get("/api/v1/user/alerts", response_model=List[AlertOut])
def get_alerts(
    unread_only: bool = Query(False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return alerts for the current user."""
    q = db.query(DataAlert).filter(DataAlert.user_id == current_user.id)
    if unread_only:
        q = q.filter(DataAlert.read == False)  # noqa: E712
    alerts = q.order_by(DataAlert.created_at.desc()).limit(50).all()
    return [
        AlertOut(
            id=a.id,
            alert_type=a.alert_type,
            title=a.title,
            body=a.body,
            item_type=a.item_type,
            item_id=a.item_id,
            read=a.read,
            created_at=a.created_at.isoformat(),
        )
        for a in alerts
    ]


@router.patch("/api/v1/user/alerts/{alert_id}")
def mark_alert_read(
    alert_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Mark an alert as read."""
    alert = (
        db.query(DataAlert)
        .filter(DataAlert.id == alert_id, DataAlert.user_id == current_user.id)
        .first()
    )
    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found.")
    alert.read = True
    db.commit()
    return {"status": "ok"}


@router.post("/api/v1/user/alerts/read-all")
def mark_all_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Mark all alerts as read."""
    db.query(DataAlert).filter(
        DataAlert.user_id == current_user.id,
        DataAlert.read == False,  # noqa: E712
    ).update({"read": True})
    db.commit()
    return {"status": "ok"}


# ── Newsletter ──────────────────────────────────────────────────────

# The owner took the sign-up box off the site on 1 January 2027 (#937). While
# this is False nobody can be added, by a form or by a confirmation link, and
# everyone who signed up can still leave. A later newsletter turns it on.
SIGN_UPS_OPEN = False


def _refuse_while_closed() -> None:
    if not SIGN_UPS_OPEN:
        raise HTTPException(410, "Newsletter sign-ups are closed.", headers={"Cache-Control": "no-store"})


class _NewsletterDispatch:
    """Bound the newsletter email operation within the admitted single worker."""

    def __init__(self):
        self._key = secrets.token_bytes(32)
        self._recipients = OrderedDict()
        self._outbound = OrderedDict()
        self._lock = Lock()
        self._slots = BoundedSemaphore(3)

    def reserve(self, email: str) -> bool:
        recipient = hashlib.blake2b(email.encode(), key=self._key, digest_size=16).digest()
        with self._lock:
            if not _memory_allows(self._outbound, "newsletter", 12, 60, 1, record=False):
                return False
            if not _memory_allows(self._recipients, recipient, 1, 900, 256):
                return False
            return _memory_allows(self._outbound, "newsletter", 12, 60, 1)

    def deliver(self, email: str) -> None:
        from services.email_service import send_unsubscribe_link_email

        if not self._slots.acquire(blocking=False):
            return
        try:
            send_unsubscribe_link_email(email)
        except Exception:
            logger.warning("Newsletter unsubscribe link dispatch failed")
        finally:
            self._slots.release()

    def request_confirmation(
        self, db: Session, email: str, notice: ConsentNotice, background_tasks: BackgroundTasks,
    ) -> None:
        if not self.reserve(email) or not self._slots.acquire(blocking=False):
            return
        handed_off = False
        try:
            token = begin_confirmation(db, email, notice, datetime.now(timezone.utc))
            db.commit()
            if token is not None:
                logger.info("Newsletter confirmation request recorded")
                background_tasks.add_task(self._deliver_confirmation, email, token, notice.language)
                handed_off = True
        finally:
            if not handed_off:
                self._slots.release()

    def _deliver_confirmation(self, email: str, token: str, language: Language) -> None:
        from services.email_service import send_newsletter_confirmation

        try:
            # An unconfirmed SMTP outcome can still mean the receiver got the
            # link. Keep its reservation valid and let it expire normally.
            if send_newsletter_confirmation(email, token, language):
                logger.info("Newsletter confirmation accepted by SMTP")
            else:
                logger.warning("Newsletter confirmation SMTP acceptance was not confirmed")
        finally:
            self._slots.release()


_unsubscribe_dispatch = _NewsletterDispatch()
_confirmation_dispatch = _NewsletterDispatch()
_CONFIRMATION_REQUEST_MESSAGE = "If this address can subscribe, check your inbox to confirm."
_UNSUBSCRIBE_REQUEST_MESSAGE = "If this address is subscribed, check your inbox for an unsubscribe link."


class NewsletterConsentOffer(BaseModel):
    active: bool
    notice: ConsentNotice | None


class NewsletterConfirmation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: SecretStr


class NewsletterConfirmationReceipt(BaseModel):
    purpose: Literal["newsletter-confirm"] = "newsletter-confirm"
    status: Literal["confirmed", "already_confirmed"]


def _notice_for_language(notices: tuple[ConsentNotice, ...], language: Language) -> ConsentNotice | None:
    return next((notice for notice in notices if notice.language == language), None)


@router.get("/api/v1/newsletter/consent-notice", response_model=NewsletterConsentOffer)
def get_newsletter_consent_notice(response: Response, language: Language = "en"):
    notices = reviewed_newsletter_notices() if SIGN_UPS_OPEN else ()
    response.headers["Cache-Control"] = "no-store"
    return NewsletterConsentOffer(
        active=bool(notices),
        notice=_notice_for_language(notices, language),
    )


@router.post("/api/v1/newsletter/confirm", response_model=NewsletterConfirmationReceipt)
def confirm_newsletter(
    body: NewsletterConfirmation, response: Response, db: Session = Depends(get_db),
):
    _refuse_while_closed()
    headers = {"Cache-Control": "no-store"}
    if not reviewed_newsletter_notices():
        raise HTTPException(503, "Newsletter confirmation is unavailable.", headers=headers)
    _newsletter_key_ready()
    try:
        disposition = confirm_subscription(db, body.token.get_secret_value(), datetime.now(timezone.utc))
        if disposition is not None:
            db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(503, "Newsletter confirmation is unavailable.", headers=headers) from None
    if disposition is None:
        raise HTTPException(403, "Invalid or expired confirmation link.", headers=headers)
    if disposition == "confirmed":
        logger.info("Newsletter subscription confirmed")
    response.headers.update(headers)
    return NewsletterConfirmationReceipt(status=disposition)


def _newsletter_key_ready():
    from config.settings import SigningKeyUnavailable
    from services.email_service import _hmac_key

    try:
        _hmac_key()
    except SigningKeyUnavailable:
        raise HTTPException(
            status_code=503, detail="Newsletter signing is not configured."
        )


@router.post("/api/v1/newsletter/subscribe", response_model=NewsletterResponse)
def subscribe_newsletter(
    body: NewsletterRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """Create one subscription. Retries never enqueue another welcome email."""
    _refuse_while_closed()
    from services.email_service import (
        newsletter_link_origin, send_welcome_email, unsubscribe_email_ready, verify_unsubscribe_token,
    )

    email = body.email.lower()
    notices = reviewed_newsletter_notices()
    if notices or body.notice_version is not None or body.notice_language is not None or body.notice_sha256 is not None:
        notice = _notice_for_language(notices, body.notice_language) if body.notice_language else None
        if (
            notice is None or body.notice_version != notice.version
            or body.notice_sha256 != notice.sha256 or body.token is not None
        ):
            raise HTTPException(409, "Refresh the page and review the current newsletter notice.")
        unavailable = HTTPException(
            503, "Newsletter confirmation is temporarily unavailable.", headers={"Cache-Control": "no-store"},
        )
        if not unsubscribe_email_ready() or newsletter_link_origin() is None:
            raise unavailable
        try:
            _confirmation_dispatch.request_confirmation(db, email, notice, background_tasks)
        except SQLAlchemyError:
            db.rollback()
            raise unavailable from None
        return NewsletterResponse(status="pending", message=_CONFIRMATION_REQUEST_MESSAGE)

    _newsletter_key_ready()
    existing = (
        db.query(NewsletterSubscriber)
        .filter(func.lower(NewsletterSubscriber.email) == email)
        .first()
    )
    if existing:
        if existing.unsubscribed_at:
            if not body.token or not verify_unsubscribe_token(email, body.token):
                raise HTTPException(
                    status_code=403,
                    detail="A signed newsletter link is required to resubscribe.",
                )
            existing.unsubscribed_at = None
            db.commit()
            return NewsletterResponse(
                status="resubscribed", message="Welcome back! You're subscribed again."
            )
        return NewsletterResponse(
            status="already_subscribed", message="This email is already subscribed."
        )

    db.add(NewsletterSubscriber(email=email))
    try:
        db.commit()
    except IntegrityError:
        # The unique email constraint arbitrates simultaneous signup retries.
        db.rollback()
        if not db.query(NewsletterSubscriber).filter_by(email=email).first():
            raise
        return NewsletterResponse(
            status="already_subscribed", message="This email is already subscribed."
        )
    background_tasks.add_task(send_welcome_email, email)
    return NewsletterResponse(
        status="subscribed",
        message="You're subscribed.",
    )


class UnsubscribeVerifyRequest(BaseModel):
    email: EmailStr
    token: str


class UnsubscribeLinkRequest(BaseModel):
    email: EmailStr


@router.post(
    "/api/v1/newsletter/unsubscribe-request",
    response_model=NewsletterResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def request_unsubscribe_link(
    body: UnsubscribeLinkRequest,
    response: Response,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """Return the same receipt whether or not delivery was eligible."""
    from services.email_service import unsubscribe_email_ready

    unavailable = HTTPException(
        status_code=503,
        detail="This request is temporarily unavailable. Please try again.",
        headers={"Cache-Control": "no-store"},
    )
    if not unsubscribe_email_ready():
        raise unavailable

    email = body.email.lower()
    try:
        subscriber = (
            db.query(NewsletterSubscriber.id)
            .filter(func.lower(NewsletterSubscriber.email) == email, NewsletterSubscriber.unsubscribed_at.is_(None))
            .first()
        )
    except SQLAlchemyError:
        logger.warning("Newsletter unsubscribe request lookup unavailable")
        raise unavailable from None

    if subscriber and _unsubscribe_dispatch.reserve(email):
        background_tasks.add_task(_unsubscribe_dispatch.deliver, email)
    response.headers["Cache-Control"] = "no-store"
    return NewsletterResponse(status="requested", message=_UNSUBSCRIBE_REQUEST_MESSAGE)


@router.post("/api/v1/newsletter/unsubscribe-verify", response_model=NewsletterResponse)
def unsubscribe_verify(body: UnsubscribeVerifyRequest, db: Session = Depends(get_db)):
    """Token-verified unsubscribe — called from the email unsubscribe link."""
    from datetime import datetime, timezone

    from services.email_service import verify_unsubscribe_token

    _newsletter_key_ready()
    if not verify_unsubscribe_token(body.email, body.token):
        raise HTTPException(
            status_code=403, detail="Invalid or expired unsubscribe link."
        )

    existing = (
        db.query(NewsletterSubscriber)
        .filter(func.lower(NewsletterSubscriber.email) == body.email.lower())
        .first()
    )
    if not existing:
        return NewsletterResponse(
            status="not_found", message="Email not found in subscriber list."
        )
    if existing.unsubscribed_at:
        return NewsletterResponse(
            status="already_unsubscribed", message="You're already unsubscribed."
        )
    existing.unsubscribed_at = datetime.now(timezone.utc)
    db.commit()
    return NewsletterResponse(
        status="unsubscribed", message="You've been unsubscribed. Sorry to see you go!"
    )
