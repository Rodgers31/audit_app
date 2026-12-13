"""Durable single-recipient delivery with conservative SMTP handoff semantics."""

from contextlib import suppress
from datetime import timedelta
from email.message import EmailMessage
from email.utils import formatdate
import smtplib
import ssl
from uuid import uuid4

from sqlalchemy import func, select, update

from config.settings import settings
from county_follow_models import CountyFollowEmailDelivery, CountyFollowEmailPreference, CountyFollowErasureHold, CountyFollowPublication
from models import Entity
from seeding.source_observations import SourceObservationUnavailable
from services.county_follow_consent import current_watch_id, has_current_notice, launch_day, mailbox_binding, verified_email
from services.county_follow_publications import verified_county_report
from services.county_follow_privacy import has_erasure_hold, holds_ready, lock_account
from services.county_identity import legacy_county_route_id
from supabase_admin import SupabaseAdminError

MAX_ATTEMPTS = 3
CLAIM_WINDOW = timedelta(minutes=2)


def smtp_connection():
    server = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15)
    try:
        server.starttls(context=ssl.create_default_context())
        server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
    except BaseException:
        with suppress(OSError, smtplib.SMTPException):
            server.close()
        raise
    return server


def _smtp_result(code):
    return "retry" if isinstance(code, int) and 400 <= code < 500 else "failed"


def smtp_send(message, *, connect=smtp_connection):
    """Retry explicit refusals only, never an uncertain post-DATA handoff."""
    try:
        server = connect()
    except smtplib.SMTPResponseException as error:
        return _smtp_result(error.smtp_code)
    except (OSError, smtplib.SMTPException):
        return "retry"
    try:
        refused = server.send_message(message)
        if refused:
            return _smtp_result(next(iter(refused.values()))[0])
        return "sent"
    except smtplib.SMTPRecipientsRefused as error:
        return _smtp_result(next(iter(error.recipients.values()), (550, None))[0])
    except (smtplib.SMTPSenderRefused, smtplib.SMTPDataError) as error:
        return _smtp_result(error.smtp_code)
    except (OSError, smtplib.SMTPException):
        return "uncertain"
    finally:
        with suppress(OSError, smtplib.SMTPException):
            server.close()


def claim_next(db):
    delivery = CountyFollowEmailDelivery
    now = db.scalar(select(func.clock_timestamp()))
    # A vanished worker may already have handed off to SMTP. Replaying such
    # a claim could deliver twice, so record uncertainty and leave it terminal.
    db.execute(update(delivery).where(delivery.status == "sending", delivery.available_at <= now)
               .values(status="uncertain", claim=None, last_result="claim_expired"))
    preference = CountyFollowEmailPreference
    held = select(CountyFollowErasureHold.account_id).join(
        preference, preference.account_id == CountyFollowErasureHold.account_id,
    ).where(preference.id == delivery.preference_id).exists()
    row = db.scalar(select(delivery).where(delivery.status == "queued", delivery.available_at <= now, ~held)
                    .order_by(delivery.available_at, delivery.id).limit(1).with_for_update(skip_locked=True))
    if row is None:
        return None
    row.claim = uuid4()
    row.attempts += 1
    row.status = "sending"
    row.available_at = now + CLAIM_WINDOW
    return row.id, row.claim


def _finish(db, delivery, outcome, reason):
    delivery.last_result = reason
    delivery.claim = None
    if outcome == "retry" and delivery.attempts < MAX_ATTEMPTS:
        delivery.status = "queued"
        delay = timedelta(minutes=1 if delivery.attempts == 1 else 5)
        delivery.available_at = db.scalar(select(func.clock_timestamp())) + delay
    else:
        delivery.status = "failed" if outcome == "retry" else outcome
    return delivery.status


