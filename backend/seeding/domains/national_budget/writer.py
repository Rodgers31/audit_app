"""Persist national budget execution records to BudgetLine."""

from __future__ import annotations

import logging
import hashlib
from dataclasses import dataclass, field
from datetime import date, datetime, time, timezone
from decimal import Decimal
from typing import Iterable, Optional, Tuple

from models import (
    BudgetLine,
    DocumentStatus,
    DocumentType,
    Entity,
    EntityType,
    Extraction,
    FiscalPeriod,
    SourceDocument,
)
from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session, load_only

from ...config import SeedingSettings
from ...types import DomainRunContext
from ...utils import compute_hash
from .parser import NationalBudgetRecord
from .sector_expenditure import EXPENDITURE_MEASURE

logger = logging.getLogger("seeding.national_budget.writer")


@dataclass
class PersistenceStats:
    processed: int = 0
    created: int = 0
    updated: int = 0
    skipped: int = 0
    superseded: int = 0
    errors: list[str] = field(default_factory=list)


def _ensure_entity(
    session: Session, record: NationalBudgetRecord
) -> Tuple[Optional[Entity], Optional[str]]:
    """Find or create the national-government entity."""
    stmt = select(Entity).where(Entity.slug == record.entity_slug)
    entity = session.execute(stmt).scalar_one_or_none()
    if entity is None:
        # Try to create it — national-government may not exist yet
        from models import Country

        country = session.execute(
            select(Country).order_by(Country.id.asc())
        ).scalar_one_or_none()
        if country is None:
            msg = "No country found in database — run population seeder first"
            logger.error(msg)
            return None, msg

        entity = Entity(
            canonical_name=record.entity_name,
            slug=record.entity_slug,
            type=EntityType.NATIONAL,
            country_id=country.id,
        )
        session.add(entity)
        session.flush()
        logger.info(
            "Created entity '%s' (slug=%s)", record.entity_name, record.entity_slug
        )
    return entity, None


def _ensure_source_document(
    session: Session,
    country_id: int,
    settings: SeedingSettings,
    record: NationalBudgetRecord,
    *, sources_by_url: Optional[dict[str, SourceDocument]] = None,
) -> SourceDocument:
    url = record.source_url or settings.national_budget_execution_dataset_url
    source = sources_by_url.get(url) if sources_by_url is not None else None
    if source is None:
        source = session.execute(
            select(SourceDocument).options(load_only(SourceDocument.id)).where(SourceDocument.url == url)
        ).scalar_one_or_none()
    now = datetime.now(timezone.utc)

    if source is None:
        source = SourceDocument(
            country_id=country_id,
            publisher="Controller of Budget",
            title=f"CoB Annual NG-BIRR {record.period_label}",
            url=url,
            file_path=None,
            fetch_date=now,
            doc_type=DocumentType.BUDGET,
            md5=None,
            # Registration/fixture parsing is not source acquisition. Match
            # bootstrap's unfetched status; only verified fetching can earn
            # AVAILABLE. Existing source evidence is left untouched below.
            status=DocumentStatus.FAILED,
            meta={"data_quality": record.data_quality or "official"},
        )
        session.add(source)
        session.flush()
    if sources_by_url is not None:
        sources_by_url[url] = source
    return source


def _ensure_period(
    session: Session,
    country_id: int,
    record: NationalBudgetRecord,
) -> FiscalPeriod:
    from ...utils import normalize_fiscal_label

    canonical = normalize_fiscal_label(record.period_label)
    stmt = select(FiscalPeriod).where(
        and_(
            FiscalPeriod.country_id == country_id,
            FiscalPeriod.label == canonical,
        )
    )
    period = session.execute(stmt).scalar_one_or_none()
    if period is None:
        period = FiscalPeriod(
            country_id=country_id,
            label=canonical,
            start_date=datetime.combine(
                record.start_date, time.min, tzinfo=timezone.utc
            ),
            end_date=datetime.combine(record.end_date, time.max, tzinfo=timezone.utc),
        )
        session.add(period)
        session.flush()
    return period


