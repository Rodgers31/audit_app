"""Opt-in KNBS workbook ingestion through native OpenData ownership."""
from datetime import datetime, timezone
import re

from ...freshness import mark_live, mark_refused
from ...registries import register_domain
from ...types import DomainRunResult
from . import parser, source, writer


def previous_pages(session, current_job):
    """Only terminal native receipts can supply conditional listing validators."""
    from sqlalchemy import select
    from models import IngestionJob, IngestionStatus
    from .discovery import RECEIPT_VERSION, prior_pages
    metadata = session.scalars(select(IngestionJob.meta).where(
        IngestionJob.domain == 'opendata', IngestionJob.id != current_job,
        IngestionJob.status.in_([IngestionStatus.COMPLETED, IngestionStatus.COMPLETED_WITH_ERRORS]))
        .order_by(IngestionJob.id.desc()).limit(8)).all()
    for meta in metadata:
        if type(meta) is dict and 'release_discovery' in meta:
            receipt = meta['release_discovery']
            if type(receipt) is not dict or receipt.get('version') != RECEIPT_VERSION:
                raise source.OpenDataSourceRefused('KNBS prior native receipt version refused')
            return prior_pages(receipt.get('pages'))
    return None


def last_recorded_edition(session):
    """Read-side history only; this is not fresh source/financial verification."""
    from sqlalchemy import select
    from models import SourceDocument, Extraction
    compatible = session.execute(select(
        SourceDocument.id, Extraction.id, SourceDocument.meta,
        Extraction.extracted_json['artifact_sha256'].astext)
        .join(Extraction, Extraction.source_document_id == SourceDocument.id)
        .where(SourceDocument.publisher == source.PUBLISHER, Extraction.extractor == parser.EDITION_EXTRACTOR)
        .order_by(SourceDocument.meta['report_year'].astext.desc(), Extraction.id.desc())
        .limit(1)).one_or_none()
    if compatible:
        from .discovery import official_url
        document_id, extraction_id, meta, digest = compatible
        if (type(meta) is not dict or type(digest) is not str or re.fullmatch(r'[0-9a-f]{64}', digest) is None
                or meta.get('artifact_sha256') != digest or type(meta.get('report_year')) is not int
                or not 2027 <= meta['report_year'] <= 2099):
            raise source.OpenDataSourceRefused('KNBS recorded edition provenance differs')
        report = official_url(meta.get('report_url'), 'report')
        if not report.endswith(f"/{meta['report_year']}-economic-survey/"):
            raise source.OpenDataSourceRefused('KNBS recorded edition report differs')
        return {'source_document_id': document_id, 'extraction_id': extraction_id,
                'artifact_sha256': digest, 'report_url': report,
                'evidence': 'recorded_source_extraction_only_not_fresh_verification'}
    rows = session.execute(select(SourceDocument.id, Extraction.id,
        Extraction.extracted_json['artifact_sha256'].astext)
        .join(Extraction, Extraction.source_document_id == SourceDocument.id)
        .where(SourceDocument.url == source.URL, Extraction.extractor == parser.EXTRACTOR)
        .order_by(Extraction.id.desc()).limit(2)).all()
    if len(rows) > 1:
        raise source.OpenDataSourceRefused('KNBS recorded accepted edition identity is ambiguous')
    if not rows:
        return None
    document_id, extraction_id, digest = rows[0]
    if type(digest) is not str or digest != source.SHA256:
        raise source.OpenDataSourceRefused('KNBS recorded extraction identity differs')
    return {'source_document_id': document_id, 'extraction_id': extraction_id,
            'artifact_sha256': source.SHA256, 'report_url': source.REPORT_URL,
            'evidence': 'recorded_source_extraction_only_not_fresh_verification'}


def quarantined(session, started, context, receipt):
    receipt['last_recorded_edition'] = last_recorded_edition(session)
    mark_refused('opendata', reason='release_quarantined', detail=receipt['reason'])
    return DomainRunResult(domain='opendata', started_at=started,
        finished_at=datetime.now(timezone.utc), dry_run=context.dry_run,
        errors=['KNBS review candidate quarantined: ' + receipt['reason']],
        metadata={'release_discovery': receipt, 'extraction_status': 'not_accepted',
                  'verification_status': 'source_candidate_not_publication_qualified'})


