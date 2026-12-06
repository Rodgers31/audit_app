"""Safe operational projections; stored runner diagnostics stay private."""
from datetime import datetime, timezone

from fastapi import HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
import logging
import re
from sqlalchemy import case, func

from models import IngestionJob

PRIVATE_HEADERS = {"Cache-Control": "private, no-store", "Vary": "Authorization"}
DIAGNOSTIC_NOTICE = "Diagnostic withheld; inspect the dedicated runner logs."
DISPATCH_REASON = "Manual execution is unavailable: no dedicated worker dispatch is connected. No job was accepted."
DISPATCH_ERROR = {"code": "manual_dispatch_unavailable", "message": DISPATCH_REASON}
logger = logging.getLogger(__name__)


class OperationsRoute(APIRoute):
    """Keep dependency, validation and storage failures private and non-cacheable."""
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def private_handler(request):
            try:
                response = await handler(request)
            except RequestValidationError:
                response = JSONResponse(status_code=422, content={"detail": "Invalid operations parameters"})
            except HTTPException as exc:
                detail = exc.detail
                if exc.status_code == 401:
                    detail = "Authentication required"
                elif exc.status_code == 403:
                    detail = "Admin access required"
                elif exc.status_code >= 500 and detail != DISPATCH_ERROR:
                    detail = "Operations data unavailable"
                response = JSONResponse(status_code=exc.status_code, content={"detail": detail}, headers=exc.headers)
            except Exception:
                logger.warning("admin_operations_request_unavailable")
                response = JSONResponse(status_code=503, content={"detail": "Operations data unavailable"})
            response.headers.update(PRIVATE_HEADERS)
            return response

        return private_handler


def bounded_integer(value, minimum, maximum):
    """Route callables must not bypass SQL limits by skipping FastAPI validation."""
    if type(value) is not int or not minimum <= value <= maximum:
        raise HTTPException(status_code=422, detail="Invalid operations parameters", headers=PRIVATE_HEADERS)