def _initialize_pdf_acquisition(session, source, originals, bound, initialized):
    """Initialize an unfetched registration from a real bound PDF acquisition.

    Existing acquisition history and operator archives belong to the document
    fetch/maintenance path. A fixture, exported JSON or local cached body has
    no authority here. A first acquisition reads retained bytes once, not once
    per financial cell; no publisher request or publication authority is added.
    """
    from urllib.parse import urlsplit
    from ...pdf_evidence import PdfCellEvidence
    from ...pdf_artifact import ARTIFACT_KEY
    from services.response_receipts import receipt_is_sealed

    for original, observation in zip(originals, bound):
        if not isinstance(original, PdfCellEvidence) or not isinstance(observation, dict):
            continue
        receipt = original.get("_response_receipt")
        reference = observation.get("receipt", {})
        if not isinstance(reference, dict):
            continue
        identity = reference.get("extraction_id")
        if (not receipt_is_sealed(receipt) or type(identity) is not int
                or identity in initialized):
            continue
        initialized.add(identity)
        if (source.status == DocumentStatus.ARCHIVED
                or any(getattr(source, field) is not None for field in
                       ("md5", "file_path", "content_type", "http_status", "last_verified_at"))):
            continue
        extraction = session.get(Extraction, identity)
        metadata = extraction.extracted_json if extraction is not None else None
        stored = metadata.get("response_receipt") if isinstance(metadata, dict) else None
        if (extraction is None or extraction.source_document_id != source.id
                or not isinstance(stored, dict) or stored != dict(receipt)
                or receipt._bound_source != [(source.id, source.country_id, source.publisher, source.url)]
                or reference.get("source_document_id") != source.id
                or reference.get("digest") != receipt.get("digest")
                or stored.get("digest") != receipt.get("digest")
                or type(stored.get("status")) is not int or stored["status"] != 200
                or stored.get("source_kind") != "pdf"
                or str(stored.get("content_type") or "").split(";")[0].strip().lower() != "application/pdf"
                or stored.get("request", {}).get("method") != "GET"
                or stored.get("request_url") != source.url
                or stored.get("byte_check", {}).get("status") != "matched"
                or stored.get("byte_check", {}).get("sha256") != stored.get("digest")):
            continue
        if session.get_bind().dialect.name == "postgresql":
            marker = SourceDocument.meta.has_key(ARTIFACT_KEY)
        elif session.get_bind().dialect.name == "sqlite":
            marker = func.json_type(SourceDocument.meta, "$."+ARTIFACT_KEY).isnot(None)
        else:
            continue
        if session.scalar(select(marker).where(SourceDocument.id == source.id)):
            # Project only marker presence, never the possibly large metadata.
            # An existing PDF binding belongs to the document maintainer.
            continue
        try:
            request = urlsplit(stored["request_url"])
            response = urlsplit(stored.get("response_url") or "")
            if (request.scheme != "https" or response.scheme != "https"
                    or request.username is not None or request.password is not None
                    or response.username is not None or response.password is not None
                    or (request.hostname or "").removeprefix("www.") !=
                       (response.hostname or "").removeprefix("www.")):
                continue
            acquired = datetime.fromisoformat(stored["acquired_at"])
            if acquired.utcoffset() is None:
                continue
            body = receipt._store.read(receipt["storage_key"])
            if (type(body) is not bytes or not 0 < len(body) <= 64*1024*1024
                    or len(body) != stored.get("byte_size")
                    or hashlib.sha256(body).hexdigest() != stored["digest"]
                    or not body.startswith(b"%PDF-") or not body[-2048:].rstrip().endswith(b"%%EOF")):
                continue
        except Exception:
            # Match receipt persistence's qualified-retention failure path.
            # Provider errors must not fabricate source acquisition fields.
            continue
        source.status = DocumentStatus.AVAILABLE
        source.http_status = 200
        source.content_type = "application/pdf"
        source.md5 = hashlib.md5(body, usedforsecurity=False).hexdigest()
        source.fetch_date = source.last_verified_at = source.last_seen_at = acquired


