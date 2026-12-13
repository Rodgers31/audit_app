"""Persist economic indicator records."""

from __future__ import annotations

import calendar
from collections import defaultdict
import copy
import enum
import logging
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from decimal import Decimal
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Dict, Iterable, List, Optional, Set, Tuple

from models import Country, DocumentType, EconomicIndicator, Entity, Extraction, SourceDocument
from sqlalchemy import and_, inspect, select
from sqlalchemy.orm import Session, load_only
from services.figure_qualification import evaluate_qualification, qualify_rows
from services.receipt_store import LocalReceiptStore, configured_receipt_store
from services.response_receipts import persist_evidence

from ...config import SeedingSettings
from ...knbs_monthly_inflation import MEASURES, YOY_TYPE, KnbsMonthlyRefused, KnbsMonthlyRelease
from ...types import DomainRunContext
from .inflation_admission import (
    MONTHLY_RATE_TYPES, MonthlyRateRefused, accepted_monthly_authority, cbk_repeats_reviewed_knbs_rate, lock_monthly_rates,
    monthly_evidence_on_wrong_series,
    monthly_rate_candidate,
)
from .cbk_inflation import PUBLISHER as CBK_PUBLISHER
from .knbs_monthly_admission import KnbsMonthlySourceConflict, persist_knbs_monthly_release
from .parser import EconomicIndicatorRecord
from .wdi_inflation_admission import WDI_CPI_SERIES, AnnualWdiRefused, annual_wdi_candidate

logger = logging.getLogger("seeding.economic_indicators.writer")

_DEFAULT_PUBLISHER = "Kenya National Bureau of Statistics"


@dataclass
class PersistenceStats:
    processed: int = 0
    created: int = 0
    updated: int = 0
    skipped: int = 0
    errors: list[str] = field(default_factory=list)


def _resolve_entity(
    session: Session, record: EconomicIndicatorRecord
) -> tuple[Optional[Entity], Optional[str]]:
    if record.entity_slug:
        stmt = select(Entity).where(Entity.slug == record.entity_slug)
        entity = session.execute(stmt).scalar_one_or_none()
        if entity:
            return entity, None
        msg = f"Unknown entity slug '{record.entity_slug}'"
        logger.warning(msg, extra={"entity_slug": record.entity_slug})
        return None, msg

    if record.entity_name:
        stmt = select(Entity).where(Entity.canonical_name == record.entity_name)
        entity = session.execute(stmt).scalar_one_or_none()
        if entity:
            return entity, None
        msg = f"Unknown entity name '{record.entity_name}'"
        logger.warning(msg, extra={"entity_name": record.entity_name})
        return None, msg

    return None, None


def _resolve_country_id(session: Session, entity: Optional[Entity]) -> Optional[int]:
    if entity:
        return entity.country_id
    stmt = select(Country.id).order_by(Country.id.asc())
    return session.execute(stmt).scalar_one_or_none()


def _ensure_source_document(
    session: Session,
    country_id: int,
    settings: SeedingSettings,
    record: EconomicIndicatorRecord,
    *,
    sources_by_url: Optional[dict[str, SourceDocument]] = None,
) -> SourceDocument:
    url = record.source_url or settings.economic_indicators_dataset_url
    # The row declares who published it. This was a literal "Kenya National
    # Bureau of Statistics" for every URL, so each World Bank API document
    # was filed under KNBS (issue #232). Undeclared rows (the fixture) keep
    # the old default, which is what the fixture's own `source` text cites.
    publisher = (
        str(record.metadata.get("publisher") or "").strip()
        or _DEFAULT_PUBLISHER
    )
    source = sources_by_url.get(url) if sources_by_url is not None else None
    if source is None:
        # Receipt association needs these four identity fields; existing
        # metadata, file paths and diagnostics are neither read nor replaced.
        stmt = select(SourceDocument).options(load_only(
            SourceDocument.id, SourceDocument.country_id,
            SourceDocument.publisher, SourceDocument.url,
        )).where(SourceDocument.url == url)
        source = session.execute(stmt).scalar_one_or_none()
    if source is not None and record.metadata.get("publisher"):
        if source.publisher != publisher:
            source.publisher = publisher
    if source is None:
        source = SourceDocument(
            country_id=country_id,
            publisher=publisher,
            title=settings.dataset_title("economic_indicators"),
            url=url,
            file_path=None,
            fetch_date=datetime.now(timezone.utc),
            doc_type=DocumentType.REPORT,
            md5=None,
            meta={"dataset_id": record.dataset_id} if record.dataset_id else {},
        )
        session.add(source)
        session.flush()
    # Cache only a resolved row or a successful creation flush. The caller's
    # transaction owns commit/rollback; no ORM object survives into another run.
    if sources_by_url is not None:
        sources_by_url[url] = source
    return source


