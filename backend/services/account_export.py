"""The portable view of an authenticated account's personal data."""

from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, model_serializer
from sqlalchemy import func
from sqlalchemy.orm import Session

from models import NewsletterSubscriber
from services.county_follow_privacy import CountyEmailPreferenceExport, export_county_email
from services.newsletter_consent import (
    consented_digest_recipients, has_current_confirmation_request, reviewed_newsletter_notices,
)
from services.signup_consent import TermsAcceptance
from supabase_admin import account_terms_receipt, get_account_records


class ProfileExport(BaseModel):
    id: str
    email: str | None
    display_name: str | None
    created_at: datetime
    terms_acceptance: TermsAcceptance | None = None


class WatchlistExport(BaseModel):
    id: int
    item_type: str
    item_id: str
    label: str
    notify: bool | None
    created_at: datetime | None


class AlertExport(BaseModel):
    id: int
    alert_type: str
    title: str
    body: str | None
    item_type: str | None
    item_id: str | None
    read: bool | None
    created_at: datetime | None


class AccountExport(BaseModel):
    profile: ProfileExport
    watchlist: list[WatchlistExport]
    alerts: list[AlertExport]
    newsletter_status: Literal[
        "subscribed", "unsubscribed", "not_subscribed", "unverified_email",
        "confirmation_pending", "confirmation_required",
    ]

    county_follow_email: list[CountyEmailPreferenceExport] | None = None

    @model_serializer(mode="wrap")
    def serialize_account(self, handler):
        data = handler(self)
        if self.county_follow_email is None:
            data.pop("county_follow_email", None)
        return data


class AccountAuthRecord(BaseModel):
    email: str | None = None
    email_confirmed_at: datetime | None = None
    created_at: datetime


def export_account(user_id: str, db: Session) -> AccountExport:
    auth_record, profile, watchlist, alerts = get_account_records(user_id)
    user = AccountAuthRecord.model_validate(auth_record)
    receipt = account_terms_receipt(user_id) if user.email_confirmed_at else None
    newsletter_status = "unverified_email"
    if user.email and user.email_confirmed_at:
        # Newsletter records live in the data DB and are keyed on the current email.
        # The verified auth record is the only authority for this lookup.
        address = user.email.lower()
        subscriptions = (
            db.query(NewsletterSubscriber.unsubscribed_at)
            .filter(func.lower(NewsletterSubscriber.email) == address)
            .all()
        )
        if reviewed_newsletter_notices():
            if subscriptions and all(row.unsubscribed_at is not None for row in subscriptions):
                newsletter_status = "unsubscribed"
            elif db.execute(
                consented_digest_recipients().where(func.lower(NewsletterSubscriber.email) == address)
            ).scalar_one_or_none() is not None:
                newsletter_status = "subscribed"
            elif has_current_confirmation_request(db, address, datetime.now(timezone.utc)):
                newsletter_status = "confirmation_pending"
            else:
                newsletter_status = "confirmation_required" if subscriptions else "not_subscribed"
        elif not subscriptions:
            newsletter_status = "not_subscribed"
        elif any(row.unsubscribed_at is None for row in subscriptions):
            newsletter_status = "subscribed"
        else:
            newsletter_status = "unsubscribed"

    return AccountExport(
        profile=ProfileExport(
            id=user_id,
            email=user.email,
            display_name=profile.get("display_name") if profile else None,
            created_at=user.created_at,
            terms_acceptance=TermsAcceptance.model_validate(receipt) if receipt is not None else None,
        ),
        watchlist=[WatchlistExport.model_validate(row) for row in watchlist],
        alerts=[AlertExport.model_validate(row) for row in alerts],
        newsletter_status=newsletter_status,
        county_follow_email=export_county_email(db, user_id),
    )
