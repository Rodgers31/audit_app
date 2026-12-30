"""Reviewed Nandi County Treasury evidence for an explicit historical date."""

from datetime import date, datetime
from hashlib import sha256
import json

from models import Country, DocumentStatus, DocumentType, Extraction, SourceDocument
from services.county_identity import official_county_code, resolve_official_county_entity

COUNTY_CODE = "029"
AS_OF = date(2025, 12, 31)
FISCAL_YEAR = "FY2025/26"
PUBLISHER = "Nandi County Treasury"
TITLE = "Quarter Two Nandi County Budget Implementation Review Report, FY 2025/26"
URL = "https://nandi.go.ke/wp-content/uploads/Q2%20COUNTY%20BUDGET%20IMPLEMENTATION%20REVIEW%20REPORT%20FY%202025-2026.pdf"
SIZE = 600_569
DIGEST = "4a392367aab6fe629fba716c733ac2dde0942efc98d05145c98e6cb1a3d8e3b0"
PAGE = 7
PARSER = "nandi-county-treasury-pending-bills-q2-v1"
EXTRACTOR = "nandi_pending_bills_history_v1"
METADATA = {"dataset": PARSER, "county_code": COUNTY_CODE, "as_at": AS_OF.isoformat(), "sha256": DIGEST}
MANIFEST_SHA256 = "cd5b2f6f53d3910e59394dcaaa0c42d291864efea4df544c165059c8e30bcec1"


class NandiHistoryRefused(ValueError):
    """Evidence cannot establish the reviewed Nandi historical stock."""


def exact_acquisition(receipt):
    if not isinstance(receipt, dict):
        return False
    request, byte_check = receipt.get("request"), receipt.get("byte_check")
    try:
        acquired = datetime.fromisoformat(receipt["acquired_at"])
    except (KeyError, TypeError, ValueError):
        return False
    content_type = receipt.get("content_type")
    return (
        isinstance(request, dict) and isinstance(byte_check, dict)
        and request.get("method") == "GET" and request.get("url") == URL
        and receipt.get("request_url") == receipt.get("response_url") == URL
        and receipt.get("status") == 200 and receipt.get("source_kind") == "pdf"
        and isinstance(content_type, str) and content_type.split(";")[0].strip().lower() == "application/pdf"
        and receipt.get("byte_size") == SIZE and receipt.get("digest") == DIGEST
        and receipt.get("storage_key") == DIGEST and not receipt.get("failure_reason")
        and byte_check.get("status") == "matched" and byte_check.get("sha256") == DIGEST
        and acquired.tzinfo is not None and acquired.date() > AS_OF
    )


def read_receipt(receipt):
    if not exact_acquisition(receipt) or receipt.get("parser_version") != PARSER:
        return None
    rows = receipt.get("observations")
    if not isinstance(rows, list) or len(rows) != 1 or not isinstance(rows[0], dict):
        return None
    try:
        canonical = json.dumps(rows, sort_keys=True, separators=(",", ":"), allow_nan=False)
    except (TypeError, ValueError, OverflowError):
        return None
    return rows[0] if sha256(canonical.encode()).hexdigest() == MANIFEST_SHA256 else None


def registered_history(db):
    """Return the one stored observation and its evidence IDs, or refuse ambiguity."""
    matches = (
        db.query(SourceDocument, Extraction, Country.iso_code)
        .join(Country, SourceDocument.country_id == Country.id)
        .outerjoin(Extraction, Extraction.source_document_id == SourceDocument.id)
        .filter(SourceDocument.url == URL)
        .populate_existing().limit(2).all()
    )
    if not matches:
        return None
    if len(matches) != 1:
        raise NandiHistoryRefused("Ambiguous Nandi historical source or extraction")
    document, extraction, country = matches[0]
    if (
        country != "KEN" or document.publisher != PUBLISHER or document.title != TITLE
        or document.doc_type != DocumentType.REPORT or document.status != DocumentStatus.AVAILABLE
        or document.http_status != 200 or document.meta != METADATA
        or extraction is None or extraction.extractor != EXTRACTOR or extraction.page_number != PAGE
        or not isinstance(extraction.extracted_json, dict)
    ):
        raise NandiHistoryRefused("Conflicting Nandi historical source or extraction")
    row = read_receipt(extraction.extracted_json.get("response_receipt"))
    if row is None:
        raise NandiHistoryRefused("Stored Nandi evidence differs from the reviewed source manifest")
    return row, document.id, extraction.id


def county_treasury_observation(db, entity, as_at):
    """Get the separate county self-report only for an exact historical request."""
    if as_at != AS_OF or official_county_code(entity.canonical_name) != COUNTY_CODE:
        return None
    official = resolve_official_county_entity(db, COUNTY_CODE)
    if official is None or official.id != entity.id:
        return None
    try:
        registered = registered_history(db)
    except NandiHistoryRefused:
        return None
    if registered is None:
        return None
    row, document_id, extraction_id = registered
    return {
        **row,
        "source": {
            "publisher": PUBLISHER, "title": TITLE, "url": URL, "page": PAGE,
            "table": "Table 1.2", "sha256": DIGEST, "source_document_id": document_id,
            "extraction_id": extraction_id,
        },
    }