def _apply_updates(
    indicator: EconomicIndicator,
    record: EconomicIndicatorRecord,
    source_document_id: int,
) -> bool:
    updated = False

    def _set(attr: str, value: object) -> None:
        nonlocal updated
        if getattr(indicator, attr) != value:
            setattr(indicator, attr, value)
            updated = True

    _set("value", record.value)
    _set("unit", record.unit)
    _set("source_document_id", source_document_id)

    meta: Dict[str, object] = dict(indicator.meta or {})
    desired_meta = dict(record.metadata)
    if record.dataset_id:
        desired_meta.setdefault("dataset_id", record.dataset_id)
    if meta != desired_meta:
        indicator.meta = desired_meta
        updated = True

    return updated


def _guarded_inflation_rows(session, indicator_types):
    # The lock serializes writers, but a READ COMMITTED session can have
    # observations and their proof objects loaded from before it took the lock.
    lock_monthly_rates(session)
    rows = session.scalars(select(EconomicIndicator).where(
        EconomicIndicator.indicator_type.in_(indicator_types), EconomicIndicator.entity_id.is_(None),
    ).execution_options(populate_existing=True)).all()
    return rows, qualify_rows(session, "economic_indicators", rows, refresh_identity_map=True)


def _monthly_inventory(session):
    rows, proofs = _guarded_inflation_rows(session, MONTHLY_RATE_TYPES)
    by_month = defaultdict(list)
    for row in rows:
        by_month[row.indicator_type, row.indicator_date.strftime("%Y-%m")].append(row)
    return by_month, proofs


def _annual_wdi_inventory(session):
    # Monthly and annual rows share one writer lock so mixed batches can never
    # acquire their protection in opposite orders.
    rows, proofs = _guarded_inflation_rows(session, WDI_CPI_SERIES)
    by_year = defaultdict(list)
    # Older writers sent UTC midnight into a timezone-naive PostgreSQL column.
    # A session west of UTC stored the same December 31 cell on December 30.
    for row in rows:
        if row.indicator_date.month == 12 and row.indicator_date.day in (30, 31):
            by_year[row.indicator_type, row.indicator_date.year].append(row)
    return by_year, proofs, {}


def _guarded_publisher_source(session, settings, record, refusal):
    country_id = session.scalar(select(Country.id).where(Country.iso_code == "KEN"))
    if country_id is None:
        raise refusal("the source cannot be bound to Kenya")
    publisher = record.metadata["publisher"]
    documents = session.scalars(select(SourceDocument).where(SourceDocument.url == record.source_url).limit(2)).all()
    if len(documents) > 1:
        raise refusal("ambiguous publisher source document")
    if documents and (documents[0].publisher != publisher or documents[0].country_id != country_id):
        raise refusal("stored source document does not match the publisher identity")
    return documents[0] if documents else _ensure_source_document(session, country_id, settings, record)