def _record_hash(record: NationalBudgetRecord, currency: str) -> str:
    return compute_hash(
        {
            "entity_slug": record.entity_slug,
            "period_label": record.period_label,
            "category": record.category,
            "subcategory": record.subcategory,
            "allocated": (
                str(record.allocated_amount)
                if record.allocated_amount is not None
                else None
            ),
            "actual": (
                str(record.actual_spent) if record.actual_spent is not None else None
            ),
            "committed": (
                str(record.committed_amount)
                if record.committed_amount is not None
                else None
            ),
            "currency": currency,
        }
    )


def _apply_line(
    line: BudgetLine,
    record: NationalBudgetRecord,
    currency: str,
    source_document_id: int,
    record_hash: str,
) -> bool:
    updated = False

    for attr, value in (
        ("allocated_amount", record.allocated_amount),
        ("actual_spent", record.actual_spent),
        ("committed_amount", record.committed_amount),
        ("currency", currency),
        ("source_document_id", source_document_id),
        ("notes", record.notes),
        ("page_ref", record.page_ref),
    ):
        if value is None:
            continue
        if isinstance(value, Decimal):
            current = getattr(line, attr)
            if current is None or current != value:
                setattr(line, attr, value)
                updated = True
        elif getattr(line, attr) != value:
            setattr(line, attr, value)
            updated = True

    if line.source_hash != record_hash:
        line.source_hash = record_hash
        updated = True

    return updated


def persist_national_budget_records(
    session: Session,
    records: Iterable[NationalBudgetRecord],
    settings: SeedingSettings,
    context: DomainRunContext,
) -> PersistenceStats:
    """Apply the annual execution cohort only if all its cells bind together."""
    from ...native_report_authority import lock_native_domain, persist_native_report
    from ...native_financial_admission import source_admission_enabled
    from ...pdf_evidence import pdf_cell_bytes_match
    from ...utils import normalize_fiscal_label
    from .ministerial_annex import publisher_total_matches
    from .sector_expenditure import SECTORS

    records = list(records)
    annual = [record for record in records if record.provenance_extra.get("execution_cohort") == "ministerial_annual"]
    if not annual:
        return _persist_national_budget_records(session, records, settings, context)

    if not context.dry_run:
        lock_native_domain(session, "national_budget")
    result = _persist_national_budget_records(
        session, [record for record in records if record not in annual], settings, context,
    )
    if result.errors:
        return result
    prototype = annual[0]
    dates = (prototype.start_date, prototype.end_date)
    cover = prototype.provenance_extra.get("coverage")
    try:
        fy = normalize_fiscal_label(prototype.period_label)
        start_year = int(fy[2:6])
        annual_dates_match = (
            fy == f"FY{start_year}/{(start_year + 1) % 100:02d}"
            and dates == (date(start_year, 7, 1), date(start_year + 1, 6, 30))
        )
    except ValueError:
        annual_dates_match = False
    if (not annual_dates_match or len(annual) != len(SECTORS)
            or {record.category for record in annual} != {name for _, name in SECTORS}
            or len({(record.source_url, record.entity_slug, record.period_label) for record in annual}) != 1
            or not isinstance(cover, dict) or cover.get("reconciles") is not True
            or any(
                (record.start_date, record.end_date) != dates or record.currency != "KES"
                or record.provenance_extra.get("measure") != EXPENDITURE_MEASURE
                or record.provenance_extra.get("coverage") != cover
                or record.allocated_amount is None or record.actual_spent is None
                for record in annual
            )):
        result.errors.append("CoB annual execution candidate is an incomplete or incompatible ministerial cohort")
        result.skipped += len(annual)
        return result

    evidence = prototype.provenance_extra.get("source_evidence") or []
    if len(evidence) != 2 or not all(pdf_cell_bytes_match(item) for item in evidence):
        result.errors.append("CoB annual execution candidate has missing or conflicting source bytes")
        result.skipped += len(annual)
        return result
    publisher_total = cover.get("publisher_total")
    if publisher_total is not None and not publisher_total_matches(
        publisher_total, sum(record.allocated_amount for record in annual),
        sum(record.actual_spent for record in annual),
    ):
        result.errors.append("CoB annual execution candidate disagrees with its published ministerial total")
        result.skipped += len(annual)
        return result
    prior = _annual_rows(session, prototype)
    if publisher_total is None and any(
        _annual_coverage(row).get("publisher_total") is not None for row in prior
    ):
        result.errors.append("CoB chapter summary cannot replace the accepted ministerial annex")
        result.skipped += len(annual)
        return result
    old_amounts = {row.category: (row.allocated_amount, row.actual_spent) for row in prior}
    incoming = {record.category: (record.allocated_amount, record.actual_spent) for record in annual}
    if not source_admission_enabled() and old_amounts == incoming and _verified_annual_cohort(
        session, prototype, len(annual), rows=prior, require_same_digest=True,
    ):
        if not context.dry_run and type(context.job_id) is int and context.job_id > 0:
            # Unchanged financial cells still need publication evidence for this job.
            source = session.get(SourceDocument, prior[0].source_document_id)
            persist_native_report(
                session, source, prototype.provenance_extra.get("_native_report_authority"),
                context=context, domain="national_budget",
            )
        result.processed += len(annual)
        result.skipped += len(annual)
        return result

    with session.begin_nested() as scope:
        candidate = _persist_national_budget_records(session, annual, settings, context)
        if candidate.errors or not _verified_annual_cohort(session, prototype, len(annual)):
            scope.rollback()
            result.errors.extend(candidate.errors or ["CoB annual execution candidate has unverified cells or inconsistent receipts"])
            result.skipped += len(annual)
            return result
    result.processed += candidate.processed
    result.created += candidate.created
    result.updated += candidate.updated
    result.skipped += candidate.skipped
    result.superseded += candidate.superseded
    return result


