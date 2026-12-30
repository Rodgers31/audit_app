"""Layer 2 — fetch a registered document and prove the bytes landed.

The audit found 48 source documents with ``status='AVAILABLE'`` and no URL
at all: availability that was never checked. This module is the only place
that may set a document AVAILABLE, and it does so only after the body has
been downloaded, validated as a PDF, and hashed.

Everything it learns is recorded on the ``source_documents`` row:
``url, file_path, md5, content_type, http_status, fetch_date,
last_verified_at``. A failed fetch records ``http_status`` and sets
``status='FAILED'`` — loudly, never silently (no-silent-fallbacks).
"""

from __future__ import annotations

import hashlib
import logging
import mimetypes
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from models import DocumentStatus, DocumentType, SourceDocument
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import SeedingSettings
from .held_reports import CHECKED_COPY_ORIGINS, NEW_ADDRESS
from .http_client import PdfDownloadError, SeedingHttpClient
from .pdf_download import cached_pdf_meta, get_or_download_pdf
from .pdf_artifact import (
    ARTIFACT_KEY, artifact_matches_document, file_identity, valid_artifact,
)

from services.audit_report_links import is_retired_address, report_for_url

logger = logging.getLogger("seeding.fetch_documents")


def _reviewed_file(url, identity) -> bool:
    """Whether these bytes are the volume we reviewed at this address."""
    report = report_for_url(url)
    return report is not None and identity["sha256"] == report.sha256


