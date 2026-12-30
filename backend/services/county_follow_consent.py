"""Account-scoped county email consent, independent of newsletter membership."""

from datetime import date, datetime, timezone
import hashlib
import hmac
import os
from uuid import UUID

from pydantic import EmailStr, TypeAdapter, ValidationError
from sqlalchemy import func, select

from config.settings import SigningKeyUnavailable, settings
from county_follow_models import CountyFollowEmailPreference
from services.county_identity import legacy_county_route_id
from services.county_follow_privacy import erasure_integration_enabled, has_erasure_hold, holds_ready, lock_account, table_ready
from services.email_service import _smtp_configured
import supabase_admin

NOTICE_VERSION = "county-report-email-v1"
NOTICE = {
    "en": "Email me when a new audit or budget report is published for this county. I can turn these emails off or unfollow the county at any time.",
    "sw": "Nitumie barua pepe ripoti mpya ya ukaguzi au bajeti ya kaunti hii inapochapishwa. Ninaweza kuzima barua pepe hizi au kuacha kufuatilia kaunti wakati wowote.",
    "plain": "Email me when this county has a new audit or budget report. I can turn these emails off or stop following the county at any time.",
}
_EMAIL = TypeAdapter(EmailStr)


def launch_day():
    if (os.getenv("COUNTY_FOLLOW_EMAIL_ENABLED") != "true" or not erasure_integration_enabled()
            or not _smtp_configured()):
        return None
    try:
        raw = os.getenv("COUNTY_FOLLOW_EMAIL_LAUNCH_DATE", "")
        parsed = date.fromisoformat(raw)
        settings.SECRET_KEY
    except (ValueError, SigningKeyUnavailable):
        return None
    return parsed if parsed.isoformat() == raw else None


def storage_ready(db):
    return table_ready(db, CountyFollowEmailPreference.__tablename__)


def verified_email(account_id):
    """Read the mailbox from Auth itself. Trust neither a request nor a local flag."""
    account = supabase_admin.get_user(str(account_id))
    try:
        if UUID(account["id"]) != account_id or account.get("deleted_at"):
            return None
        now = datetime.now(timezone.utc)
        if account.get("banned_until") and datetime.fromisoformat(account["banned_until"]) > now:
            return None
        verified = datetime.fromisoformat(account["email_confirmed_at"])
        if verified.utcoffset() is None or verified > now:
            return None
        return _EMAIL.validate_python(account["email"])
    except (KeyError, ValueError, TypeError, ValidationError):
        return None


def mailbox_binding(account_id, email):
    value = f"county-follow-email-v1:{account_id}:{email.casefold()}".encode()
    return hmac.new(settings.SECRET_KEY.encode(), value, hashlib.sha256).hexdigest()


def preference(db, *, account_id, county_id, lock=False):
    query = select(CountyFollowEmailPreference).where(
        CountyFollowEmailPreference.account_id == account_id,
        CountyFollowEmailPreference.county_id == county_id,
    ).execution_options(populate_existing=True)
    return db.scalar(query.with_for_update() if lock else query)


def current_watch_id(*, account_id, county):
    identity = str(account_id)
    # Match the same stable legacy route used by the county Follow control.
    route_id = legacy_county_route_id(county.canonical_name)
    if not route_id:
        return None
    rows = supabase_admin._raw_request(
        "GET", supabase_admin._rest_url("/watchlist_items"),
        params={"select": "id,user_id,item_type,item_id", "user_id": f"eq.{identity}",
                "item_type": "eq.county", "item_id": f"eq.{route_id}", "limit": 2},
    )
    if not isinstance(rows, list) or len(rows) > 1:
        raise supabase_admin.SupabaseAdminError(502, None)
    if not rows:
        return None
    row = rows[0]
    supabase_admin._verify_account_record(row, "user_id", identity)
    watch_id = row.get("id")
    if row.get("item_type") != "county" or row.get("item_id") != route_id or type(watch_id) is not int or not 0 < watch_id <= 2**63 - 1:
        raise supabase_admin.SupabaseAdminError(502, None)
    return watch_id


def notice_digest(language):
    return hashlib.sha256(NOTICE[language].encode()).hexdigest()


def has_current_notice(receipt):
    return (
        receipt.notice_version == NOTICE_VERSION
        and receipt.notice_language in NOTICE
        and receipt.notice_digest == notice_digest(receipt.notice_language)
    )


def get_status(db, *, account_id, county):
    if not storage_ready(db):
        return "unavailable"
    existing = preference(db, account_id=account_id, county_id=county.id)
    if launch_day() is None or not holds_ready(db) or has_erasure_hold(db, account_id):
        return "paused" if existing is not None and existing.opted_out_at is None else "unavailable"
    email = verified_email(account_id)
    if not email:
        return "email_unverified"
    watch_id = current_watch_id(account_id=account_id, county=county)
    if watch_id is None:
        return "follow_required"
    if (existing is not None and existing.opted_out_at is None and existing.watchlist_id == watch_id
            and existing.email_binding == mailbox_binding(account_id, email)):
        return "on" if has_current_notice(existing) else "notice_changed"
    return "off"


def save_preference(db, *, account_id, county, subscribe, notice_version=None, language="en", digest=None):
    if not storage_ready(db):
        return "unavailable"
    # Account erasure and delivery acquire this same lock first. Unlike a
    # preference row lock, it also fences the first concurrent opt-in.
    lock_account(db, account_id)
    existing = preference(db, account_id=account_id, county_id=county.id, lock=True)
    if not subscribe:
        if existing is not None and existing.opted_out_at is None:
            existing.opted_out_at = db.scalar(select(func.clock_timestamp()))
        return "off"
    if launch_day() is None or not holds_ready(db) or has_erasure_hold(db, account_id):
        return "unavailable"
    if notice_version != NOTICE_VERSION or digest != notice_digest(language):
        return "notice_changed"
    email = verified_email(account_id)
    if not email:
        return "email_unverified"
    watch_id = current_watch_id(account_id=account_id, county=county)
    if watch_id is None:
        return "follow_required"
    binding = mailbox_binding(account_id, email)
    if (existing is not None and existing.opted_out_at is None and existing.watchlist_id == watch_id
            and existing.email_binding == binding and has_current_notice(existing)):
        return "on"
    if existing is None:
        existing = CountyFollowEmailPreference(account_id=account_id, county_id=county.id)
        db.add(existing)
    existing.watchlist_id = watch_id
    existing.email_binding = binding
    existing.consented_at = db.scalar(select(func.clock_timestamp()))
    existing.notice_version = NOTICE_VERSION
    existing.notice_language = language
    existing.notice_digest = digest
    existing.opted_out_at = None
    return "on"