def _annual_rows(session, prototype):
    from ...utils import normalize_fiscal_label

    rows = list(session.scalars(
        select(BudgetLine).join(Entity, Entity.id == BudgetLine.entity_id)
        .join(FiscalPeriod, FiscalPeriod.id == BudgetLine.period_id)
        .where(Entity.slug == prototype.entity_slug,
               FiscalPeriod.label == normalize_fiscal_label(prototype.period_label))
        # The writer's lock can outlive an earlier load in this session.
        .execution_options(populate_existing=True)
    ))
    return [row for row in rows if current_measure(row) == EXPENDITURE_MEASURE]


def _annual_coverage(line):
    if current_measure(line) != EXPENDITURE_MEASURE:
        return {}
    coverage = line.provenance[-1].get("coverage")
    return coverage if isinstance(coverage, dict) else {}


def _verified_annual_cohort(session, prototype, expected, *, rows=None, require_same_digest=False):
    from services.figure_qualification import qualify_rows

    session.flush()
    eligible = _annual_rows(session, prototype) if rows is None else rows
    if len(eligible) != expected or len({row.source_document_id for row in eligible}) != 1:
        return False
    verdicts = qualify_rows(session, "budget_lines", eligible)
    cells = [verdicts[row.id][measure] for row in eligible for measure in ("allocated_amount", "actual_spent")]
    if require_same_digest:
        incoming = prototype.provenance_extra.get("source_evidence", [])
        digests = {item.get("_response_receipt", {}).get("digest") for item in incoming}
        source = session.get(SourceDocument, eligible[0].source_document_id)
        if (source is None or source.url != prototype.source_url
                or digests != {cell["digest"] for cell in cells} or not all(
            row.provenance[-1].get("execution_cohort") == "ministerial_annual" for row in eligible
        )):
            return False
    return (len({cell["digest"] for cell in cells}) == 1
            and all(cell["status"] == "verified" and cell["source_kind"] == "pdf"
                    and cell["value_checked"] and cell["document_bytes_checked"] for cell in cells))