def bounded_domain(value):
    if value is not None and (not isinstance(value, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", value)):
        raise HTTPException(status_code=422, detail="Invalid operations parameters", headers=PRIVATE_HEADERS)


def error_count_expression(db):
    """Count diagnostics in SQL without transferring their bodies."""
    if db.get_bind().dialect.name == "postgresql":
        kind = func.jsonb_typeof(IngestionJob.errors)
        length = func.jsonb_array_length(IngestionJob.errors)
    else:
        kind = func.json_type(IngestionJob.errors)
        length = func.json_array_length(IngestionJob.errors)
    return case(
        (kind == "array", length),
        (IngestionJob.errors.is_(None), 0),
        (kind == "null", 0),
        else_=1,
    ).label("error_count")


def safe_job_metadata(raw):
    """Only public operational flags, never arbitrary strings or nested payloads."""
    if not isinstance(raw, dict):
        return {}
    result = {}
    mode = raw.get("source_mode")
    if isinstance(mode, str) and mode in {"live", "fixture", "unknown", "unavailable", "stale", "refused"}:
        result["source_mode"] = mode
    for key in ("manual_trigger", "dropped_by_global_budget", "dry_run"):
        if type(raw.get(key)) is bool:
            result[key] = raw[key]
    since = raw.get("since")
    if isinstance(since, str) and len(since) <= 40:
        try:
            result["since"] = datetime.fromisoformat(since).isoformat()
        except ValueError:
            pass
    for key in ('post_commit_generation', 'post_commit_report_generation'):
        if key in raw:
            from services.generation_outcome import safe_generation_outcome
            result[key] = safe_generation_outcome(raw[key])
    if 'receipt_retention' in raw:
        from services.receipt_retention import safe_retention_summary
        retention = safe_retention_summary(raw['receipt_retention'])
        # Validate detailed internal telemetry, then preserve the existing
        # six-field public contract consumed by the admin retention parser.
        result['receipt_retention'] = {key: value for key, value in retention.items()
                                       if key != 'diagnostics'}
    return result


def job_timestamp(value):
    """Operations storage uses UTC-naive timestamps; never infer browser time.

    Preserve unknown values. Already-aware values retain their instant and are
    normalized to UTC. This is a read-boundary contract, not a history rewrite.
    """
    if value is None:
        return None
    if not isinstance(value, datetime):
        raise ValueError('Invalid stored job timestamp')
    if value.utcoffset() is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _knbs_check(job, raw, started, finished):
    if job.domain != "opendata" or not isinstance(raw, dict) or started is None or finished is None:
        return None
    terminal = job.status.value
    failure = terminal == "failed"
    receipt = raw.get("release_discovery_failure" if failure else "release_discovery")
    version = "knbs-discovery-failure-v1" if failure else "knbs-discovery-v1"
    if (not isinstance(receipt, dict) or receipt.get("version") != version
            or receipt.get("public_qualification") != "not_granted"):
        return None
    source_status = receipt.get("status")
    checked_at = receipt.get("checked_at")
    checked = None
    if failure and source_status == "not_checked":
        if "checked_at" not in receipt or checked_at is not None:
            return None
    else:
        if not isinstance(checked_at, str) or len(checked_at) > 40:
            return None
        try:
            checked = datetime.fromisoformat(checked_at)
            if checked.utcoffset() is None or not started <= checked <= finished:
                return None
        except ValueError:
            return None

    extraction_status = raw.get("extraction_status")
    reason = None
    if failure and source_status in ("not_checked", "check_failed", "ingestion_failed"):
        status = "failed" if source_status == "check_failed" else source_status
    elif terminal == "completed_with_errors" and source_status == "quarantined_review_candidate":
        status = "quarantined"
        original_reason = receipt.get("reason")
        if original_reason == "edition_revised_bytes_require_distinct_source_url":
            reason = "same_url_changed_bytes"
        elif original_reason == "unreviewed_edition_or_url_or_content_identity":
            reason = "unreviewed_identity"
        elif original_reason == "edition_workbook_url_period_drift":
            reason = "workbook_period"
        else:
            reason = "unsupported_contract"
    elif terminal == "completed" and source_status in ("pinned_contract_eligible", "compatible_contract_eligible"):
        scope = "pinned" if source_status == "pinned_contract_eligible" else "compatible"
        if job.dry_run and extraction_status == f"{scope}_preview":
            status = "preview"
        elif not job.dry_run and extraction_status in (f"accepted_{scope}_extraction", f"accepted_{scope}_replay"):
            status = "accepted"
        else:
            return None
    else:
        return None

    last_accepted = None
    edition = receipt.get("last_recorded_edition")
    if isinstance(edition, dict) and edition.get("evidence") == "recorded_source_extraction_only_not_fresh_verification":
        report_url = edition.get("report_url")
        extraction_id = edition.get("extraction_id")
        digest = edition.get("artifact_sha256")
        report = (re.fullmatch(r"https://www\.knbs\.or\.ke/reports/(20(?:2[6-9]|[3-9][0-9]))-economic-survey/", report_url)
                  if isinstance(report_url, str) else None)
        if (report and type(extraction_id) is int and 0 < extraction_id <= 2147483647
                and isinstance(digest, str) and re.fullmatch(r"[a-f0-9]{64}", digest)):
            last_accepted = {"report_year": int(report[1]), "extraction_id": extraction_id}
    if status == "accepted" and last_accepted is None:
        return None
    return {"status": status, "checked_at": checked.astimezone(timezone.utc).isoformat() if checked is not None else None,
            "last_accepted": last_accepted, "review_reason": reason}


def job_projection(job, *, error_count, metadata=None):
    started = job_timestamp(job.started_at)
    finished = job_timestamp(job.finished_at)
    created = job_timestamp(job.created_at)
    duration = None
    if job.status.value != "pending" and finished and started:
        elapsed = (finished - started).total_seconds()
        duration = elapsed if elapsed >= 0 else None
    safe_metadata = safe_job_metadata(metadata)
    knbs_check = _knbs_check(job, metadata, started, finished)
    if knbs_check is not None:
        safe_metadata["knbs_check"] = knbs_check
    return dict(
        id=job.id, domain=job.domain, status=job.status.value, dry_run=job.dry_run,
        started_at=started, finished_at=finished, duration_seconds=duration,
        items_processed=job.items_processed, items_created=job.items_created,
        items_updated=job.items_updated, created_at=created,
        errors=[DIAGNOSTIC_NOTICE] if error_count else [], error_count=error_count,
        metadata=safe_metadata, diagnostics_redacted=True,
    )
