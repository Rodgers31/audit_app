"""Persistence logic for county budget records."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import date, datetime, time, timezone
from decimal import Decimal
from typing import Iterable, List, Optional, Tuple

from models import (
    BudgetLine,
    DocumentStatus,
    DocumentType,
    Entity,
    FiscalPeriod,
    SourceDocument,
)
from sqlalchemy import and_, insert, select
from sqlalchemy.orm import Session

from ...config import SeedingSettings
from ...types import DomainRunContext
from ...utils import compute_hash
from .formula_rows import refuse_formula_records
from .parser import BudgetRecord

logger = logging.getLogger("seeding.counties_budget.writer")

#: For creating a document whose row declares no publisher. Never used to
#: correct an existing one (issue #276).
_DEFAULT_PUBLISHER = "Controller of Budget"


@dataclass
class PersistenceStats:
    processed: int = 0
    created: int = 0
    updated: int = 0
    skipped: int = 0
    #: Rows removed because their document now files them under another period.
    superseded: int = 0
    errors: List[str] = field(default_factory=list)
    qualification: dict = field(default_factory=dict)


def _source_metadata_for_update(source: SourceDocument) -> dict:
    """Copy object metadata; refuse other shapes instead of erasing evidence.

    Null represents absent metadata. Even an empty list or a list of pairs is
    persisted non-object evidence, and cannot be silently promoted to official.
    """
    if source.meta is None:
        return {}
    if not isinstance(source.meta, dict):
        raise ValueError(
            f"County budget source {source.id} metadata must be an object or null; "
            f"found {type(source.meta).__name__}. Explicit provenance repair required."
        )
    return dict(source.meta)


def _correct_declared_publisher(source: SourceDocument, record: BudgetRecord) -> None:
    """Relabel an existing document whose publisher the row contradicts.

    Every budget document was created as "Controller of Budget" whatever its
    URL, and the refresh below rewrote title and meta but never the publisher,
    so a wrong label was permanent (issue #276). Only a declaration corrects a
    document: an undeclared row at the same URL must not reset it to the
    default on every run.
    """
    if record.publisher and source.publisher != record.publisher:
        logger.info(
            "Relabelled source document %s publisher %r -> %r",
            source.id, source.publisher, record.publisher,
        )
        source.publisher = record.publisher


def _ensure_source_document(
    session: Session,
    country_id: int,
    settings: SeedingSettings,
    record: BudgetRecord,
) -> SourceDocument:
    """Return the backing SourceDocument, creating or refreshing it as needed."""
    url = record.source_url or settings.budgets_dataset_url
    source = session.execute(
        select(SourceDocument).where(SourceDocument.url == url)
    ).scalar_one_or_none()
    now = datetime.now(timezone.utc)

    # April-2026 credibility: the Budget page /budget/overview endpoint
    # reads source.meta["data_quality"] to decide whether to flip the
    # badge from "estimated" → "official". That decision must not be
    # frozen the first time a SourceDocument is inserted — subsequent
    # seed runs that arrive with real COB data need to *upgrade* the
    # existing row. So we always re-evaluate meta and title.
    initial_meta: dict = {}
    if record.dataset_id:
        initial_meta["dataset_id"] = record.dataset_id
    if record.data_quality and record.data_quality != "unknown":
        initial_meta["data_quality"] = record.data_quality
    if record.source_label:
        initial_meta["source_label"] = record.source_label

    if source is None:
        source = SourceDocument(
            country_id=country_id,
            publisher=record.publisher or _DEFAULT_PUBLISHER,
            title=record.source_label or settings.dataset_title("budgets"),
            url=url,
            file_path=None,
            fetch_date=now,
            doc_type=DocumentType.BUDGET,
            md5=None,
            meta=initial_meta,
        )
        session.add(source)
        session.flush()
    else:
        meta = _source_metadata_for_update(source)
        if record.dataset_id and "dataset_id" not in meta:
            meta["dataset_id"] = record.dataset_id
        # Always reflect the *latest* data_quality/source_label so a COB
        # re-seed promotes an older "estimated" fixture row to "official".
        if record.data_quality and record.data_quality != "unknown":
            meta["data_quality"] = record.data_quality
        if record.source_label:
            meta["source_label"] = record.source_label
            source.title = record.source_label
        source.meta = meta
        _correct_declared_publisher(source, record)

    source.status = DocumentStatus.AVAILABLE
    source.last_seen_at = now
    return source


def _ensure_period(
    session: Session,
    country_id: int,
    record: BudgetRecord,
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


def _resolve_entity(
    session: Session, record: BudgetRecord
) -> Tuple[Optional[Entity], Optional[str]]:
    """Resolve a county, tolerating COB PDF text-extraction artifacts.

    A cell reading "Taita Tav eta" slugified to `taita-tav-eta-county` and
    matched nothing, so that county's budget was dropped with a warning
    nobody read. See ``utils.resolve_entity_by_slug``.
    """
    from models import EntityType

    from ...utils import resolve_entity_by_slug

    entity, matched_by = resolve_entity_by_slug(
        session, record.entity_slug, entity_type=EntityType.COUNTY
    )
    if entity is None:
        message = f"Unknown entity slug '{record.entity_slug}'"
        logger.warning(message, extra={"entity_slug": record.entity_slug})
        return None, message
    if matched_by != "exact":
        # Never resolve silently: a fuzzy match is a parser defect upstream
        # that should be visible and fixable, not papered over.
        logger.warning(
            "Entity slug '%s' resolved to '%s' via %s match — the source "
            "PDF text is mangled; row kept, upstream parsing needs a look.",
            record.entity_slug,
            entity.slug,
            matched_by,
        )
    return entity, None


def _record_hash(record: BudgetRecord, currency: str) -> str:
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
                str(record.actual_amount) if record.actual_amount is not None else None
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
    record: BudgetRecord,
    currency: str,
    source_document_id: int,
    record_hash: str,
) -> bool:
    updated = False

    for attr, value in (
        ("allocated_amount", record.allocated_amount),
        ("actual_spent", record.actual_amount),
        ("committed_amount", record.committed_amount),
        ("currency", currency),
        ("source_document_id", source_document_id),
        ("page_ref", record.page_ref),
    ):
        if value is None and record.data_quality != "official":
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


def _line_is_official(line: BudgetLine, source: SourceDocument) -> bool:
    """Whether the currently linked row claims a source-backed publication."""
    if isinstance(source.meta, dict) and source.meta.get("data_quality") == "official":
        return True
    provenance = line.provenance
    return bool(
        isinstance(provenance, list)
        and any(
            isinstance(entry, dict) and entry.get("data_quality") == "official"
            for entry in provenance
        )
    )


def _regressive_publication_error(
    session: Session,
    records: List[BudgetRecord],
    entities_by_slug: dict[str, Entity],
    default_url: str,
) -> Optional[str]:
    """Refuse a stale edition or fixture collision before any mutation.

    Same-date official corrections are permitted. A fallback fixture can fill
    a genuinely absent key, but cannot replace a key already backed by an
    official document. Reject the whole batch so its other rows and source
    metadata cannot be partly written when one key collides.
    """
    from ...utils import normalize_fiscal_label

    # A SourceDocument carries one quality badge. A mixed batch makes that
    # badge depend on row order, and can put modelled values under "official".
    qualities_by_url: dict[str, set[str]] = {}
    for record in records:
        qualities_by_url.setdefault(record.source_url or default_url, set()).add(
            record.data_quality
        )
    for url, qualities in qualities_by_url.items():
        if len(qualities) > 1:
            return f"Mixed county budget data quality for source document {url}"

    for record in records:
        canonical = normalize_fiscal_label(record.period_label)
        if " " not in canonical:
            year = int(canonical[2:6])
            if (record.start_date, record.end_date) != (
                date(year, 7, 1), date(year + 1, 6, 30)
            ):
                return f"Annual county budget dates disagree with {canonical}"

    official_urls = {
        r.source_url or default_url for r in records if r.data_quality == "official"
    }
    if official_urls:
        existing = session.execute(
            select(BudgetLine, FiscalPeriod, SourceDocument)
            .join(FiscalPeriod, BudgetLine.period_id == FiscalPeriod.id)
            .join(SourceDocument, BudgetLine.source_document_id == SourceDocument.id)
            .where(SourceDocument.url.in_(official_urls))
        ).all()
        newest_by_url_county: dict[tuple[str, int], date] = {}
        for line, period, source in existing:
            if not _line_is_official(line, source):
                continue
            key = (source.url, line.entity_id)
            current = newest_by_url_county.get(key)
            if current is None or period.end_date.date() > current:
                newest_by_url_county[key] = period.end_date.date()
        for record in records:
            if record.data_quality != "official":
                continue
            url = record.source_url or default_url
            current = newest_by_url_county.get(
                (url, entities_by_slug[record.entity_slug].id)
            )
            incoming = record.end_date
            if current is not None and incoming < current:
                return (
                    f"Older official county budget edition at {url}: "
                    f"incoming ends {incoming}, published edition ends {current}"
                )

        # A different document can target the same county, period and row.
        # Its earlier reporting cutoff must not replace the annual value.
        official_keys = {
            (entities_by_slug[r.entity_slug].id,
             normalize_fiscal_label(r.period_label), r.category, r.subcategory): r
            for r in records if r.data_quality == "official"
        }
        existing_keys = session.execute(
            select(BudgetLine, FiscalPeriod, SourceDocument)
            .join(FiscalPeriod, BudgetLine.period_id == FiscalPeriod.id)
            .join(SourceDocument, BudgetLine.source_document_id == SourceDocument.id)
            .where(
                BudgetLine.entity_id.in_({key[0] for key in official_keys}),
                FiscalPeriod.label.in_({key[1] for key in official_keys}),
            )
            .execution_options(populate_existing=True)
        ).all()
        for line, period, source in existing_keys:
            incoming_record = official_keys.get(
                (line.entity_id, period.label, line.category, line.subcategory)
            )
            if incoming_record is None:
                continue
            provenance = line.provenance or []
            prior = provenance[-1] if isinstance(provenance, list) and provenance else None
            if (isinstance(prior, dict) and prior.get("cob_execution_cohort") is True
                    and not incoming_record.cob_execution_cohort):
                return "County execution replacement requires a complete CoB cohort"
            if (
                _line_is_official(line, source)
                and incoming_record.end_date < period.end_date.date()
            ):
                return (
                    "Older official county budget report would replace a "
                    f"newer source-backed row {line.id}"
                )

    nonofficial = [r for r in records if r.data_quality != "official"]
    if nonofficial:
        nonofficial_urls = {r.source_url or default_url for r in nonofficial}
        same_url_rows = session.execute(
            select(BudgetLine, SourceDocument)
            .join(SourceDocument, BudgetLine.source_document_id == SourceDocument.id)
            .where(SourceDocument.url.in_(nonofficial_urls))
        ).all()
        if any(_line_is_official(line, source) for line, source in same_url_rows):
            return (
                "Fixture or unverified county budget batch would change a "
                "source-backed document and withdraw its current revenue rows"
            )
        keys = {
            (
                entities_by_slug[r.entity_slug].id,
                normalize_fiscal_label(r.period_label),
                r.category,
                r.subcategory,
            )
            for r in nonofficial
        }
        existing = session.execute(
            select(BudgetLine, FiscalPeriod, SourceDocument)
            .join(FiscalPeriod, BudgetLine.period_id == FiscalPeriod.id)
            .join(SourceDocument, BudgetLine.source_document_id == SourceDocument.id)
            .where(
                BudgetLine.entity_id.in_({key[0] for key in keys}),
                FiscalPeriod.label.in_({key[1] for key in keys}),
            )
        ).all()
        for line, period, source in existing:
            key = (line.entity_id, period.label, line.category, line.subcategory)
            if key in keys and _line_is_official(line, source):
                return (
                    "Fixture or unverified county budget batch would replace "
                    f"source-backed row {line.id} ({period.label}, {line.category})"
                )
    return None


def persist_budget_records(
    session: Session,
    records: Iterable[BudgetRecord],
    settings: SeedingSettings,
    context: DomainRunContext,
) -> PersistenceStats:
    """Stage the native report as one before moving any accepted county totals."""
    from ...pdf_evidence import pdf_cell_bytes_match
    from ...pdf_parsers import KENYAN_COUNTIES
    from ...utils import canonicalize_slug, normalize_fiscal_label, slugify_entity
    from .fetcher import _derive_period_dates
    from .publication import WPDM_ANNUAL_PERIOD, WPDM_RECHECK_REFUSALS, reviewed_wpdm_artifact

    records = list(records)
    try:
        refuse_formula_records(records)
    except ValueError as made_up:
        return PersistenceStats(processed=len(records), skipped=len(records), errors=[str(made_up)])
    cohort = [record for record in records if record.cob_execution_cohort]
    if not cohort:
        return _persist_budget_records(session, records, settings, context)
    expected = {canonicalize_slug(slugify_entity(name)) for name in KENYAN_COUNTIES}
    prototype = cohort[0]
    try:
        period = normalize_fiscal_label(prototype.period_label)
        fiscal_year, _, subperiod = period.partition(" ")
        reported_dates = _derive_period_dates(fiscal_year, subperiod or None)
        if reviewed_wpdm_artifact(prototype.source_url, prototype.artifact_sha256) and period != WPDM_ANNUAL_PERIOD:
            return PersistenceStats(processed=len(records), skipped=len(records),
                                    errors=["Reviewed CoB annual artifact has conflicting reporting scope"])
    except ValueError:
        reported_dates = None, None
    sources = {(record.source_url, record.artifact_sha256, record.period_label,
                record.start_date, record.end_date) for record in cohort}
    if (reported_dates != (prototype.start_date.isoformat(), prototype.end_date.isoformat())
            or len(cohort) != len(expected) or len(sources) != 1
            or {canonicalize_slug(record.entity_slug) for record in cohort} != expected
            or any(record.allocated_amount is None or record.actual_amount is None
                   or record.currency != "KES" or record.data_quality != "official" for record in cohort)):
        return PersistenceStats(processed=len(records), skipped=len(records),
                                errors=["Incomplete or incompatible CoB county execution cohort"])
    evidence = prototype.source_evidence
    if len(evidence) != 2 or not all(pdf_cell_bytes_match(item) for item in evidence):
        return PersistenceStats(processed=len(records), skipped=len(records),
                                errors=["CoB county execution candidate has missing or conflicting source bytes"])
    prior = _execution_rows(session, prototype)
    if not settings.cob_verified_qualification_enabled and all(
        (row.provenance or [{}])[-1].get("cob_execution_cohort") is True for row in prior
    ):
        amounts = {canonicalize_slug(row.entity.slug): (row.allocated_amount, row.actual_spent) for row in prior}
        replay = all(amounts.get(canonicalize_slug(record.entity_slug)) ==
                     (record.allocated_amount, record.actual_amount) for record in cohort)
        if replay and _verified_execution_cohort(session, prototype, len(expected), rows=prior):
            return PersistenceStats(processed=len(records), skipped=len(records))
    may_retain_wpdm = (
        settings.cob_verified_qualification_enabled
        and reviewed_wpdm_artifact(prototype.source_url, prototype.artifact_sha256)
        and all(record.publication_evidence is None and record.publication_refusal in WPDM_RECHECK_REFUSALS
                for record in cohort)
        and _verified_execution_cohort(session, prototype, len(expected), rows=prior)
    )
    with session.begin_nested() as stage:
        result = _persist_budget_records(session, records, settings, context, may_retain_wpdm=may_retain_wpdm)
        if result.errors or not _verified_execution_cohort(session, prototype, len(expected)):
            stage.rollback()
            return PersistenceStats(processed=len(records), skipped=len(records), errors=(
                result.errors or ["CoB county execution cohort contains unverified cells"]
            ))
    return result


def _execution_rows(session, prototype):
    from ...utils import normalize_fiscal_label

    return list(session.scalars(
        select(BudgetLine)
        .join(FiscalPeriod, BudgetLine.period_id == FiscalPeriod.id)
        .join(SourceDocument, BudgetLine.source_document_id == SourceDocument.id)
        .where(FiscalPeriod.label == normalize_fiscal_label(prototype.period_label),
               SourceDocument.url == prototype.source_url,
               BudgetLine.category == "Total", BudgetLine.subcategory.is_(None))
        .execution_options(populate_existing=True)
    ))


def _verified_execution_cohort(session, prototype, expected, *, rows=None):
    from types import SimpleNamespace
    from services.figure_qualification import qualify_rows

    session.flush()
    rows = _execution_rows(session, prototype) if rows is None else rows
    if len(rows) != expected:
        return False
    views = []
    for row in rows:
        view = SimpleNamespace(**{c.key: getattr(row, c.key) for c in row.__mapper__.column_attrs})
        view.provenance = (row.provenance or [])[-1:]
        views.append(view)
    verdicts = qualify_rows(session, "budget_lines", views)
    return all(cell.get("digest") == prototype.artifact_sha256 and cell.get("source_kind") == "pdf"
               and cell.get("status") == "verified" and cell.get("value_checked") and cell.get("document_bytes_checked")
               for row in views for cell in (verdicts[row.id]["allocated_amount"], verdicts[row.id]["actual_spent"]))


def _persist_budget_records(
    session: Session,
    records: Iterable[BudgetRecord],
    settings: SeedingSettings,
    context: DomainRunContext,
    *,
    may_retain_wpdm=False,
) -> PersistenceStats:
    """Upsert a batch of budget records.

    Performance-critical: previously this ran the SELECT-then-upsert
    sequence ONCE PER RECORD (4 round-trips × N records). Against a
    remote Supabase at ~150 ms RTT that blew past the per-domain 10-min
    budget on fixture-scale inputs. The rewrite preloads all lookups
    in four bulk queries and resolves per-record work in-memory, so
    total DB round-trips for N records are O(1) + a single final flush.
    """
    from ...utils import canonicalize_slug, normalize_fiscal_label

    stats = PersistenceStats()
    stats.qualification = {"enabled": settings.cob_verified_qualification_enabled, "qualified": 0, "withheld": 0, "reasons": {}}
    records = list(records)
    stats.processed = len(records)
    if not records:
        return stats

    # Re-canonicalise every incoming slug at the boundary. Fixtures and
    # partner exports occasionally carry slugs with apostrophes or stray
    # whitespace ("murang'a-county", "Muranga County"). Slugify here so
    # the rest of the pipeline only sees the DB's canonical form.
    for r in records:
        r.entity_slug = canonicalize_slug(r.entity_slug)

    # ── 1. Bulk-load entities ────────────────────────────────────
    entity_slugs = {r.entity_slug for r in records}
    entities_by_slug: dict[str, Entity] = {}
    if entity_slugs:
        rows = session.execute(
            select(Entity).where(Entity.slug.in_(entity_slugs))
        ).scalars().all()
        entities_by_slug = {e.slug: e for e in rows}

    # Drop records whose entity we can't resolve; surface once-each.
    #
    # The bulk preload above matches on EXACT slug only, which is a fast path,
    # not the resolution rule. `_resolve_entity` below was taught to tolerate
    # COB's text-extraction artifacts ("Taita Tav eta" -> taita-tav-eta-county)
    # but this path was not, so every Taita Taveta row was dropped here on
    # every run — with a warning nobody read, which is how it survived. A miss
    # now goes through the same tolerant resolver before anything is discarded.
    from models import EntityType

    from ...utils import resolve_entity_by_slug

    resolvable: List[BudgetRecord] = []
    unknown_slugs_reported: set[str] = set()
    artifact_slugs_reported: set[str] = set()
    for record in records:
        if record.entity_slug in entities_by_slug:
            resolvable.append(record)
            continue

        entity, matched_by = resolve_entity_by_slug(
            session, record.entity_slug, entity_type=EntityType.COUNTY
        )
        if entity is not None:
            # Key it by the ARTIFACT slug: every downstream lookup in this
            # function is entities_by_slug[record.entity_slug].
            entities_by_slug[record.entity_slug] = entity
            resolvable.append(record)
            if (
                matched_by != "exact"
                and record.entity_slug not in artifact_slugs_reported
            ):
                # Never resolve silently — a fuzzy match is a parser defect
                # upstream that should stay visible and fixable.
                logger.warning(
                    "county resolved via %s, not exact slug: %r -> %r",
                    matched_by,
                    record.entity_slug,
                    entity.slug,
                    extra={"entity_slug": record.entity_slug},
                )
                artifact_slugs_reported.add(record.entity_slug)
            continue

        stats.skipped += 1
        msg = f"Unknown entity slug '{record.entity_slug}'"
        stats.errors.append(msg)
        if record.entity_slug not in unknown_slugs_reported:
            logger.warning(msg, extra={"entity_slug": record.entity_slug})
            unknown_slugs_reported.add(record.entity_slug)

    if not resolvable:
        return stats

    regression = _regressive_publication_error(
        session, resolvable, entities_by_slug, settings.budgets_dataset_url
    )
    if regression:
        logger.warning(regression)
        stats.errors.append(regression)
        stats.skipped += len(resolvable)
        return stats

    now = datetime.now(timezone.utc)

    # ── 2. Bulk-load + touch source documents ────────────────────
    # SourceDocument is keyed by url. One query for everything we'll
    # reference; meta/title refreshes happen in-memory per-record so
    # the "latest record wins" semantics of the old code are preserved.
    urls = {
        (r.source_url or settings.budgets_dataset_url) for r in resolvable
    }
    existing_sources = {
        s.url: s
        for s in session.execute(
            select(SourceDocument).where(SourceDocument.url.in_(urls))
        )
        .scalars()
        .all()
    }
    # Validate the entire source set before touching a title, publisher, digest,
    # period or row. A malformed later source must not partly apply the batch.
    for source in existing_sources.values():
        try:
            _source_metadata_for_update(source)
        except ValueError as exc:
            message = str(exc)
            logger.warning(message)
            stats.errors.append(message)
            stats.skipped += len(resolvable)
            return stats
    prior_document_digests = {source.id: _source_metadata_for_update(source).get("sha256")
        for source in existing_sources.values()}

    sources_by_url: dict[str, SourceDocument] = {}
    for record in resolvable:
        url = record.source_url or settings.budgets_dataset_url
        source = sources_by_url.get(url) or existing_sources.get(url)

        if source is None:
            entity = entities_by_slug[record.entity_slug]
            initial_meta: dict = {}
            if record.dataset_id:
                initial_meta["dataset_id"] = record.dataset_id
            if record.data_quality and record.data_quality != "unknown":
                initial_meta["data_quality"] = record.data_quality
            if record.source_label:
                initial_meta["source_label"] = record.source_label
            source = SourceDocument(
                country_id=entity.country_id,
                publisher=record.publisher or _DEFAULT_PUBLISHER,
                title=record.source_label or settings.dataset_title("budgets"),
                url=url,
                file_path=None,
                fetch_date=now,
                doc_type=DocumentType.BUDGET,
                md5=None,
                meta=initial_meta,
            )
            session.add(source)
        else:
            meta = _source_metadata_for_update(source)
            if record.dataset_id and "dataset_id" not in meta:
                meta["dataset_id"] = record.dataset_id
            # Latest-wins: re-seeds with real COB data should upgrade
            # a prior "estimated" fixture row to "official".
            if record.data_quality and record.data_quality != "unknown":
                meta["data_quality"] = record.data_quality
            if record.source_label:
                meta["source_label"] = record.source_label
                source.title = record.source_label
            source.meta = meta
            _correct_declared_publisher(source, record)

        source.status = DocumentStatus.AVAILABLE
        source.last_seen_at = now
        if record.artifact_sha256:
            meta = _source_metadata_for_update(source)
            meta["sha256"] = record.artifact_sha256
            source.meta = meta
        elif record.data_quality == "official" and "sha256" in source.meta:
            # A replacement at the same URL may no longer identify its bytes.
            # The old digest remains on historical row provenance, but cannot
            # describe this document's current values without a fresh assertion.
            meta = dict(source.meta)
            meta.pop("sha256")
            source.meta = meta
        sources_by_url[url] = source

    # ── 3. Bulk-load + ensure fiscal periods ─────────────────────
    # Compose the set of (country_id, canonical_label) pairs we need.
    period_keys: set[Tuple[int, str]] = set()
    for record in resolvable:
        entity = entities_by_slug[record.entity_slug]
        period_keys.add(
            (entity.country_id, normalize_fiscal_label(record.period_label))
        )

    existing_periods: dict[Tuple[int, str], FiscalPeriod] = {}
    if period_keys:
        country_ids = {cid for cid, _ in period_keys}
        labels = {lbl for _, lbl in period_keys}
        rows = session.execute(
            select(FiscalPeriod).where(
                FiscalPeriod.country_id.in_(country_ids),
                FiscalPeriod.label.in_(labels),
            )
        ).scalars().all()
        existing_periods = {(p.country_id, p.label): p for p in rows}

    periods_by_key: dict[Tuple[int, str], FiscalPeriod] = {}
    for record in resolvable:
        entity = entities_by_slug[record.entity_slug]
        canonical = normalize_fiscal_label(record.period_label)
        key = (entity.country_id, canonical)
        if key in periods_by_key:
            continue
        period = existing_periods.get(key)
        if period is None:
            period = FiscalPeriod(
                country_id=entity.country_id,
                label=canonical,
                start_date=datetime.combine(
                    record.start_date, time.min, tzinfo=timezone.utc
                ),
                end_date=datetime.combine(
                    record.end_date, time.max, tzinfo=timezone.utc
                ),
            )
            session.add(period)
        periods_by_key[key] = period

    # Flush so new SourceDocuments and FiscalPeriods get primary keys
    # before we reference them in BudgetLines below.
    session.flush()

    # ── 4. Bulk-load existing BudgetLines by (entity, period) ────
    # Over-selects if records only cover a subset of entity×period
    # combos, but typical run is ~47 counties × ~3 FYs × ~20 categories
    # ≈ a few thousand rows — trivial compared with what we avoid.
    entity_ids = {entities_by_slug[r.entity_slug].id for r in resolvable}
    period_ids = {
        periods_by_key[
            (
                entities_by_slug[r.entity_slug].country_id,
                normalize_fiscal_label(r.period_label),
            )
        ].id
        for r in resolvable
    }
    existing_lines: dict[Tuple[int, int, str, Optional[str]], BudgetLine] = {}
    if entity_ids and period_ids:
        rows = session.execute(
            select(BudgetLine).where(
                BudgetLine.entity_id.in_(entity_ids),
                BudgetLine.period_id.in_(period_ids),
            )
        ).scalars().all()
        existing_lines = {
            (l.entity_id, l.period_id, l.category, l.subcategory): l for l in rows
        }
    prior_sources = {key: (line.source_document_id, line.source_hash, line.publishable,
        prior_document_digests.get(line.source_document_id)) for key, line in existing_lines.items()}
    prior_cells = {}
    if may_retain_wpdm:
        for key, line in existing_lines.items():
            previous = (line.provenance or [{}])[-1]
            if (line.publishable is True and not line.quarantine_reason and isinstance(previous, dict)
                    and previous.get("cob_execution_cohort") is True):
                prior_cells[key] = previous.get("source_evidence")

    # ── 5. Resolve every record against the in-memory dicts ──────
    # New rows are buffered into `new_line_values` and emitted as a
    # single Core-level INSERT at the end of the pass. This replaces
    # the previous session.add()-per-row path whose implicit flush
    # issued one round-trip per row against Supabase — on a 1,880-row
    # fixture that was ~5 min just for the INSERTs. A single
    # INSERT ... VALUES (...), (...), (...) collapses that to one trip.
    new_line_values: List[dict] = []
    claimed_keys: set[Tuple[int, int, str, Optional[str]]] = set()

    for record in resolvable:
        entity = entities_by_slug[record.entity_slug]
        url = record.source_url or settings.budgets_dataset_url
        source = sources_by_url[url]
        canonical = normalize_fiscal_label(record.period_label)
        period = periods_by_key[(entity.country_id, canonical)]

        currency = record.currency or settings.budget_default_currency
        provenance_entry: dict[str, object] = {}
        if record.dataset_id:
            provenance_entry["dataset_id"] = record.dataset_id
        if context.job_id is not None:
            provenance_entry["ingestion_job_id"] = context.job_id
        if record.data_quality and record.data_quality != "unknown":
            provenance_entry["data_quality"] = record.data_quality
        if record.source_label:
            provenance_entry["source_label"] = record.source_label
        if record.artifact_sha256:
            provenance_entry["artifact_sha256"] = record.artifact_sha256
        if record.cob_execution_cohort:
            provenance_entry["cob_execution_cohort"] = True
        if record.page_ref:
            provenance_entry["page_ref"] = record.page_ref
        if record.revenue_coverage:
            provenance_entry["revenue_coverage"] = record.revenue_coverage
        provenance_entry["ingested_at"] = datetime.now(timezone.utc).isoformat()

        if record.source_evidence:
            from ...pdf_evidence import bind_pdf_evidence
            provenance_entry["source_evidence"] = bind_pdf_evidence(session, source, record.source_evidence,
                identity={"entity_id": entity.id, "geography": entity.canonical_name, "period": period.label,
                          "unit": currency, "basis": "actual", "dimensions": {
                              "category": record.category, "subcategory": record.subcategory,
                              "line_type": existing_lines.get((entity.id, period.id, record.category, record.subcategory)).line_type
                              if (entity.id, period.id, record.category, record.subcategory) in existing_lines else None}},
                values={"allocated_amount": record.allocated_amount, "actual_spent": record.actual_amount,
                        "committed_amount": record.committed_amount})

        record_hash = _record_hash(record, currency)
        key = (entity.id, period.id, record.category, record.subcategory)
        existing = existing_lines.get(key)

        if existing is None:
            # Guard against the same (entity, period, category, subcategory)
            # appearing twice in one batch — the DB's unique constraint
            # would otherwise kill the bulk INSERT mid-flight.
            if key in claimed_keys:
                continue
            claimed_keys.add(key)
            new_line_values.append(
                {
                    "entity_id": entity.id,
                    "period_id": period.id,
                    "category": record.category,
                    "subcategory": record.subcategory,
                    "currency": currency,
                    "allocated_amount": record.allocated_amount,
                    "actual_spent": record.actual_amount,
                    "committed_amount": record.committed_amount,
                    "source_document_id": source.id,
                    "notes": record.notes,
                    "page_ref": record.page_ref,
                    "provenance": [provenance_entry] if provenance_entry else [],
                    "source_hash": record_hash,
                }
            )
            stats.created += 1
        else:
            if _apply_line(existing, record, currency, source.id, record_hash):
                stats.updated += 1
            # Official replacements withdraw omitted notes just as they
            # withdraw omitted amounts/page references. Keeping the old note
            # could attach a superseded accounting basis to the new figures.
            if (
                record.notes or record.data_quality == "official"
            ) and existing.notes != record.notes:
                existing.notes = record.notes
                stats.updated += 1

            if provenance_entry:
                provenance = list(existing.provenance or [])

                # Dedupe key intentionally excludes ingestion_job_id and
                # ingested_at so an idempotent re-seed (same dataset,
                # same quality, same source label, no changed values)
                # doesn't append a fresh entry and thereby mark the row
                # dirty. Before this trim every nightly run added an
                # entry per record → 1,880 UPDATE statements on a
                # no-change re-seed (~3 min over Frankfurt RTT).
                # The audit trail of "which job last touched the row"
                # is still on the IngestionJob row itself.
                def _dedupe_key(e: dict) -> tuple:
                    return (
                        e.get("dataset_id"),
                        e.get("data_quality"),
                        e.get("source_label"),
                        e.get("artifact_sha256"),
                        e.get("page_ref"),
                        e.get("revenue_coverage"),
                        e.get("source_evidence"),
                        e.get("cob_execution_cohort"),
                    )

                new_key = _dedupe_key(provenance_entry)
                if not any(_dedupe_key(p) == new_key for p in provenance):
                    provenance.append(provenance_entry)
                    existing.provenance = provenance

    # ── 6. Bulk-INSERT all the new rows in one statement ─────────
    if new_line_values:
        session.execute(insert(BudgetLine), new_line_values)

    session.flush()
    _qualify_written_records(session, resolvable, settings, context, claimed_keys,
        entities_by_slug, periods_by_key, prior_sources, stats, prior_cells=prior_cells)

    # ── 7. A document's rows live only in the periods it covers ───
    # The upsert key includes the period, so re-filing a document under the
    # right period INSERTS beside the old rows and never touches them. That is
    # what the CBIRR for the first nine months of FY2025/26 needs: every
    # edition before this fix was filed under FY2024/25 (the parser's fallback
    # year), and those 188 rows would otherwise go on answering for FY2024/25
    # beside the corrected FY2025/26 9M set.
    #
    # Scoped three ways so it can only ever remove a stale copy of what this
    # batch just wrote: the same source document, the same counties, and a
    # period this batch did not write for that document. A document this batch
    # wrote nothing for is untouched, so a parse that returned nothing deletes
    # nothing; and a fixture that spans several years keeps every year it
    # still asserts.
    stats.superseded += _remove_rows_filed_under_other_periods(
        session,
        [
            (
                sources_by_url[r.source_url or settings.budgets_dataset_url].id,
                entities_by_slug[r.entity_slug].id,
                periods_by_key[
                    (
                        entities_by_slug[r.entity_slug].country_id,
                        normalize_fiscal_label(r.period_label),
                    )
                ].id,
            )
            for r in resolvable
        ],
    )

    # ── 8. Revenue receipts: each parse is the whole set for its document ──
    # A county's receipts are published only when its table reconciles, so a
    # re-parse that refuses a county (a stricter parser, a corrected table)
    # or renames a stream must take the earlier rows with it — otherwise
    # they stay published from a parse the current code would not stand by.
    stats.superseded += _remove_revenue_receipts_not_reasserted(
        session,
        [
            (
                sources_by_url[r.source_url or settings.budgets_dataset_url].id,
                entities_by_slug[r.entity_slug].id,
                periods_by_key[
                    (
                        entities_by_slug[r.entity_slug].country_id,
                        normalize_fiscal_label(r.period_label),
                    )
                ].id,
                r.category,
                r.subcategory,
            )
            for r in resolvable
        ],
    )

    return stats


def _same_execution_cells(previous, current):
    """Compare independently verified observations without their acquisition IDs."""
    return isinstance(previous, list) and isinstance(current, list) and len(previous) == len(current) == 2 and all(
        isinstance(old, dict) and isinstance(new, dict)
        and {key: value for key, value in old.items() if key != "receipt"}
        == {key: value for key, value in new.items() if key != "receipt"}
        for old, new in zip(previous, current, strict=True)
    )


def _qualify_written_records(session, records, settings, context, new_keys, entities, periods, prior_sources, stats, *, prior_cells):
    """Explicit new-row qualification; existing manual holds are never released."""
    from collections import Counter
    from types import SimpleNamespace
    from ...utils import normalize_fiscal_label
    from services.figure_qualification import qualify_rows
    from .publication import WPDM_RECHECK_REFUSALS, bind_publication_date, retained_wpdm_publication_is_valid
    if not settings.cob_verified_qualification_enabled and not any(prior[2] is True for prior in prior_sources.values()):
        return
    inputs = {}
    for record in records:
        entity = entities[record.entity_slug]
        period = periods[(entity.country_id, normalize_fiscal_label(record.period_label))]
        key = (entity.id, period.id, record.category, record.subcategory)
        inputs.setdefault(key, []).append(record)
    if settings.cob_verified_qualification_enabled and (context.dry_run or type(context.job_id) is not int or context.job_id <= 0 or len(inputs) > 1000):
        raise ValueError("Bounded committed CoB qualification context required")
    rows = session.scalars(select(BudgetLine).where(BudgetLine.entity_id.in_({k[0] for k in inputs}),
        BudgetLine.period_id.in_({k[1] for k in inputs})).with_for_update().execution_options(populate_existing=True)).all()
    reasons = Counter()
    bound_dates = {}
    retained_dates = {}
    retained_reasons = Counter()
    for row in rows:
        key = (row.entity_id, row.period_id, row.category, row.subcategory)
        if key not in inputs:
            continue
        candidates = inputs[key]
        reason, record = None, candidates[0]
        if len(candidates) != 1:
            reason = "ambiguous_record_qualification"
        source = session.get(SourceDocument, row.source_document_id)
        if not settings.cob_verified_qualification_enabled:
            prior = prior_sources.get(key)
            if (prior and row.publishable is True and not row.quarantine_reason
                    and (prior[:2] != (row.source_document_id, row.source_hash)
                        or prior[3] != record.artifact_sha256)):
                row.publishable = False
                row.quarantine_reason = "cob_changed_qualification_disabled"
                reasons["changed_qualification_disabled"] += 1
                stats.qualification["withheld"] += 1
            continue
        lineage = [p for p in (row.provenance or []) if isinstance(p, dict)
            and type(p.get("ingestion_job_id")) is int and p["ingestion_job_id"] == context.job_id]
        if len(lineage) != 1 or record.source_url != source.url or record.artifact_sha256 != source.meta.get("sha256"):
            reason = reason or "exact_ingestion_artifact_required"
        if row.quarantine_reason or key not in new_keys and row.publishable is not True:
            reason = "existing_publication_hold"
        elif key not in new_keys and prior_sources.get(key, (None, None))[0] != row.source_document_id:
            reason = "source_changed_review_required"
        elif record.data_quality != "official":
            reason = reason or "official_source_required"
        if reason is None and (
            record.cob_execution_cohort and record.publication_evidence is None
            and record.publication_refusal in WPDM_RECHECK_REFUSALS
            and prior_sources.get(key) == (source.id, row.source_hash, True, record.artifact_sha256)
            and _same_execution_cells(prior_cells.get(key), lineage[0].get("source_evidence"))
        ):
            if source.id not in retained_dates:
                retained_dates[source.id] = retained_wpdm_publication_is_valid(session, source)
            if retained_dates[source.id]:
                retained_reasons[record.publication_refusal] += 1
                continue
        if reason is None:
            cache_key = (source.id, id(record.publication_evidence), record.artifact_sha256)
            if cache_key not in bound_dates:
                bound_dates[cache_key] = bind_publication_date(session, source,
                    record.publication_evidence, digest=record.artifact_sha256)
            publication, refusal = bound_dates[cache_key]
            if publication is None:
                reason = record.publication_refusal or refusal
            else:
                source.meta = {**source.meta, "publication_date": publication["publication_date"],
                    "publication_date_evidence": publication}
                view = SimpleNamespace(**{c.key: getattr(row, c.key) for c in row.__table__.columns})
                view.provenance = lineage
                verdict = qualify_rows(session, "budget_lines", [view])[row.id]["actual_spent"]
                if (verdict["status"] != "verified" or verdict["source_kind"] != "pdf"
                        or verdict["document_bytes_checked"] is not True or verdict["value_checked"] is not True
                        or verdict["digest"] != record.artifact_sha256):
                    reason = "actual_spending_evidence_unverified"
        if reason:
            reasons[reason] += 1
            stats.qualification["withheld"] += 1
            if row.publishable is True and not row.quarantine_reason:
                row.publishable = False
                row.quarantine_reason = "cob_verified_qualification_refused"
        else:
            row.publishable = True
            stats.qualification["qualified"] += 1
    stats.qualification["reasons"] = dict(reasons)
    if retained_reasons:
        stats.qualification["retained"] = retained_reasons.total()
        stats.qualification["retention_reasons"] = dict(retained_reasons)
    session.flush()


def _remove_revenue_receipts_not_reasserted(
    session: Session, written: List[Tuple[int, int, int, str, Optional[str]]]
) -> int:
    """Delete a document's revenue-receipts rows this batch did not write.

    Scoped to documents and counties the batch wrote anything for, so a run
    that wrote nothing removes nothing.
    """
    from services.county_budget import REVENUE_RECEIPTS_CATEGORY

    docs = {doc for doc, *_ in written}
    entities = {entity for _doc, entity, *_ in written}
    keep = {
        (doc, entity, period, sub)
        for doc, entity, period, category, sub in written
        if category == REVENUE_RECEIPTS_CATEGORY
    }
    if not docs:
        return 0
    stale = [
        line
        for line in session.execute(
            select(BudgetLine).where(
                BudgetLine.source_document_id.in_(docs),
                BudgetLine.entity_id.in_(entities),
                BudgetLine.category == REVENUE_RECEIPTS_CATEGORY,
            )
        )
        .scalars()
        .all()
        if (line.source_document_id, line.entity_id, line.period_id, line.subcategory)
        not in keep
    ]
    for line in stale:
        session.delete(line)
    if stale:
        logger.warning(
            "removed %d revenue-receipts row(s) this parse no longer yields "
            "(%d county(ies))",
            len(stale),
            len({line.entity_id for line in stale}),
        )
        session.flush()
    return len(stale)


def _remove_rows_filed_under_other_periods(
    session: Session, written: List[Tuple[int, int, int]]
) -> int:
    """Delete rows of each written document that sit outside its written periods.

    ``written`` is ``(source_document_id, entity_id, period_id)`` per record.
    Returns how many rows were removed, and logs each document's count.
    """
    periods_by_doc: dict[int, set[int]] = {}
    entities_by_doc: dict[int, set[int]] = {}
    for doc_id, entity_id, period_id in written:
        periods_by_doc.setdefault(doc_id, set()).add(period_id)
        entities_by_doc.setdefault(doc_id, set()).add(entity_id)

    removed = 0
    for doc_id, keep in periods_by_doc.items():
        stale = (
            session.execute(
                select(BudgetLine).where(
                    BudgetLine.source_document_id == doc_id,
                    BudgetLine.entity_id.in_(entities_by_doc[doc_id]),
                    BudgetLine.period_id.notin_(keep),
                )
            )
            .scalars()
            .all()
        )
        if not stale:
            continue
        logger.warning(
            "source document %s: removing %d budget line(s) filed under "
            "period(s) %s — this run files the document under %s",
            doc_id,
            len(stale),
            sorted({line.period_id for line in stale}),
            sorted(keep),
        )
        for line in stale:
            session.delete(line)
        removed += len(stale)
    if removed:
        session.flush()
    return removed


__all__ = ["PersistenceStats", "persist_budget_records"]