def _persist_national_budget_records(
    session: Session,
    records: Iterable[NationalBudgetRecord],
    settings: SeedingSettings,
    context: DomainRunContext,
) -> PersistenceStats:
    from ...native_report_authority import lock_native_domain, persist_native_report

    stats = PersistenceStats()
    if type(context.dry_run) is not bool:
        raise ValueError("Explicit native dry-run state required")
    if not context.dry_run:
        # Coalesced invalidations run after the rows, so take the domain lock
        # before any source/financial autoflush can invert the admission order.
        lock_native_domain(session, "national_budget")
    # Invocation-local ORM identities never escape the caller's transaction.
    # A rollback or later run must resolve its sources from PostgreSQL again.
    sources_by_url: dict[str, SourceDocument] = {}
    initialized_acquisitions: set[int] = set()
    # Coalesce missing-proof requests, not source snapshots. Each invalidation
    # reads the current row under its own transaction lock. A later proof must
    # first observe any preceding invalidation for that source.
    pending_invalidations: dict[int, SourceDocument] = {}
    financial_rows = []
    # (entity_id, period_id) pairs that received verified EXPENDITURE rows.
    expenditure_periods: set[tuple[int, int]] = set()
    protected_periods: dict[tuple[int, int], bool] = {}

    for record in records:
        stats.processed += 1

        entity, error = _ensure_entity(session, record)
        if error:
            stats.errors.append(error)
            stats.skipped += 1
            continue
        assert entity is not None

        period = _ensure_period(session, entity.country_id, record)
        annual_candidate = record.provenance_extra.get("execution_cohort") == "ministerial_annual"
        if not annual_candidate and " " not in period.label:
            key = entity.id, period.id
            if key not in protected_periods:
                prior = session.scalars(select(BudgetLine).where(
                    BudgetLine.entity_id == entity.id, BudgetLine.period_id == period.id,
                ).execution_options(populate_existing=True)).all()
                protected_periods[key] = any(
                    current_measure(line) == EXPENDITURE_MEASURE and (
                        line.provenance[-1].get("execution_cohort") == "ministerial_annual"
                        or _annual_coverage(line).get("reconciles") is True
                    ) for line in prior
                )
            if protected_periods[key]:
                stats.skipped += 1
                continue
        source = _ensure_source_document(session, entity.country_id, settings, record,
                                         sources_by_url=sources_by_url)

        # Match on entity + period + category + subcategory (natural key)
        stmt = select(BudgetLine).where(
            and_(
                BudgetLine.entity_id == entity.id,
                BudgetLine.period_id == period.id,
                BudgetLine.category == record.category,
                BudgetLine.subcategory == record.subcategory,
            )
        )
        existing = session.execute(stmt).scalar_one_or_none()

        currency = record.currency or settings.budget_default_currency
        provenance_entry: dict[str, object] = {
            "source": record.source or "CoB NG-BIRR",
            "data_quality": record.data_quality or "official",
        }
        if context.job_id is not None:
            provenance_entry["ingestion_job_id"] = context.job_id
        # Declared measure (and its evidence) travels with the row.
        provenance_entry.update({k:v for k,v in record.provenance_extra.items() if k != "_native_report_authority"})
        if record.provenance_extra.get("source_evidence"):
            from ...pdf_evidence import bind_pdf_evidence
            provenance_entry["source_evidence"] = bind_pdf_evidence(
                session, source, record.provenance_extra["source_evidence"],
                identity={"entity_id": entity.id, "geography": "KEN", "period": period.label,
                          "unit": currency, "basis": "actual", "dimensions": {
                              "category": record.category, "subcategory": record.subcategory,
                              "line_type": existing.line_type if existing else None}},
                values={"allocated_amount": record.allocated_amount, "actual_spent": record.actual_spent,
                        "committed_amount": record.committed_amount})
            _initialize_pdf_acquisition(session, source,
                record.provenance_extra["source_evidence"], provenance_entry["source_evidence"],
                initialized_acquisitions)
        authority = record.provenance_extra.get("_native_report_authority")
        if authority is None:
            pending_invalidations[source.id] = source
        else:
            pending = pending_invalidations.pop(source.id, None)
            if pending is not None:
                persist_native_report(session, pending, None, context=context, domain="national_budget")
            persist_native_report(session, source, authority, context=context, domain="national_budget")
        declares_measure = "measure" in record.provenance_extra
        if record.provenance_extra.get("measure") == EXPENDITURE_MEASURE:
            expenditure_periods.add((entity.id, period.id))

        record_hash = _record_hash(record, currency)

        if existing is None:
            line = BudgetLine(
                entity_id=entity.id,
                period_id=period.id,
                category=record.category,
                subcategory=record.subcategory,
                currency=currency,
                allocated_amount=record.allocated_amount,
                actual_spent=record.actual_spent,
                committed_amount=record.committed_amount,
                source_document_id=source.id,
                notes=record.notes,
                page_ref=record.page_ref,
                provenance=[provenance_entry] if provenance_entry else [],
                source_hash=record_hash,
            )
            session.add(line)
            stats.created += 1
            logger.debug(
                "Created BudgetLine: %s / %s / %s",
                record.entity_slug,
                record.period_label,
                record.category,
            )
        else:
            if _apply_line(existing, record, currency, source.id, record_hash):
                stats.updated += 1
                logger.debug(
                    "Updated BudgetLine: %s / %s / %s",
                    record.entity_slug,
                    record.period_label,
                    record.category,
                )

            if provenance_entry:
                provenance = list(existing.provenance or [])
                if declares_measure:
                    # One CURRENT declaration, and it is the last entry — the
                    # endpoint reads ``provenance[-1]["measure"]``. Older
                    # declarations (e.g. the exchequer proxy this row held
                    # before) are dropped rather than left to contradict it.
                    provenance = [
                        e
                        for e in provenance
                        if not (isinstance(e, dict) and "measure" in e)
                    ]
                    provenance.append(provenance_entry)
                    if provenance != list(existing.provenance or []):
                        existing.provenance = provenance
                elif provenance_entry not in provenance:
                    provenance.append(provenance_entry)
                    existing.provenance = provenance
        if context.job_id is not None and provenance_entry.get('source_evidence'):
            financial_rows.append(line if existing is None else existing)

    for source in pending_invalidations.values():
        persist_native_report(session, source, None, context=context, domain="national_budget")
    stats.superseded += _retire_superseded_lines(session, expenditure_periods)
    if financial_rows and not context.dry_run:
        session.flush()
        from ...native_financial_gate import qualify_native_financial_rows
        qualify_native_financial_rows(session,financial_rows,domain='national_budget',context=context)
    logger.info("national_budget_persistence_prepared", extra={
        "processed_records": stats.processed, "distinct_sources": len(sources_by_url),
        "error_count": len(stats.errors),
    })
    return stats


