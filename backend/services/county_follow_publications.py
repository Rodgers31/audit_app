"""Enqueue county emails from the same source authority as exact public views."""

from dataclasses import dataclass
from datetime import date
import re
from zoneinfo import ZoneInfo

from sqlalchemy import func, literal, select
from sqlalchemy.dialects.postgresql import insert

from county_follow_models import CountyFollowEmailDelivery, CountyFollowEmailPreference, CountyFollowPublication
from models import BudgetLine, Entity, SourceDocument
from seeding.native_report_authority import KEY
from seeding.native_report_observations import current_native_report
from seeding.source_observations import SourceObservationUnavailable, current_county_evidence
from services.county_follow_consent import launch_day, storage_ready
from services.county_follow_privacy import holds_ready
from services.county_identity import official_county_code, resolve_official_county_entity
from services.public_report_view import report_view_url
from social.generation.authority import current_report_authority
from social.generation.contracts import SourceObservation

PUBLISHER_ZONE = ZoneInfo("Africa/Nairobi")


class InvalidAuditBinding(SourceObservationUnavailable):
    def __init__(self):
        super().__init__("Audit binding cannot be read")
        self.operational = True


@dataclass(frozen=True)
class CountyReport:
    county_id: int
    series: str
    period_start: date
    period_end: date
    published_on: date
    document_id: int
    document_digest: str
    report_url: str
    source_record_id: int | None


def _audit_series(auditee, county):
    match = re.fullmatch(r"County (Executive|Assembly) of (.+)", auditee, re.IGNORECASE)
    if match is None:
        match = re.fullmatch(r"(.+ County) (Executive|Assembly)", auditee, re.IGNORECASE)
        kind, name = (match[2], match[1]) if match else (None, None)
    else:
        kind, name = match.groups()
    if not kind or official_county_code(name) != official_county_code(county.canonical_name):
        raise SourceObservationUnavailable("Exact county auditee required")
    return f"audit_{kind.casefold()}"


def verified_county_report(db, *, county_id, domain, document_id, record_id=None, lock=False):
    county = db.get(Entity, county_id, populate_existing=True)
    code = official_county_code(county.canonical_name) if county else None
    identified = resolve_official_county_entity(db, code)
    if identified is None or identified.id != county_id:
        raise SourceObservationUnavailable("Canonical county required")
    if domain == "counties_budget":
        row = db.get(BudgetLine, record_id, populate_existing=True) if record_id else None
        if row is None or row.source_document_id != document_id or row.entity_id != county_id:
            raise SourceObservationUnavailable("Exact county budget record required")
        jobs = [entry["ingestion_job_id"] for entry in row.provenance or ()
                if isinstance(entry, dict) and entry.get("data_quality") == "official"
                and type(entry.get("ingestion_job_id")) is int and entry["ingestion_job_id"] > 0]
        if not jobs:
            raise SourceObservationUnavailable("Exact record ingestion lineage unavailable")
        job = max(jobs)
        if lock and current_report_authority(db, record_id, job, lock=True) is None:
            raise SourceObservationUnavailable("Current county report authority unavailable")
        raw = current_county_evidence(db, record_id=record_id, ingestion_id=job, report=True)
        series = "budget"
    elif domain == "audits" and record_id is None:
        doc = db.get(SourceDocument, document_id, populate_existing=True)
        metadata = doc.meta if doc and isinstance(doc.meta, dict) else {}
        if KEY not in metadata:
            raise SourceObservationUnavailable("Exact audit publication evidence required")
        bindings = metadata.get(KEY)
        if not isinstance(bindings, dict):
            raise InvalidAuditBinding()
        if domain not in bindings:
            raise SourceObservationUnavailable("Exact audit publication evidence required")
        binding = bindings[domain]
        if not isinstance(binding, dict):
            raise InvalidAuditBinding()
        ext_id, job_id = binding.get("extraction_id"), binding.get("ingestion_id")
        if any(type(value) is not int or not 0 < value <= 2147483647 for value in (ext_id, job_id)):
            raise InvalidAuditBinding()
        raw = current_native_report(db, ext_id, job_id, domain=domain, lock=lock)
        series = _audit_series(raw["report"]["entity"], county)
    else:
        raise SourceObservationUnavailable("County audit or budget report required")

    observation = SourceObservation.model_validate(raw)
    report = observation.report
    if (not observation.committed or observation.fixture or observation.quarantined or not observation.publishable
            or observation.correction_pending or report is None or report.source_document_id != document_id
            or report.published_on is None or report.published_on < report.period_end
            or getattr(report, "evidence_kind", None) == "publisher_catalogue"):
        raise SourceObservationUnavailable("Accepted publisher publication day required")
    return CountyReport(
        county_id, series, report.period_start, report.period_end, report.published_on,
        document_id, report.document_checksum, report_view_url(observation), record_id,
    )


def accept_publication(db, *, county_id, domain, document_id, record_id=None):
    """Validate and accept a public release, atomically deduplicating its cohort."""
    from sqlalchemy import and_

    launch = launch_day()
    if launch is None or not storage_ready(db) or not holds_ready(db):
        return "disabled", 0
    # Serialize acceptance for this county separately from the opt-in row lock.
    db.scalar(select(func.pg_advisory_xact_lock(157090733, county_id)))
    report = verified_county_report(
        db, county_id=county_id, domain=domain, document_id=document_id, record_id=record_id, lock=True,
    )
    now = db.scalar(select(func.clock_timestamp()))
    if not launch <= report.published_on <= now.astimezone(PUBLISHER_ZONE).date():
        return "backfill", 0
    current = db.scalar(select(CountyFollowPublication).where(
        CountyFollowPublication.county_id == county_id, CountyFollowPublication.series == report.series,
        CountyFollowPublication.period_start == report.period_start, CountyFollowPublication.period_end == report.period_end,
    ).with_for_update())
    if current:
        if current.document_digest == report.document_digest and current.report_url == report.report_url:
            return "replay", 0
        if current.withdrawn_at is None:
            current.withdrawn_at = now
        return "correction", 0
    head = db.execute(select(CountyFollowPublication.period_end, CountyFollowPublication.published_on).where(
        CountyFollowPublication.county_id == county_id, CountyFollowPublication.series == report.series,
    ).order_by(CountyFollowPublication.period_end.desc()).limit(1)).one_or_none()
    if head and (report.period_end <= head.period_end or report.published_on < head.published_on):
        return "backfill", 0
    publication = CountyFollowPublication(**report.__dict__, accepted_at=now)
    db.add(publication)
    db.flush()
    preference = CountyFollowEmailPreference
    # A hold pauses dispatch. Preserve queued releases if Auth later confirms
    # a definitive refusal. Key-share avoids selecting a preference concurrently
    # erased by the hard-delete transaction.
    recipients = (
        select(literal(publication.id), preference.id, preference.consented_at, literal("queued"),
               literal(0), literal(now))
        .where(and_(preference.county_id == county_id, preference.opted_out_at.is_(None),
                    func.date(func.timezone("Africa/Nairobi", preference.consented_at)) < report.published_on))
        .with_for_update(read=True, key_share=True, of=preference)
    )
    queued = db.execute(insert(CountyFollowEmailDelivery).from_select(
        ["publication_id", "preference_id", "consented_at", "status", "attempts", "available_at"], recipients,
    ).on_conflict_do_nothing(constraint="uq_county_follow_email_delivery"))
    return "accepted", queued.rowcount