def _persist_guarded_wdi(session, settings, record, inventory):
    by_year, proven, editions = inventory
    day = record.indicator_date
    year = day.astimezone(timezone.utc).year if day.tzinfo is not None else day.year
    key = (record.indicator_type, year)
    existing = by_year.get(key, [])
    if len(existing) > 1:
        raise AnnualWdiRefused("multiple stored rows claim the same WDI year")
    prior = existing[0] if existing else None
    proof = proven.get(prior.id, {}).get(record.indicator_type, {}) if prior is not None else {}
    candidate = annual_wdi_candidate(session, record, prior, proof, editions)
    if candidate is None:
        return "unchanged"
    identity, period_end = candidate
    with session.begin_nested():
        source = _guarded_publisher_source(session, settings, record, AnnualWdiRefused)
        evidence = persist_evidence(session, source, record.metadata["source_evidence"])
        receipt_id = evidence[0]["receipt"].get("extraction_id")
        extraction = session.get(Extraction, receipt_id) if receipt_id is not None else None
        receipt = extraction.extracted_json.get("response_receipt") if extraction is not None else None
        checked = evaluate_qualification(identity, record.value, source=source, evidence=evidence[0], receipt=receipt)
        if checked.status != "verified":
            raise AnnualWdiRefused(f"stored WDI cell failed qualification ({checked.reason})")
        metadata = {**record.metadata, "source_evidence": evidence}
        if record.dataset_id:
            metadata.setdefault("dataset_id", record.dataset_id)
        row = prior if prior is not None else EconomicIndicator(
            indicator_type=record.indicator_type, indicator_date=period_end,
        )
        row.value = record.value
        row.unit = record.unit
        row.source_document_id = source.id
        row.meta = metadata
        if prior is None:
            session.add(row)
        session.flush()
    by_year[key] = [row]
    proven[row.id] = {record.indicator_type: checked.model_dump(mode="json")}
    return "created" if prior is None else "updated"


def _persist_guarded_month(session, settings, record, candidate, existing, proof):
    identity, period_end = candidate
    if existing is not None:
        if existing.unit != "percent":
            raise MonthlyRateRefused("observed rate conflicts with the stored month")
        if existing.value != record.value:
            if cbk_repeats_reviewed_knbs_rate(record, existing.value, proof, identity):
                return existing, "unchanged", proof
            raise MonthlyRateRefused("observed rate conflicts with the stored month")
        if proof.get("status") == "verified":
            if not accepted_monthly_authority(proof, identity):
                raise MonthlyRateRefused("stored month has a conflicting publisher or observation identity")
            # Acquiring another table edition does not revise the accepted cell
            # when the publisher repeats the same value for the same month.
            return existing, "unchanged", proof
        existing_source = session.get(SourceDocument, existing.source_document_id) if existing.source_document_id else None
        if (existing.indicator_date != period_end or existing_source is None or existing_source.url != record.source_url
                or getattr(existing.basis, "value", existing.basis) not in (None, "actual", "ACTUAL")):
            raise MonthlyRateRefused("unverified stored month requires review before reassociation")

    with session.begin_nested():
        source = _guarded_publisher_source(session, settings, record, MonthlyRateRefused)
        evidence = persist_evidence(session, source, record.metadata["source_evidence"])
        receipt_id = evidence[0]["receipt"].get("extraction_id")
        extraction = session.get(Extraction, receipt_id) if receipt_id is not None else None
        receipt = extraction.extracted_json.get("response_receipt") if extraction is not None else None
        checked = evaluate_qualification(identity, record.value, source=source, evidence=evidence[0], receipt=receipt)
        if checked.status != "verified":
            raise MonthlyRateRefused(f"stored publisher cell failed qualification ({checked.reason})")
        stored_proof = checked.model_dump(mode="json")

        metadata = {**record.metadata, "source_evidence": evidence}
        if record.dataset_id:
            metadata.setdefault("dataset_id", record.dataset_id)
        if existing is None:
            row = EconomicIndicator(indicator_type=record.indicator_type, indicator_date=period_end,
                value=record.value, unit=record.unit, source_document_id=source.id, meta=metadata)
            session.add(row)
            return row, "created", stored_proof
        existing.source_document_id = source.id
        existing.meta = metadata
        return existing, "updated", stored_proof