def current_measure(line: BudgetLine) -> Optional[str]:
    """The measure a row DECLARES — its last provenance entry's ``measure`` —
    or ``None`` when it declares nothing. Never inferred from the amounts or
    the notes."""
    provenance = line.provenance or []
    if not isinstance(provenance, list) or not provenance:
        return None
    last = provenance[-1]
    return last.get("measure") if isinstance(last, dict) else None


def _retire_superseded_lines(
    session: Session, periods: set[tuple[int, int]]
) -> int:
    """Delete rows in a period that now carries verified expenditure, when the
    row does not itself declare expenditure.

    Before #241 the annual FY 2025/26 report was parsed for Exchequer Issues
    and written under category/subcategory keys ("Education"/"Recurrent") that
    the expenditure rows ("Education"/"Recurrent & Development") do not
    overwrite. Left in place, every endpoint that sums a period's national
    lines (``_latest_national_period`` callers in main.py) would add the
    exchequer proxies on top of the expenditure totals. Only this domain
    writes national-government lines, and these rows are its own superseded
    output for the same report.
    """
    retired = 0
    for entity_id, period_id in periods:
        lines = session.execute(
            select(BudgetLine).where(
                and_(
                    BudgetLine.entity_id == entity_id,
                    BudgetLine.period_id == period_id,
                )
            )
        ).scalars()
        for line in list(lines):
            if current_measure(line) == EXPENDITURE_MEASURE:
                continue
            logger.info(
                "Retiring superseded BudgetLine %s (%s / %s, measure=%s)",
                line.id, line.category, line.subcategory, current_measure(line),
            )
            session.delete(line)
            retired += 1
    if retired:
        session.flush()
    return retired


__all__ = [
    "PersistenceStats",
    "current_measure",
    "persist_national_budget_records",
]
