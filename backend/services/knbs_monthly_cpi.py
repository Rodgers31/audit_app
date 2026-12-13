"""Recognize an independently retained KNBS monthly CPI report and its cells."""

from datetime import date, datetime
from decimal import Decimal
import re

from seeding.knbs_monthly_inflation import (
    DATASET, INDEX_TYPE, KNBS_PUBLISHER, MAX_PDF_BYTES, MEASURES, PARSER, PUBLISHER_TZ,
    canonical_post, monthly_identity, monthly_locator, observation_day, official_pdf_url,
)
from services.figure_qualification import ObservationIdentity, evaluate_qualification


_DIGEST = re.compile(r"[0-9a-f]{64}")
_MD5 = re.compile(r"[0-9a-f]{32}")


def _reference_month(value):
    if not isinstance(value, str) or re.fullmatch(r"[0-9]{4}-[0-9]{2}", value) is None:
        return None
    try:
        return date.fromisoformat(f"{value}-01")
    except ValueError:
        return None


def _release_day(value):
    if not isinstance(value, str) or re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value) is None:
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def _document_date_period(source):
    meta = source.meta
    if not isinstance(meta, dict) or meta.get("dataset") != DATASET:
        return None
    month = _reference_month(meta.get("reference_month"))
    released = _release_day(meta.get("release_date"))
    if (
        month is None or released is None or released < month
        or meta.get("post_url") != canonical_post(month)
        or not official_pdf_url(source.url, month, released)
        or source.publisher != KNBS_PUBLISHER or source.content_type != "application/pdf"
        or source.http_status != 200
        or getattr(source.doc_type, "name", source.doc_type) != "REPORT"
        or getattr(source.status, "name", source.status) != "AVAILABLE"
        or _DIGEST.fullmatch(str(meta.get("sha256", ""))) is None
        or _MD5.fullmatch(str(source.md5)) is None
    ):
        return None
    return month, released


def monthly_receipt_matches(source, receipt):
    period = _document_date_period(source)
    if period is None or not isinstance(receipt, dict):
        return False
    month, released = period
    digest = source.meta["sha256"]
    size, byte_check = receipt.get("byte_size"), receipt.get("byte_check")
    try:
        acquisition = datetime.fromisoformat(receipt["acquired_at"])
        if acquisition.utcoffset() is None or released > acquisition.astimezone(PUBLISHER_TZ).date():
            return False
    except (KeyError, TypeError, ValueError):
        return False
    if (
        receipt.get("parser_version") != PARSER or receipt.get("acquisition_kind") is not None
        or receipt.get("request") != {"method": "GET", "url": source.url}
        or receipt.get("request_url") != source.url or receipt.get("response_url") != source.url
        or receipt.get("source_kind") != "pdf" or receipt.get("status") != 200
        or str(receipt.get("content_type", "")).partition(";")[0].strip().lower() != "application/pdf"
        or receipt.get("digest") != digest or receipt.get("storage_key") != digest
        or type(size) is not int or not 0 < size <= MAX_PDF_BYTES or size != source.meta.get("byte_size")
        or not isinstance(byte_check, dict) or byte_check.get("status") != "matched"
        or byte_check.get("sha256") != digest
    ):
        return False
    cells = receipt.get("observations")
    if not isinstance(cells, list) or len(cells) != len(MEASURES):
        return False
    return all(sum(
        isinstance(cell, dict) and cell.get("identity") == monthly_identity(kind, month)
        and cell.get("locator") == monthly_locator(kind, month) and cell.get("raw_unit") == unit
        for cell in cells
    ) == 1 for kind, (unit, _) in MEASURES.items())


def monthly_point_matches(kind, month, value, source, cell, receipt):
    if kind not in MEASURES or not isinstance(cell, dict) or not monthly_receipt_matches(source, receipt):
        return False
    unit, _ = MEASURES[kind]
    raw = cell.get("raw_value")
    precision = r"[0-9]+\.[0-9]{2}" if kind == INDEX_TYPE else r"-?[0-9]+\.[0-9]"
    if (
        not isinstance(raw, str) or re.fullmatch(precision, raw) is None or Decimal(raw) != value
        or cell.get("locator") != monthly_locator(kind, month) or cell.get("raw_unit") != unit
        or (kind == INDEX_TYPE and value <= 0)
    ):
        return False
    identity = ObservationIdentity.model_validate(monthly_identity(kind, month))
    return evaluate_qualification(identity, value, source=source, evidence=cell, receipt=receipt).status == "verified"


def monthly_publication_failure(row, source, extraction, value):
    period = _document_date_period(source) if source is not None else None
    kind, meta = row.indicator_type, row.meta
    if period is None or kind not in MEASURES or not isinstance(meta, dict):
        return "KNBS monthly CPI missing publisher edition"
    month, released = period
    unit, label = MEASURES[kind]
    locator = monthly_locator(kind, month)
    label_key = "Figure 1" if kind == INDEX_TYPE else "Table 1"
    if (
        row.entity_id is not None or row.publishable is not True or row.quarantine_reason
        or getattr(row.basis, "value", row.basis) not in ("actual", "ACTUAL")
        or row.indicator_date != datetime.combine(observation_day(month), datetime.min.time())
        or row.unit != unit or row.source_hash != source.meta["sha256"]
        or row.source_page != locator["page"] or row.page_ref != f"p.{locator['page']} / {label_key}"
        or meta.get("source_label") != KNBS_PUBLISHER or meta.get("publisher") != KNBS_PUBLISHER
        or meta.get("knbs_monthly_edition") != DATASET or meta.get("measure") != label
        or meta.get("frequency") != "monthly" or meta.get("observation_basis") != "actual"
        or meta.get("reference_month") != f"{month:%Y-%m}" or meta.get("release_date") != released.isoformat()
        or meta.get("base_period") != monthly_identity(kind, month)["dimensions"].get("base_period")
    ):
        return "KNBS monthly CPI period, measure or source binding conflicts"
    if (
        extraction is None or extraction.source_document_id != source.id or extraction.extractor != "pdf-receipt-v1"
        or extraction.page_number != monthly_locator(INDEX_TYPE, month)["page"]
        or not isinstance(extraction.extracted_json, dict)
    ):
        return "KNBS monthly CPI lacks a matching report extraction"
    evidence = meta.get("source_evidence")
    cell = evidence[0] if isinstance(evidence, list) and len(evidence) == 1 else None
    ref = cell.get("receipt") if isinstance(cell, dict) else None
    if (
        not isinstance(ref, dict) or ref.get("extraction_id") != extraction.id or ref.get("source_document_id") != source.id
        or not monthly_point_matches(kind, month, value, source, cell, extraction.extracted_json.get("response_receipt"))
    ):
        return "KNBS monthly CPI retained cell proof conflicts"
    return None