def _md5_of_file(path: Path) -> str:
    digest = hashlib.md5()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def fetch_document(
    session: Session,
    client: SeedingHttpClient,
    settings: SeedingSettings,
    *,
    url: str,
    country_id: int,
    publisher: str,
    title: str,
    doc_type: DocumentType,
    dataset_id: Optional[str] = None,
    max_seconds: Optional[float] = None,
    acquisition_context=None,
) -> SourceDocument:
    """Download ``url`` and return its up-to-date ``SourceDocument`` row.

    Find-or-create keyed on URL. On success the row carries the file path,
    md5 and HTTP bookkeeping and is AVAILABLE. On failure the row is FAILED
    with the reason in ``metadata['fetch_error']`` — and the exception is
    re-raised so the caller cannot mistake failure for success.

    If the publisher re-issued the document (md5 moved), the previous md5 is
    preserved in ``metadata['previous_md5']`` — every figure derived from
    the old bytes is unverified until re-extracted.
    """
    if acquisition_context is not None:
        from .domains.audits.acquisition import validate_audit_fetch
        doc = validate_audit_fetch(session, acquisition_context, url=url, country_id=country_id,
            publisher=publisher, doc_type=doc_type, dataset_id=dataset_id)
    else:
        doc = session.execute(
            select(SourceDocument).where(SourceDocument.url == url)
        ).scalar_one_or_none()
    if doc is None:
        doc = SourceDocument(
            country_id=country_id,
            publisher=publisher,
            title=title,
            url=url,
            fetch_date=datetime.now(timezone.utc),
            doc_type=doc_type,
            # PENDING does not exist in DocumentStatus; FAILED until bytes
            # land is the honest default — AVAILABLE is earned below.
            status=DocumentStatus.FAILED,
            meta={"dataset_id": dataset_id} if dataset_id else {},
        )
        session.add(doc)
        session.flush()

    # Same directory the nightly workflow persists via actions/cache
    # ("backend/data/seeding/cache/pdfs") — a fetched report survives
    # across runs and is not re-downloaded nightly.
    cache_dir = settings.cache_path.expanduser() / "pdfs"
    cache_dir.mkdir(parents=True, exist_ok=True)

    transfer_started = time.monotonic()
    transfer_allowance = max_seconds if max_seconds is not None else settings.pdf_download_timeout_seconds
    try:
        pdf_path = get_or_download_pdf(
            client,
            url,
            cache_dir=cache_dir,
            # The PDF lifetime (30 days), as every other PDF fetcher uses. This
            # passed cache_ttl_seconds (one day, meant for HTTP responses), so
            # nightlies ~24h apart hit the cache only when the scheduler started
            # early: run 35947298790 logged ages 86,199-86,345s.
            ttl_seconds=settings.pdf_cache_ttl_seconds,
            # A caller that starts a download late in its budget passes a
            # tighter cap. Resumable, so a short cap banks progress.
            max_seconds=(
                max_seconds
                if max_seconds is not None
                else settings.pdf_download_timeout_seconds
            ),
            max_bytes=settings.pdf_download_max_bytes,
        )
        actual_identity = file_identity(pdf_path)
    except PdfDownloadError as exc:
        if acquisition_context is not None:
            current = validate_audit_fetch(session, acquisition_context, url=url, country_id=country_id,
                publisher=publisher, doc_type=doc_type, dataset_id=dataset_id, lock=True)
            if current is None or current.id != doc.id:
                raise ValueError("Audit source changed during failed acquisition") from exc
            doc = current
        meta = dict(doc.meta or {})
        meta["fetch_error"] = str(exc)[:500]
        doc.meta = meta
        doc.status = DocumentStatus.FAILED
        doc.http_status = getattr(exc, "http_status", None)
        doc.last_seen_at = datetime.now(timezone.utc)
        session.flush()
        logger.warning("Fetch FAILED for %s: %s", url, exc)
        raise

    if acquisition_context is not None:
        # The official transfer can outlive a concurrent source/job change.
        # Recheck fresh rows before Layer-2 metadata writes, and serialize the
        # resulting binding through origin persistence in this transaction.
        current = validate_audit_fetch(session, acquisition_context, url=url, country_id=country_id,
            publisher=publisher, doc_type=doc_type, dataset_id=dataset_id, lock=True)
        if current is None or current.id != doc.id:
            raise ValueError("Audit source changed during acquisition")
        doc = current
    sidecar = cached_pdf_meta(cache_dir, url)
    archive_hit = sidecar.get("restored_from") in CHECKED_COPY_ORIGINS
    if archive_hit and doc.md5 is None and _reviewed_file(url, actual_identity):
        # Never read before (a new database): this is its first Layer-2 record.
        _record_pdf_download(doc, pdf_path, actual_identity, sidecar, title, dataset_id)
        doc.http_status = 200 if sidecar["restored_from"] == NEW_ADDRESS else None
        session.flush()
    elif archive_hit:
        # A retained file supplies bytes for this existing registration.
        # Only the normal acquisition branch can stamp publisher bookkeeping.
        artifact = (doc.meta or {}).get(ARTIFACT_KEY)
        # A failed request for an address that no longer exists says nothing
        # about the file. It marked reviewed volumes FAILED, and from then on
        # their own verified bytes were refused, so no later run could recover.
        recovering = doc.status == DocumentStatus.FAILED and _reviewed_file(url, actual_identity)
        if (
            (doc.status != DocumentStatus.AVAILABLE and not recovering)
            or doc.md5 != actual_identity["md5"]
            or sidecar.get("sha256") != actual_identity["sha256"]
            or not doc.file_path
            or Path(doc.file_path).resolve() != pdf_path.resolve()
            or (artifact is not None and (
                not artifact_matches_document(artifact, doc)
                or any(artifact[key] != value for key, value in actual_identity.items())
            ))
        ):
            raise ValueError("County archive differs from the existing source binding")
        if recovering:
            meta = dict(doc.meta or {})
            meta["recovered_from_failed_fetch"] = {
                "at": datetime.now(timezone.utc).isoformat(), "sha256": actual_identity["sha256"],
                "copy": sidecar["restored_from"], "fetch_error": meta.pop("fetch_error", None),
            }
            doc.meta = meta
            doc.status = DocumentStatus.AVAILABLE
            session.flush()
    else:
        _record_pdf_download(doc, pdf_path, actual_identity, sidecar, title, dataset_id)
        session.flush()
    if acquisition_context is not None and dataset_id in ('oag_national_audits', 'oag_county_audits'):
        from .domains.audits.acquisition import (
            KEY, PUBLISHER_ADDRESS_RETIRED, AuditOriginUnavailable, ensure_audit_origin,
        )
        retired = is_retired_address(url)
        checked_copy = archive_hit and _reviewed_file(url, actual_identity)
        try:
            if checked_copy and (doc.http_status != 200 or doc.content_type != "application/pdf"
                                 or ARTIFACT_KEY not in (doc.meta or {})):
                # No earlier answer from the publisher to replay, or the last one
                # was the failure above. A record that DISAGREES was refused there.
                raise AuditOriginUnavailable(PUBLISHER_ADDRESS_RETIRED)
            origin = ensure_audit_origin(session, acquisition_context, doc.id, client, settings,
                max_seconds=transfer_allowance - (time.monotonic() - transfer_started),
                address_retired=retired)
        except (AuditOriginUnavailable, OSError, ValueError) as exc:
            reason = exc.reason if isinstance(exc, AuditOriginUnavailable) else 'origin_unconfirmed'
            origin = dict(version=1, state='held', reason=reason, source_document_id=doc.id,
                ingestion_id=acquisition_context.job_id, origin_extraction_id=None,
                retained_bytes=None, origin_qualified=False, native_publication_authority=False)
            if checked_copy and reason == PUBLISHER_ADDRESS_RETIRED:
                origin['checked_copy'] = True
        doc.meta = {**doc.meta, KEY: origin}
        session.flush()
    elif dataset_id in ('oag_national_audits', 'oag_county_audits') or 'audit_acquisition_origin_v1' in doc.meta:
        # Layer 2 alone grants no job-bound authority, even for unchanged bytes.
        doc.meta = {**doc.meta, 'audit_acquisition_origin_v1': dict(version=1, state='held',
            reason='context_unavailable', source_document_id=doc.id, ingestion_id=None,
            origin_extraction_id=None, retained_bytes=None, origin_qualified=False,
            native_publication_authority=False)}
        session.flush()
    logger.info(
        "%s document %s (%d bytes, md5 %s) -> %s",
        "Read retained county" if archive_hit else "Fetched",
        doc.id,
        pdf_path.stat().st_size,
        actual_identity["md5"],
        pdf_path,
    )
    return doc