def persist_economic_records(
    session: Session,
    records: Iterable[EconomicIndicatorRecord],
    settings: SeedingSettings,
    context: DomainRunContext,
    *,
    knbs_release: KnbsMonthlyRelease | None = None,
) -> PersistenceStats:
    stats = PersistenceStats()
    sources_by_url: dict[str, SourceDocument] = {}
    monthly_inventory = None
    annual_inventory = None
    disputed_month = None

    if knbs_release is not None:
        records = tuple(records)
        stats.processed += len(MEASURES)
        try:
            if context.dry_run:
                with TemporaryDirectory(prefix="knbs-monthly-dry-run-") as directory:
                    stats.created += persist_knbs_monthly_release(
                        session, knbs_release, LocalReceiptStore(Path(directory)), candidates=records, dry_run=True,
                    )
            else:
                if settings.receipt_storage_backend == "local" and session.get_bind().url.host not in {
                    "127.0.0.1", "::1", "localhost",
                }:
                    raise KnbsMonthlyRefused("A remote database requires configured durable KNBS receipt custody")
                stats.created += persist_knbs_monthly_release(
                    session, knbs_release, configured_receipt_store(settings), candidates=records,
                )
        except KnbsMonthlyRefused as exc:
            if isinstance(exc, KnbsMonthlySourceConflict):
                disputed_month = knbs_release.month.strftime("%Y-%m")
            msg = f"Refused KNBS monthly CPI: {exc}"
            logger.error(msg)
            stats.errors.append(msg)
            stats.skipped += len(MEASURES)

    for record in records:
        stats.processed += 1

        if record.indicator_type.lower() == "cpi":
            msg = "Refused legacy CPI supplement: use source-bound reviewed correction"
            logger.error(msg)
            stats.errors.append(msg)
            stats.skipped += 1
            continue

        if record.indicator_type in MONTHLY_RATE_TYPES:
            try:
                candidate = monthly_rate_candidate(record)
                if (candidate[0].period == disputed_month and record.indicator_type == YOY_TYPE
                        and record.metadata.get("publisher") == CBK_PUBLISHER):
                    stats.skipped += 1
                    continue
                if monthly_inventory is None:
                    monthly_inventory = _monthly_inventory(session)
                by_month, proven = monthly_inventory
                key = (record.indicator_type, candidate[0].period)
                existing = by_month.get(key, [])
                if len(existing) > 1:
                    raise MonthlyRateRefused("multiple stored rows claim the same month")
                prior = existing[0] if existing else None
                proof = proven.get(prior.id, {}).get(record.indicator_type, {}) if prior is not None else {}
                row, state, stored_proof = _persist_guarded_month(session, settings, record, candidate, prior, proof)
            except MonthlyRateRefused as exc:
                msg = f"Refused {record.indicator_type}: {exc}"
                logger.error(msg)
                stats.errors.append(msg)
                stats.skipped += 1
            else:
                if state == "created":
                    by_month[key] = [row]
                    stats.created += 1
                elif state == "updated":
                    stats.updated += 1
                proven[row.id] = {record.indicator_type: stored_proof}
            continue

        if monthly_evidence_on_wrong_series(record):
            msg = f"Refused {record.indicator_type}: monthly inflation cell cannot qualify a different series"
            logger.error(msg)
            stats.errors.append(msg)
            stats.skipped += 1
            continue

        if record.indicator_type in WDI_CPI_SERIES:
            try:
                if annual_inventory is None:
                    annual_inventory = _annual_wdi_inventory(session)
                state = _persist_guarded_wdi(session, settings, record, annual_inventory)
            except (AnnualWdiRefused, MonthlyRateRefused) as exc:
                msg = f"Refused {record.indicator_type}: {exc}"
                logger.error(msg)
                stats.errors.append(msg)
                stats.skipped += 1
            else:
                if state == "created":
                    stats.created += 1
                elif state == "updated":
                    stats.updated += 1
            continue

        entity, entity_error = _resolve_entity(session, record)
        if entity_error:
            stats.errors.append(entity_error)
            stats.skipped += 1
            continue

        country_id = _resolve_country_id(session, entity)
        if country_id is None:
            msg = "Unable to resolve country for economic indicator"
            logger.error(msg)
            stats.errors.append(msg)
            stats.skipped += 1
            continue

        source = _ensure_source_document(
            session, country_id, settings, record, sources_by_url=sources_by_url
        )
        record.metadata["source_evidence"] = persist_evidence(session, source, record.metadata.get("source_evidence"))

        conditions = [
            EconomicIndicator.indicator_type == record.indicator_type,
            EconomicIndicator.indicator_date == record.indicator_date,
        ]
        if entity is None:
            conditions.append(EconomicIndicator.entity_id.is_(None))
        else:
            conditions.append(EconomicIndicator.entity_id == entity.id)

        stmt = select(EconomicIndicator).where(and_(*conditions))
        existing = session.execute(stmt).scalar_one_or_none()

        metadata = dict(record.metadata)
        if record.dataset_id:
            metadata.setdefault("dataset_id", record.dataset_id)

        if existing is None:
            indicator = EconomicIndicator(
                indicator_type=record.indicator_type,
                indicator_date=record.indicator_date,
                value=record.value,
                entity_id=entity.id if entity else None,
                unit=record.unit,
                source_document_id=source.id,
                meta=metadata,
            )
            session.add(indicator)
            stats.created += 1
        else:
            if _apply_updates(existing, record, source.id):
                stats.updated += 1

    return stats