def _message(delivery, publication, county, email):
    message = EmailMessage()
    message["To"] = email
    message["From"] = settings.SMTP_FROM or settings.SMTP_USER
    message["Date"] = formatdate(usegmt=True)
    message["Message-ID"] = f"<county-report-{delivery.id}@auditgava.com>"
    kind = "budget" if publication.series == "budget" else "audit"
    message["Subject"] = f"New {county.canonical_name} {kind} report"
    county_url = f"https://www.auditgava.com/counties/{legacy_county_route_id(county.canonical_name)}"
    message.set_content(
        f"A new {kind} report for {county.canonical_name} was published on "
        f"{publication.published_on.isoformat()}.\n\n"
        f"Read the source and reporting period:\n{publication.report_url}\n\n"
        "To stop these emails, turn them off in the county’s Follow settings or unfollow it:\n"
        f"{county_url}\n"
    )
    return message


def _process_claim(db, claim, send):
    identity, token = claim
    account = db.scalar(select(CountyFollowEmailPreference.account_id).join(
        CountyFollowEmailDelivery, CountyFollowEmailDelivery.preference_id == CountyFollowEmailPreference.id,
    ).where(CountyFollowEmailDelivery.id == identity))
    if account is None:
        return "unclaimed"
    lock_account(db, account)
    delivery = db.get(CountyFollowEmailDelivery, identity, with_for_update=True)
    if delivery is None or delivery.status != "sending" or delivery.claim != token:
        return "unclaimed"
    now = db.scalar(select(func.clock_timestamp()))
    if delivery.available_at <= now:
        return _finish(db, delivery, "uncertain", "claim_expired")
    launch = launch_day()
    if launch is None or has_erasure_hold(db, account):
        # A pause or hold can take effect after claiming the row. Since
        # SMTP has not been attempted, restore the unused attempt.
        delivery.status, delivery.claim = "queued", None
        delivery.attempts -= 1
        delivery.available_at = now
        return "paused"
    publication = db.get(CountyFollowPublication, delivery.publication_id, with_for_update={"read": True})
    preference = db.get(CountyFollowEmailPreference, delivery.preference_id, with_for_update=True)
    if (publication is None or publication.withdrawn_at is not None or publication.document_id is None
            or preference is None or preference.opted_out_at is not None
            or preference.county_id != publication.county_id
            or preference.consented_at != delivery.consented_at
            or not has_current_notice(preference)):
        return _finish(db, delivery, "suppressed", "consent_or_publication_withdrawn")
    if publication.published_on < launch:
        return _finish(db, delivery, "suppressed", "publication_precedes_launch")
    county = db.get(Entity, publication.county_id)
    try:
        report = verified_county_report(
            db, county_id=publication.county_id,
            domain="counties_budget" if publication.series == "budget" else "audits",
            document_id=publication.document_id, record_id=publication.source_record_id,
        )
        if report.document_digest != publication.document_digest or report.report_url != publication.report_url:
            return _finish(db, delivery, "suppressed", "publication_changed")
        email = verified_email(preference.account_id)
        if (not email or mailbox_binding(preference.account_id, email) != preference.email_binding
                or current_watch_id(account_id=preference.account_id, county=county) != preference.watchlist_id):
            return _finish(db, delivery, "suppressed", "email_or_follow_changed")
    except SourceObservationUnavailable as error:
        return _finish(db, delivery, "retry" if error.operational else "suppressed", "publication_unavailable")
    except SupabaseAdminError as error:
        return _finish(db, delivery, "suppressed" if error.status_code == 404 else "retry", "auth_lookup_unavailable")
    message = _message(delivery, publication, county, email)
    # The report and account checks can outlast the lease.
    if delivery.available_at <= db.scalar(select(func.clock_timestamp())):
        return _finish(db, delivery, "uncertain", "claim_expired")
    outcome = send(message)
    if outcome not in ("sent", "retry", "failed", "uncertain"):
        outcome = "uncertain"
    return _finish(db, delivery, outcome, f"smtp_{outcome}")


def deliver_next(factory, *, send=smtp_send):
    """Claim durably before network I/O. Serialize explicit opt-out with send."""
    if launch_day() is None:
        return "disabled"
    with factory.begin() as db:
        if not holds_ready(db):
            return "disabled"
        claim = claim_next(db)
    if claim is None:
        return "empty"
    with factory.begin() as db:
        return _process_claim(db, claim, send)
