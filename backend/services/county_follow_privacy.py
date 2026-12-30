"""Owner-readable county email data and cross-store erasure fencing."""

from datetime import date, datetime
from hashlib import sha256
import os
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import func, select, text

from county_follow_models import CountyFollowEmailDelivery, CountyFollowEmailPreference, CountyFollowErasureHold, CountyFollowPublication
from models import Entity


class CountyEmailDeliveryExport(BaseModel):
    report_type: str
    period_start: date
    period_end: date
    published_on: date
    report_accepted_at: datetime
    status: str


class CountyEmailPreferenceExport(BaseModel):
    county: str
    notice_version: str
    notice_language: str
    consented_at: datetime
    opted_out_at: datetime | None
    opted_out: bool
    deliveries: list[CountyEmailDeliveryExport]


def table_ready(db, name):
    return db.get_bind().dialect.name == "postgresql" and bool(
        db.scalar(text("SELECT to_regclass(:relation)"), {"relation": f"public.{name}"})
    )


def holds_ready(db):
    return table_ready(db, CountyFollowErasureHold.__tablename__)


def lock_account(db, account_id):
    # Acquire before any preference or delivery row lock in a transaction.
    scope = sha256(f"county-follow-account:{account_id}".encode()).digest()
    key = int.from_bytes(scope[:8], "big", signed=True)
    db.execute(select(func.pg_advisory_xact_lock(key)))


def has_erasure_hold(db, account_id):
    return holds_ready(db) and db.get(CountyFollowErasureHold, account_id, populate_existing=True) is not None


def export_county_email(db, owner: str):
    if not table_ready(db, CountyFollowEmailPreference.__tablename__):
        return None
    account = UUID(owner)
    prefs = CountyFollowEmailPreference
    rows = db.execute(select(prefs, Entity.canonical_name)
                      .join(Entity, Entity.id == prefs.county_id)
                      .where(prefs.account_id == account)
                      .order_by(Entity.canonical_name, prefs.id)).all()
    if not rows:
        return None
    exported = {
        pref.id: CountyEmailPreferenceExport(
            county=name, notice_version=pref.notice_version, notice_language=pref.notice_language,
            consented_at=pref.consented_at, opted_out_at=pref.opted_out_at,
            opted_out=pref.opted_out_at is not None, deliveries=[],
        )
        for pref, name in rows
    }
    delivery, publication = CountyFollowEmailDelivery, CountyFollowPublication
    history = db.execute(select(delivery.preference_id, delivery.status, publication.series,
                                publication.period_start, publication.period_end,
                                publication.published_on, publication.accepted_at)
                         .join(publication, publication.id == delivery.publication_id)
                         .join(prefs, prefs.id == delivery.preference_id)
                         .where(prefs.account_id == account, delivery.preference_id.in_(exported))
                         .order_by(publication.accepted_at, delivery.id))
    report_types = {"budget": "County budget", "audit_executive": "County executive audit",
                    "audit_assembly": "County assembly audit"}
    for pref_id, status, series, start, end, published, accepted in history:
        exported[pref_id].deliveries.append(CountyEmailDeliveryExport(
            report_type=report_types[series], period_start=start, period_end=end,
            published_on=published, report_accepted_at=accepted, status=status,
        ))
    return list(exported.values())


def erasure_integration_enabled():
    return os.getenv("COUNTY_FOLLOW_ACCOUNT_ERASURE_ENABLED") == "true"