#: A sweep that wants to delete more than this many rows of one type in one
#: run is more likely a malformed source than that many off-cycle rows.
MAX_SUPERSEDED_PER_TYPE = 12


def _before_image(row: object) -> dict:
    """Copy mapped columns before retirement, retaining exact numeric values."""
    result = {}
    for attribute in inspect(type(row)).column_attrs:
        value = getattr(row, attribute.key)
        if isinstance(value, (date, datetime)):
            value = value.isoformat()
        elif isinstance(value, Decimal):
            value = str(value)
        elif isinstance(value, enum.Enum):
            value = value.value
        # SQLAlchemy can expose a quoted_name, a str subclass. The CLI
        # receipt accepts plain JSON string keys, retaining the SQL spelling.
        result[str(attribute.columns[0].name)] = copy.deepcopy(value)
    return result


def _has_source_evidence(row: EconomicIndicator) -> bool:
    """Calendar coverage cannot authorize retiring a different sourced measure.

    Only unsourced legacy rows with empty metadata or a sole bootstrap marker
    retain the automatic retirement policy. A bootstrap flag cannot override
    a source association or other metadata, whose semantics may be unknown.
    """
    if row.meta is not None and not isinstance(row.meta, dict):
        return True
    meta = row.meta or {}
    return bool(
        row.source_document_id is not None
        or row.extraction_id is not None
        or row.source_page is not None
        or row.page_ref is not None
        or row.source_hash is not None
        or any(key != "bootstrap" for key in meta)
    )


