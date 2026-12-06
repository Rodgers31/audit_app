"""Persist revenue-by-source records."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field, replace
from datetime import datetime, timezone
from decimal import Decimal
from typing import Iterable, Optional

from services.figure_qualification import ObservationIdentity, qualify_rows, row_identities
from services.publication_replacement import verified_replacement
from services.response_receipts import persist_evidence

from models import Country, DocumentType, RevenueBySource, SourceDocument
from sqlalchemy import and_, select, tuple_
from sqlalchemy.orm import Session, load_only

from ...config import SeedingSettings
from ...native_report_authority import official_url
from ...types import DomainRunContext
from .kra_discovery import PUBLISHED_HEADS
from .parser import RevenueBySourceRecord

logger = logging.getLogger("seeding.revenue_by_source.writer")

_DEFAULT_PUBLISHER = "Kenya Revenue Authority"
_DEFAULT_TITLE = "KRA Annual Revenue Performance Report"


@dataclass
class PersistenceStats:
    processed: int = 0
    created: int = 0
    updated: int = 0
    skipped: int = 0
    errors: list[str] = field(default_factory=list)
    withheld_replacements: list[dict] = field(default_factory=list)


@dataclass(frozen=True)
class AcceptedRevenue:
    row_id: int
    amount: Decimal
    identity: ObservationIdentity
    document_url: str
    release_version: str | None
    measure_label: str


def _record_key(record):
    return record.fiscal_year, record.revenue_type


def _release_version(meta):
    source = meta.get("source") if isinstance(meta, dict) else None
    version = source.get("version") if isinstance(source, dict) else None
    return version if version in ("press_release", "dashboard_bundle") else None


def _measure_label(revenue_type, meta):
    return meta.get("measure") or revenue_type


def _accepted_kra_heads(session, keys):
    if not keys:
        return {}
    rows = session.execute(
        select(RevenueBySource, SourceDocument.url)
        .join(SourceDocument, SourceDocument.id == RevenueBySource.source_document_id)
        .where(
            tuple_(RevenueBySource.fiscal_year, RevenueBySource.revenue_type).in_(sorted(keys)),
            RevenueBySource.amount_billion_kes.is_not(None),
            SourceDocument.publisher == _DEFAULT_PUBLISHER,
        )
        .order_by(RevenueBySource.fiscal_year, RevenueBySource.revenue_type)
        .with_for_update(of=RevenueBySource)
    )
    return {
        _record_key(row): AcceptedRevenue(
            row.id, row.amount_billion_kes, row_identities("revenue_by_source", row)["amount_billion_kes"],
            url, _release_version(row.meta), _measure_label(row.revenue_type, row.meta),
        )
        for row, url in rows
        if isinstance(row.meta, dict) and row.meta.get("basis") == "published" and not row.quarantine_reason
        and official_url(url, "revenue_by_source")
    }


def _withheld(record, prior, reason):
    return {
        "fiscal_year": record.fiscal_year,
        "revenue_type": record.revenue_type,
        "accepted_amount_billion_kes": str(prior.amount),
        "candidate_amount_billion_kes": (
            str(record.amount_billion_kes) if record.amount_billion_kes is not None else None
        ),
        "reason": reason,
    }


def _hold_cohort(records, withheld):
    return PersistenceStats(
        processed=len(records), skipped=len(records), withheld_replacements=withheld,
        errors=["KRA revenue candidate held: publication replacement could not be verified"],
    )


def _resolve_country_id(session: Session) -> Optional[int]:
    stmt = select(Country.id).order_by(Country.id.asc())
    return session.execute(stmt).scalar_one_or_none()


def _ensure_source_document(
    session: Session,
    country_id: int,
    settings: SeedingSettings,
    record: RevenueBySourceRecord,
    *, sources_by_url: Optional[dict[str, SourceDocument]] = None,
) -> SourceDocument:
    url = record.source_url or settings.revenue_by_source_dataset_url
    # The row declares who published it. This was a literal "Kenya Revenue
    # Authority" / "KRA Annual Revenue Performance Report" for every URL, so
    # the World Bank headline totals were filed as a KRA report (issue #267;
    # the same defect as #232 in economic_indicators). Undeclared rows (the
    # fixture, which cites KRA press releases) keep the old default.
    publisher = record.publisher or _DEFAULT_PUBLISHER
    title = record.source_title or _DEFAULT_TITLE
    source = sources_by_url.get(url) if sources_by_url is not None else None
    if source is None:
        stmt = select(SourceDocument).options(load_only(
            SourceDocument.id, SourceDocument.publisher, SourceDocument.title,
        )).where(SourceDocument.url == url)
        source = session.execute(stmt).scalar_one_or_none()
    if source is not None:
        # Only a declaration corrects an existing document; the default is
        # for creating one. Otherwise an undeclared row at the same URL would
        # reset a correct label on every run.
        if record.publisher and source.publisher != record.publisher:
            logger.info("source_document_relabelled", extra={
                "source_document_id": source.id, "changed_field": "publisher",
            })
            source.publisher = record.publisher
        if record.source_title and source.title != record.source_title:
            logger.info("source_document_relabelled", extra={
                "source_document_id": source.id, "changed_field": "title",
            })
            source.title = record.source_title
    if source is None:
        source = SourceDocument(
            country_id=country_id,
            publisher=publisher,
            title=title,
            url=url,
            file_path=None,
            fetch_date=datetime.now(timezone.utc),
            doc_type=DocumentType.REPORT,
            md5=None,
            meta={},
        )
        session.add(source)
        session.flush()
    if sources_by_url is not None:
        sources_by_url[url] = source
    return source


def _apply_updates(
    row: RevenueBySource,
    record: RevenueBySourceRecord,
    source_document_id: int,
) -> bool:
    # An unavailable observation cannot re-label a retained actual with a
    # fixture/projection's source. Explicit withdrawals are handled below.
    if row.amount_billion_kes is not None and record.amount_billion_kes is None and not record.metadata.get("absent_reason"):
        return False
    updated = False

    def _set(attr: str, value: object) -> None:
        nonlocal updated
        if getattr(row, attr) != value:
            setattr(row, attr, value)
            updated = True

    _set("category", record.category)
    if record.amount_billion_kes is not None or record.metadata.get("absent_reason"):
        _set("amount_billion_kes", record.amount_billion_kes)
    _set("target_billion_kes", record.target_billion_kes)
    _set("performance_pct", record.performance_pct)
    _set("share_of_total_pct", record.share_of_total_pct)
    _set("yoy_growth_pct", record.yoy_growth_pct)
    _set("source_document_id", source_document_id)
    if record.metadata:
        _set("meta", record.metadata)

    if updated:
        row.updated_at = datetime.now(timezone.utc)

    return updated


def persist_revenue_records(
    session: Session,
    records: Iterable[RevenueBySourceRecord],
    settings: SeedingSettings,
    context: DomainRunContext,
) -> PersistenceStats:
    records = list(records)
    accepted = _accepted_kra_heads(session, {
        _record_key(record) for record in records if record.revenue_type in PUBLISHED_HEADS
    })
    if not accepted:
        return _persist_revenue_records(session, records, settings, context)

    staged, replacements, withheld = [], {}, []
    incomplete_sources = set()
    for record in records:
        key = _record_key(record)
        prior = accepted.get(key)
        if prior is None:
            staged.append(record)
            continue
        # A fixture or projection can never replace an accepted KRA amount.
        # When the source cannot be proved, even a numeric replay should keep
        # the old source and its receipt.
        if record.metadata.get("basis") != "published":
            incomplete_sources.add(prior.document_url)
            continue
        comparable = (
            record.source_url == prior.document_url
            and record.publisher in (None, _DEFAULT_PUBLISHER)
            and prior.release_version is not None
            and _release_version(record.metadata) == prior.release_version
            and record.category == prior.identity.dimensions["category"]
            and _measure_label(record.revenue_type, record.metadata) == prior.measure_label
        )
        proven_candidate = comparable and record.metadata.get("source_evidence")
        if not proven_candidate:
            incomplete_sources.add(prior.document_url)
            if record.amount_billion_kes != prior.amount:
                reason = "incomparable_publisher_release" if not comparable else "candidate_receipt_missing"
                withheld.append(_withheld(record, prior, reason))
            continue
        if key in replacements:
            withheld.append(_withheld(record, prior, "duplicate_candidate"))
            continue
        replacements[key] = record
        staged.append(record)

    # A verified sibling must not advance shared source pointers for a head
    # whose prior publication we are keeping. Sources outside that release can
    # still write when the protected cohort was only an unchanged replay.
    for key, record in list(replacements.items()):
        prior = accepted[key]
        if prior.document_url in incomplete_sources:
            if record.amount_billion_kes != prior.amount:
                withheld.append(_withheld(record, prior, "related_head_unverified"))
            del replacements[key]
    staged = [record for record in staged if record.source_url not in incomplete_sources]
    if withheld:
        return _hold_cohort(records, withheld)
    if not replacements:
        stats = _persist_revenue_records(session, staged, settings, context)
    else:
        # Publisher rows share SourceDocument and native report pointers.
        # Protect the accepted cohort and its receipts as one transaction.
        with session.begin_nested() as cohort:
            stats = _persist_revenue_records(session, staged, settings, context)
            if stats.errors:
                cohort.rollback()
                return _hold_cohort(records, [
                    _withheld(record, accepted[key], "candidate_persistence_failed")
                    for key, record in replacements.items()
                ])
            rows = [session.get(RevenueBySource, accepted[key].row_id) for key in replacements]
            qualifications = qualify_rows(session, "revenue_by_source", rows)
            for row in rows:
                key = _record_key(row)
                prior = accepted[key]
                identity = row_identities("revenue_by_source", row)["amount_billion_kes"]
                if (row.amount_billion_kes != replacements[key].amount_billion_kes
                        or not verified_replacement(
                            prior.identity, identity, qualifications[row.id]["amount_billion_kes"],
                        )):
                    withheld.append(_withheld(replacements[key], prior, "candidate_cell_unverified"))
            if withheld:
                cohort.rollback()
                return _hold_cohort(records, withheld)
    skipped = len(records) - len(staged)
    stats.processed += skipped
    stats.skipped += skipped
    return stats


def _persist_revenue_records(
    session: Session,
    records: Iterable[RevenueBySourceRecord],
    settings: SeedingSettings,
    context: DomainRunContext,
) -> PersistenceStats:
    stats = PersistenceStats()
    # Keep ordered relabeling in memory within this invocation, never in a
    # process-global cache that survives rollback or another ingestion run.
    sources_by_url: dict[str, SourceDocument] = {}
    financial_rows = []
    country_id = _resolve_country_id(session)
    if country_id is None:
        stats.errors.append("No country found in database — seed countries first")
        return stats

    for record in records:
        stats.processed += 1
        try:
            # Keep parsed capabilities/receipt envelopes available for exact
            # replay. Persistence annotations belong to this local copy only.
            authority = record.metadata.get("_native_report_authority")
            record = replace(record, metadata={key: value for key, value in record.metadata.items()
                                               if key != "_native_report_authority"})
            source = _ensure_source_document(session, country_id, settings, record,
                                             sources_by_url=sources_by_url)

            from ...native_report_authority import persist_native_report
            persist_native_report(session, source, authority, context=context, domain="revenue_by_source")
            if context.job_id is not None:
                record.metadata["ingestion_job_id"] = context.job_id

            stmt = select(RevenueBySource).where(
                and_(
                    RevenueBySource.fiscal_year == record.fiscal_year,
                    RevenueBySource.revenue_type == record.revenue_type,
                )
            )
            existing = session.execute(stmt).scalar_one_or_none()
            record.metadata["source_evidence"] = persist_evidence(
                session, source, record.metadata.get("source_evidence")
            )

            if existing:
                if _apply_updates(existing, record, source.id):
                    stats.updated += 1
                    logger.debug(
                        "Updated revenue record",
                        extra={
                            "fiscal_year": record.fiscal_year,
                            "revenue_type": record.revenue_type,
                        },
                    )
                else:
                    stats.skipped += 1
            else:
                new_row = RevenueBySource(
                    fiscal_year=record.fiscal_year,
                    revenue_type=record.revenue_type,
                    category=record.category,
                    amount_billion_kes=record.amount_billion_kes,
                    target_billion_kes=record.target_billion_kes,
                    performance_pct=record.performance_pct,
                    share_of_total_pct=record.share_of_total_pct,
                    yoy_growth_pct=record.yoy_growth_pct,
                    source_document_id=source.id,
                    meta=record.metadata,
                )
                session.add(new_row)
                stats.created += 1
                logger.debug(
                    "Created revenue record",
                    extra={
                        "fiscal_year": record.fiscal_year,
                        "revenue_type": record.revenue_type,
                    },
                )

            if not context.dry_run:
                session.flush()
                if context.job_id is not None and record.metadata.get('source_evidence'):
                    financial_rows.append(existing if existing is not None else new_row)

        except Exception as exc:
            msg = (
                f"Error persisting revenue record "
                f"{record.fiscal_year}/{record.revenue_type}: {exc}"
            )
            logger.warning("revenue_record_persistence_failed", extra={"error_type": type(exc).__name__})
            stats.errors.append(msg)

    if financial_rows:
        from ...native_financial_gate import qualify_native_financial_rows
        qualify_native_financial_rows(session,financial_rows,domain='revenue_by_source',context=context)
    logger.info("revenue_persistence_prepared", extra={
        "processed_records": stats.processed, "distinct_sources": len(sources_by_url),
        "error_count": len(stats.errors),
    })
    return stats
