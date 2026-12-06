"""Persist revenue-by-source records."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field, replace
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Iterable, Optional

from services.figure_qualification import ObservationIdentity, qualify_rows, row_identities
from services.publication_replacement import verified_replacement
from services.response_receipts import persist_evidence, persist_receipt

from models import Country, DocumentType, Extraction, RevenueBySource, SourceDocument
from sqlalchemy import and_, select, tuple_
from sqlalchemy.orm import Session, load_only

from ...config import SeedingSettings
from ...native_report_authority import official_url
from ...types import DomainRunContext
from .annual_publication import AnnualArtifacts, NAMES, print_evidence, retained
from .historical_annual import CONFLICT_PERIOD
from .kra_discovery import ANNUAL_TOTALS, PUBLISHED_HEADS, RESIDUAL_HEAD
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
    return version if version in ("press_release", "dashboard_bundle", "annual_pdf") else None


def _measure_label(revenue_type, meta):
    return meta.get("measure") or revenue_type


def _accepted_kra_heads(session, keys, *, include_pending_financial_admission=False):
    if not keys:
        return {}
    # PostgreSQL locks the current row version. Refresh any already-loaded
    # ORM instance before using its amount or source identity for the guard.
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
        .execution_options(populate_existing=True)
    )
    return {
        _record_key(row): AcceptedRevenue(
            row.id, row.amount_billion_kes, row_identities("revenue_by_source", row)["amount_billion_kes"],
            url, _release_version(row.meta), _measure_label(row.revenue_type, row.meta),
        )
        for row, url in rows
        if isinstance(row.meta, dict) and row.meta.get("basis") == "published"
        and (row.quarantine_reason is None or include_pending_financial_admission
             and row.quarantine_reason == "native_financial_cells_unverified")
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
        meta = record.metadata
        previous = row.meta.get("annual_publication") if isinstance(row.meta, dict) else None
        # A regular replay of the historical press is independent of the
        # retained issuer disagreement. Keep its disclosure with the tax head.
        if (row.fiscal_year == CONFLICT_PERIOD and meta.get("basis") == "published"
                and "annual_publication" not in meta and isinstance(previous, dict)
                and previous.get("status") == "disputed" and previous.get("press_extraction_id")
                and previous.get("report_extraction_id")):
            meta = {**meta, "annual_publication": previous}
        _set("meta", meta)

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
    annual = [record for record in records if "_annual_artifacts" in record.metadata]
    regular = [record for record in records if "_annual_artifacts" not in record.metadata]
    if not annual:
        return _persist_with_accepted_guard(session, regular, settings, context)
    if not context.dry_run:
        from ...native_report_authority import lock_native_domain

        lock_native_domain(session, "revenue_by_source")
    stats = _persist_with_accepted_guard(session, regular, settings, context)
    if stats.errors:
        return stats
    return _publish_annual(session, annual, settings, context, stats)


def _persist_with_accepted_guard(session, records, settings, context):
    accepted = _accepted_kra_heads(session, {
        _record_key(record) for record in records if record.revenue_type in NAMES
    })
    staged, replacements, withheld = [], {}, []
    incomplete_sources = set()
    for record in records:
        key = _record_key(record)
        prior = accepted.get(key)
        # An annual total or a dashboard candidate cannot use the older
        # single-source press/fixture path, even when the amount is unchanged.
        if record.revenue_type in ANNUAL_TOTALS or _release_version(record.metadata) in ("dashboard_bundle", "annual_pdf"):
            if prior and record.amount_billion_kes != prior.amount:
                withheld.append(_withheld(record, prior, "incomparable_publisher_release"))
            if prior:
                incomplete_sources.add(prior.document_url)
            continue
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
            qualifications = qualify_rows(session, "revenue_by_source", rows, refresh_identity_map=True)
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


def _annual_receipt(session, source, receipt, extractor):
    existing = session.scalar(
        select(Extraction).where(
            Extraction.source_document_id == source.id,
            Extraction.extractor == extractor,
            Extraction.extracted_json["response_receipt"]["digest"].as_string() == receipt["digest"],
            Extraction.extracted_json["response_receipt"]["byte_check"]["status"].as_string() == "matched",
        ).order_by(Extraction.id).limit(1)
    )
    if existing is not None:
        return existing.id
    extraction = persist_receipt(session, source, receipt, extractor=extractor)
    return extraction.id if extraction.extracted_json["response_receipt"]["byte_check"]["status"] == "matched" else None


def _observed_value(source, prior):
    stated = source.get("stated_amount_billion_kes") if isinstance(source, dict) else None
    try:
        value = Decimal(stated)
        return value if value.is_finite() else prior
    except (TypeError, InvalidOperation):
        return prior


def _matches_cell(record, cell, web_kind):
    return (
        cell and cell["status"] == "matched" and record.amount_billion_kes is not None
        and record.category == ("total" if record.revenue_type in ANNUAL_TOTALS else "tax")
        and Decimal(cell[web_kind]["amount_billion_kes"]).quantize(
            Decimal(".01"), rounding=ROUND_HALF_UP,
        ) == record.amount_billion_kes
    )


def _unavailable_annual(record, meta, comparison):
    for key in ("source_evidence", "basis", "notes", "_native_report_authority"):
        meta.pop(key, None)
    meta["source"] = {key: value for key, value in meta["source"].items() if key != "stated_amount_billion_kes"}
    meta["annual_publication"] = comparison
    meta["absent_reason"] = "An agreed KRA annual observation is unavailable for this release."
    return replace(record, amount_billion_kes=None, target_billion_kes=None,
                   performance_pct=None, yoy_growth_pct=None, metadata=meta)


def _same_legacy_press_cell(prior, old, record, value):
    """Upgrade a known prior display rounding to its actual issued precision."""
    source = old.meta.get("source") or {}
    return (
        prior.document_url == record.source_url and prior.release_version in (None, "press_release")
        and isinstance(source, dict) and not source.get("sha256")
        and not old.meta.get("source_evidence") and not old.meta.get("annual_publication")
        and _observed_value(source, value) == value
        and prior.measure_label in (record.revenue_type, _measure_label(record.revenue_type, record.metadata))
        and prior.amount in (
            value.quantize(Decimal(".1"), rounding=ROUND_HALF_UP),
            value.quantize(Decimal(".01"), rounding=ROUND_HALF_UP),
        )
    )


def _publish_annual(session, records, settings, context, stats):
    artifacts = records[0].metadata["_annual_artifacts"]
    if (not isinstance(artifacts, AnnualArtifacts) or not official_url(artifacts.source_url, "revenue_by_source")
            or artifacts.web_kind not in ("dashboard", "press")
            or len({_record_key(record) for record in records}) != len(records)
            or any(record.metadata["_annual_artifacts"] is not artifacts
                   or record.source_url != artifacts.source_url or record.fiscal_year != artifacts.fiscal_year
                   or record.revenue_type not in (*NAMES, RESIDUAL_HEAD)
                   or record.publisher not in (None, _DEFAULT_PUBLISHER) for record in records)):
        stats.errors.append("KRA annual publication candidate has an invalid release identity")
        return stats
    if not retained(artifacts.web):
        stats.errors.append("KRA annual candidate web edition was not retained")
        return stats
    web_kind = artifacts.web_kind
    historical = web_kind == "press"
    if historical:
        from . import historical_annual

        try:
            historical_annual.validate_artifacts(artifacts)
        except (ValueError, OSError):
            stats.errors.append("KRA historical annual publisher artifacts could not be verified")
            return stats
    cells = artifacts.comparisons()
    country_id = _resolve_country_id(session)
    if country_id is None:
        stats.errors.append("No country found in database — seed countries first")
        return stats
    existing = {
        row.revenue_type: row
        for row in session.scalars(
            select(RevenueBySource)
            .where(RevenueBySource.fiscal_year == artifacts.fiscal_year, RevenueBySource.revenue_type.in_(NAMES))
            .order_by(RevenueBySource.revenue_type)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    }
    accepted = _accepted_kra_heads(session, {(artifacts.fiscal_year, name) for name in NAMES},
                                   include_pending_financial_admission=True)
    payload = {r.revenue_type: r for r in records}
    complete = all(name in payload and _matches_cell(payload[name], cells.get(name), web_kind) for name in NAMES)
    if historical and not complete:
        stats.errors.append("KRA historical annual candidate must match all eight reviewed cells")
        return stats
    retained_rows, proposed = [], []
    with session.begin_nested() as receipt_stage:
        source = _ensure_source_document(session, country_id, settings, records[0])
        press = None
        if historical:
            try:
                press = historical_annual.previous_receipt(
                    session, source.id, artifacts.web, extractor=historical_annual.PRESS_EXTRACTOR,
                )
            except (TypeError, KeyError, ValueError, OSError):
                receipt_stage.rollback()
                stats.errors.append("Previously retained KRA historical press receipt could not be verified")
                return stats
        web_id, web_digest = press if press else (
            _annual_receipt(session, source, artifacts.web, f"kra-annual-{web_kind}-comparison-v1"),
            artifacts.web["digest"],
        )
        report_id = None
        report_url = None
        if retained(artifacts.report):
            report_url = artifacts.report["response_url"]
            report_source = _ensure_source_document(session, country_id, settings, replace(
                records[0], source_url=report_url, source_title=f"KRA Annual Revenue Performance {artifacts.fiscal_year}",
            ))
            prior_report = None
            if historical:
                try:
                    prior_report = historical_annual.previous_receipt(
                        session, report_source.id, artifacts.report, extractor=historical_annual.REPORT_EXTRACTOR,
                    )
                except (TypeError, KeyError, ValueError, OSError):
                    receipt_stage.rollback()
                    stats.errors.append("Previously retained KRA historical infographic receipt could not be verified")
                    return stats
            report_id = prior_report[0] if prior_report else _annual_receipt(
                session, report_source, artifacts.report, "kra-annual-report-comparison-v1",
            )
        if web_id is None or retained(artifacts.report) and report_id is None:
            receipt_stage.rollback()
            stats.errors.append("KRA annual publication candidate failed retained-byte readback")
            return stats

        # Publisher catalogue availability has separate evidence and may
        # still be recorded while the numerical cohort is held.
        from ...native_report_authority import persist_native_report
        persist_native_report(session, source, records[0].metadata.get("_native_report_authority"),
                              context=context, domain="revenue_by_source")
        for record in records:
            name = record.revenue_type
            meta = {key: value for key, value in record.metadata.items() if key != "_annual_artifacts"}
            if name == RESIDUAL_HEAD:
                continue
            prior = accepted.get(_record_key(record))
            old = existing.get(name)
            cell = cells.get(name)
            value = Decimal(cell[web_kind]["amount_billion_kes"]) if cell else None
            comparable = _matches_cell(record, cell, web_kind)
            status = "matched" if comparable else "disputed" if cell and cell["status"] == "disputed" else "unavailable"
            old_source = old.meta.get("source") if prior else None
            legacy_precision = historical and prior and comparable and _same_legacy_press_cell(prior, old, record, value)
            changes_prior = prior and comparable and not legacy_precision and (
                prior.document_url not in (record.source_url, report_url)
                or _observed_value(old_source, prior.amount) != value
                or (prior.release_version == "annual_pdf" and old_source.get("sha256") != cell["report"]["sha256"])
            )
            changes_identity = prior and (
                prior.identity.dimensions["category"] != record.category
                or not legacy_precision and prior.measure_label != _measure_label(record.revenue_type, meta)
            )
            correction = changes_prior and artifacts.supersedes(old_source, name)
            if correction:
                correction_id = _annual_receipt(
                    session, source, artifacts.correction_receipt, "kra-annual-supersession-v1",
                )
                correction = correction_id is not None
            if changes_identity or changes_prior and not correction:
                status = "unproven_revision"
            if not accepted and not complete and status == "matched":
                status = "edition_incomplete"
            comparison = {
                **(cell or {}), "status": status, f"{web_kind}_extraction_id": web_id,
                "report_extraction_id": report_id,
            }
            if historical and cell:
                comparison["press"] = {**cell["press"], "sha256": web_digest}
            if correction:
                comparison["supersession"] = {"url": artifacts.correction.authority_url,
                                             "sha256": artifacts.correction.authority_digest,
                                             "extraction_id": correction_id}
            if status != "matched" and prior:
                # A temporary outage must not erase a previously retained
                # report comparison or add a new apparent issuer conflict.
                if cell is not None:
                    retained_rows.append((old, comparison))
                stats.withheld_replacements.append(_withheld(record, prior, status))
                continue
            prior_comparison = old.meta.get("annual_publication") if prior else None
            if (status == "matched" and isinstance(prior_comparison, dict)
                    and {k: v for k, v in prior_comparison.items() if k != "supersession"} ==
                    {k: v for k, v in comparison.items() if k != "supersession"}):
                stats.processed += 1
                stats.skipped += 1
                continue
            meta["annual_publication"] = comparison
            if status == "matched":
                meta.pop("absent_reason", None)
                report = cell["report"]
                reconciliation = (
                    "KRA’s dated press release and annual infographic agree on this collection."
                    if historical else "This PDF cell matches KRA's dashboard for the same measure and period."
                )
                meta.update(
                    source_evidence=print_evidence(record, report, artifacts.report, reconciliation=reconciliation),
                    source={
                        **meta["source"], "url": report_url, "version": "annual_pdf",
                        "data_url": f"{report_url}#page={report['locator']['page']}",
                        "publisher_release_url": record.source_url, "sha256": report["sha256"],
                        "reconciliation": reconciliation,
                    },
                )
                meta.pop("_native_report_authority", None)
                proposed.append(replace(
                    record, source_url=report_url, metadata=meta,
                    source_title=(f"KRA Annual Revenue Performance {artifacts.fiscal_year}" if historical
                                  else record.source_title),
                ))
            else:
                stats.withheld_replacements.append({
                    "fiscal_year": record.fiscal_year, "revenue_type": record.revenue_type,
                    "candidate_amount_billion_kes": str(record.amount_billion_kes), "reason": status,
                })
                if old is not None and old.meta.get("annual_publication") == comparison:
                    stats.processed += 1
                    stats.skipped += 1
                else:
                    proposed.append(_unavailable_annual(record, meta, comparison))

        # The comparison is separate from accepted numeric provenance.
        for row, comparison in retained_rows:
            if row.meta.get("annual_publication") != comparison:
                row.meta = {**row.meta, "annual_publication": comparison}

    with session.begin_nested() as publication:
        selected = _persist_revenue_records(session, proposed, settings, context, bind_native_report=False)
        keys = [_record_key(record) for record in proposed if record.amount_billion_kes is not None]
        if keys and not selected.errors:
            rows = list(session.scalars(select(RevenueBySource).where(
                tuple_(RevenueBySource.fiscal_year, RevenueBySource.revenue_type).in_(keys)
            )))
            qualifications = qualify_rows(session, "revenue_by_source", rows, refresh_identity_map=True)
            if len(rows) != len(keys) or any(not verified_replacement(
                row_identities("revenue_by_source", row)["amount_billion_kes"],
                row_identities("revenue_by_source", row)["amount_billion_kes"],
                qualifications[row.id]["amount_billion_kes"],
            ) for row in rows):
                selected.errors.append("KRA annual publication failed public observation verification")
        if selected.errors:
            publication.rollback()
            stats.errors.extend(selected.errors)
            stats.withheld_replacements.extend(selected.withheld_replacements)
            return stats
    stats.processed += selected.processed + len(retained_rows)
    stats.created += selected.created
    stats.updated += selected.updated
    stats.skipped += selected.skipped + len(retained_rows)
    return stats


def _persist_revenue_records(
    session: Session,
    records: Iterable[RevenueBySourceRecord],
    settings: SeedingSettings,
    context: DomainRunContext,
    *,
    bind_native_report: bool = True,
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

            if bind_native_report:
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