def remove_superseded_rows(
    session: Session,
    coverage: Dict[str, Set[str]],
    receipts: Optional[List[dict]] = None,
) -> Tuple[List[Tuple[str, str, float]], List[str]]:
    """Delete national rows whose dates cannot represent the live series.

    ``coverage`` is :attr:`..fetcher.EconomicPayload.coverage`: for each type
    a live source delivered THIS run, the dates it delivered. An off-cycle
    date inside that span cannot be an observation of the owner's measure.
    A missing observation at a valid period end is insufficient evidence for
    deletion: a partial source response can omit a legitimate stored row.
    Source-bound off-cycle observations also require explicit source review;
    another publisher's calendar does not establish their measurement period.

    Returns ``(removed, errors)``: ``(type, date, value)`` per deleted row,
    and errors for source-review refusals, malformed coverage or a sweep exceeding
    :data:`MAX_SUPERSEDED_PER_TYPE`. Malformed coverage refuses all deletion;
    an over-limit type is left intact. Refusals reach the job row.

    An empty coverage (live sources down) deletes nothing: the sweep only
    ever acts on evidence gathered in the same run.
    """
    from .cbk_inflation import INDICATOR_TYPE as MONTHLY_TYPE
    from .fetcher import _WB_INDICATORS, superseded_by_live

    removed: List[Tuple[str, str, float]] = []
    errors: List[str] = []
    if not coverage:
        return removed, errors
    annual_types = {item["indicator_type"] for item in _WB_INDICATORS.values()}
    allowed_types = annual_types | {MONTHLY_TYPE}
    for kind, days in coverage.items():
        if not isinstance(kind, str) or kind not in allowed_types or not isinstance(days, set):
            errors.append(f"Refused malformed supersession coverage for {kind!r}")
            continue
        for day in days:
            try:
                parsed = date.fromisoformat(day) if isinstance(day, str) else None
            except ValueError:
                parsed = None
            if parsed is None or parsed.isoformat() != day or (
                kind in annual_types and (parsed.month, parsed.day) != (12, 31)
            ) or (
                kind == MONTHLY_TYPE
                and parsed.day != calendar.monthrange(parsed.year, parsed.month)[1]
            ):
                errors.append(f"Refused malformed supersession coverage for {kind!r}: {day!r}")
                break
    if errors:
        return removed, errors
    rows = session.execute(
        select(EconomicIndicator).where(
            EconomicIndicator.indicator_type.in_(sorted(coverage)),
            EconomicIndicator.entity_id.is_(None),
        )
    ).scalars()
    doomed: Dict[str, List[EconomicIndicator]] = {}
    for row in list(rows):
        day = row.indicator_date.date().isoformat()
        row_day = row.indicator_date.date()
        is_off_cycle = (
            (row_day.month, row_day.day) != (12, 31)
            if row.indicator_type in annual_types
            else row_day.day != calendar.monthrange(row_day.year, row_day.month)[1]
        )
        if is_off_cycle and superseded_by_live(row.indicator_type, day, coverage):
            if _has_source_evidence(row):
                msg = (
                    f"Preserved {row.indicator_type} row {row.id} at {day}: "
                    "source review required before off-cycle retirement"
                )
                logger.warning(msg)
                errors.append(msg)
                continue
            doomed.setdefault(row.indicator_type, []).append(row)
    for kind, victims in sorted(doomed.items()):
        if len(victims) > MAX_SUPERSEDED_PER_TYPE:
            msg = (
                f"Refused to remove {len(victims)} superseded {kind} rows "
                f"(limit {MAX_SUPERSEDED_PER_TYPE}); the live source's coverage "
                "looks malformed"
            )
            logger.error(msg)
            errors.append(msg)
            continue
        for row in victims:
            day = row.indicator_date.date().isoformat()
            removed.append((kind, day, float(row.value)))
            if receipts is not None:
                receipts.append({
                    "id": row.id,
                    "indicator_type": kind,
                    "date": day,
                    "value": float(row.value),
                    "stored_value": str(row.value),
                    "entity_id": row.entity_id,
                    "source_document_id": row.source_document_id,
                    "before_image": _before_image(row),
                })
            # The CLI commits these images in the same transaction as deletion.
            # This message records intent, not an independently observed commit.
            logger.info("Retiring superseded %s row %s at %s = %s (pending commit)",
                        kind, row.id, day, row.value)
            session.delete(row)
    return removed, errors


__all__ = ["PersistenceStats", "persist_economic_records", "remove_superseded_rows"]