def _record_pdf_download(doc, pdf_path, actual_identity, sidecar, title, dataset_id):
    new_md5 = actual_identity["md5"]
    now = datetime.now(timezone.utc)
    # A cache hit skips the network, so "verified now" would overstate.
    # The sidecar records when the bytes actually came off the wire; use
    # that as the verification instant.
    verified_at = now
    identity_verified_at = None
    try:
        created = float(sidecar.get("created_at", now.timestamp()))
        verified_at = datetime.fromtimestamp(created, tz=timezone.utc)
        # The timestamp is download context only when the sidecar names these
        # exact bytes. A cache filename or unchecked digest is not identity.
        if (sidecar.get("sha256") == actual_identity["sha256"]
                and type(sidecar.get("created_at")) in (int, float)
                and 0 < created <= now.timestamp()):
            identity_verified_at = verified_at.isoformat()
    except Exception:  # sidecar missing/corrupt: fall back to now
        pass

    if doc.md5 and doc.md5 != new_md5:
        meta = dict(doc.meta or {})
        meta["previous_md5"] = doc.md5
        meta["md5_changed_at"] = now.isoformat()
        doc.meta = meta
        logger.warning(
            "Document %s was RE-ISSUED by the publisher (md5 %s -> %s). "
            "Figures derived from the old bytes are unverified until "
            "re-extracted.",
            doc.id,
            doc.md5,
            new_md5,
        )

    # The fetcher owns document metadata: a row whose title no longer
    # matches what the URL actually serves (doc 2392 was filed as "County
    # Audit Findings" while holding the national report) is corrected
    # here, with the old title preserved in metadata.
    if title and doc.title != title:
        meta = dict(doc.meta or {})
        meta.setdefault("previous_titles", []).append(doc.title)
        doc.meta = meta
        doc.title = title

    meta = dict(doc.meta or {})
    artifact = {
        "schema_version": 1, **actual_identity,
        "source_document_id": doc.id, "source_url": doc.url,
        "report_title": doc.title, "publisher": doc.publisher,
        "validation": "pdf_magic_and_final_eof",
        "verification_time": identity_verified_at,
        "verification_time_reason": None if identity_verified_at else "download_time_not_available",
    }
    previous = meta.get(ARTIFACT_KEY)
    # Revalidating the same bytes must not invalidate individual bindings
    # merely because a later download has another acquisition timestamp.
    identity_fields = set(artifact) - {"verification_time", "verification_time_reason"}
    if valid_artifact(previous) and all(previous[k] == artifact[k] for k in identity_fields):
        artifact = previous
    if isinstance(previous, dict) and previous != artifact:
        history = list(meta.get("previous_pdf_artifacts_v1") or [])
        if previous not in history:
            history.append(previous)
        meta["previous_pdf_artifacts_v1"] = history
    meta[ARTIFACT_KEY] = artifact
    doc.meta = meta
    doc.md5 = new_md5
    doc.file_path = str(pdf_path)
    doc.content_type = mimetypes.guess_type(doc.url)[0] or "application/pdf"
    doc.http_status = 200  # get_or_download_pdf validated a 200 PDF body
    doc.fetch_date = doc.fetch_date or now
    doc.last_verified_at = verified_at
    doc.last_seen_at = now
    doc.status = DocumentStatus.AVAILABLE
    if dataset_id:
        meta = dict(doc.meta or {})
        meta["dataset_id"] = dataset_id
        doc.meta = meta


__all__ = ["fetch_document"]