@register_domain("opendata")
def run(session, settings, context):
    started = datetime.now(timezone.utc)
    try:
        if settings.opendata_ingestion_enabled is not True:
            raise source.OpenDataSourceRefused("OpenData ingestion is disabled; explicit reviewed-source opt-in required")
        if settings.knbs_release_discovery_enabled is True:
            from .discovery import KnbsDiscoveryProgress, discover

            context.knbs_discovery = KnbsDiscoveryProgress()
        writer.require_ownership(session, context, lock=False)
        discovery_receipt = None
        if settings.knbs_release_discovery_enabled is True:
            previous = previous_pages(session, context.job_id)
            discovery_receipt, payload, fetched_at = discover(settings, previous, progress=context.knbs_discovery)
            # Re-prove ownership after transport even when there are no fact writes.
            writer.require_ownership(session, context)
            if payload is None:
                return quarantined(session, started, context, discovery_receipt)
        else:
            payload, fetched_at = source.fetch_publication()
        compatible = discovery_receipt is not None and discovery_receipt['status'] == 'compatible_contract_eligible'
        if compatible:
            year, _, _ = writer.compatible_arguments(discovery_receipt, payload)
            parsed = parser.parse_compatible_publication(payload, year)
        else:
            parsed = parser.parse_publication(payload)

        gcp_result = None
        poverty_result = None
        if settings.knbs_gcp_context_enabled is True:
            from . import gcp

            gcp_receipt, gcp_reconciliation = gcp.acquire(settings)
        if settings.knbs_poverty_context_enabled is True:
            from . import poverty

            poverty_receipt = poverty.acquire(settings)

        if compatible:
            try:
                stats = writer.persist(session, context, payload, parsed, fetched_at, edition=discovery_receipt)
            except writer.EditionRevisionRefused as refusal:
                discovery_receipt.update(status='quarantined_review_candidate', reason=str(refusal))
                return quarantined(session, started, context, discovery_receipt)
        else:
            stats = writer.persist(session, context, payload, parsed, fetched_at)
        if settings.knbs_gcp_context_enabled is True:
            gcp_result = gcp.persist(session, context, gcp_receipt, gcp_reconciliation)
        if settings.knbs_poverty_context_enabled is True:
            poverty_result = poverty.persist(session, context, poverty_receipt)
        if discovery_receipt is not None:
            # Include newly inserted extraction history in the terminal receipt.
            discovery_receipt['last_recorded_edition'] = last_recorded_edition(session)
    except Exception as exc:
        # OpenDataSourceRefused messages are fixed, bounded diagnostics; other errors
        # are named by type only.
        detail = str(exc) if isinstance(exc, source.OpenDataSourceRefused) else type(exc).__name__
        mark_refused("opendata", reason="supported_workbook_unavailable_or_invalid", detail=detail)
        raise
    mark_live("opendata", detail="KNBS Table 5.13 workbook cells extracted with source discrepancies and labels retained; publication unqualified")
    result = DomainRunResult(domain="opendata", started_at=started, finished_at=datetime.now(timezone.utc),
        dry_run=context.dry_run, items_processed=parsed["numeric_cells"], items_created=stats["created"],
        metadata={"source_url": discovery_receipt["workbook_url"] if compatible else source.URL, "artifact_sha256": parsed["artifact_sha256"],
                  "publication_stage": "mixed_as_published", "sheet": parsed["sheet"],
                  "missing_cells": parsed["missing_cells"], "table": "5.13",
                  "verification_status": parsed["verification_status"], "unchanged": stats["unchanged"]})
    if gcp_result is not None:
        result.metadata["gcp_context"] = gcp_result
        result.items_created += gcp_result["created"]
    if poverty_result is not None:
        result.metadata["poverty_context"] = poverty_result
        result.items_created += poverty_result["created"]
    if discovery_receipt is not None:
        result.metadata['release_discovery'] = discovery_receipt
        scope = 'compatible' if compatible else 'pinned'
        result.metadata['extraction_status'] = (
            f'{scope}_preview' if context.dry_run
            else f'accepted_{scope}_replay' if stats['unchanged'] else f'accepted_{scope}_extraction'
        )
    if (settings.knbs_survey_report_evidence_enabled is True and not context.dry_run
            and parsed['artifact_sha256'] == source.SHA256):
        from . import survey_report
        result.metadata['knbs_survey_report'] = survey_report.record(session, settings, context)
        result.finished_at = datetime.now(timezone.utc)
    return result
