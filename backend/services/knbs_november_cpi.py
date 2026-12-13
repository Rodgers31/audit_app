"""Readback for the exact November 2026 KNBS CPI edition."""

from datetime import datetime
from decimal import Decimal

from seeding.knbs_november_inflation import (
    INDEX_BASE_PERIOD, INDEX_LOCATOR, INDEX_TYPE, INDEX_UNIT, MOM_LOCATOR, MOM_TYPE,
    NOVEMBER_BYTES, NOVEMBER_SHA256, NOVEMBER_URL, OBSERVATION_DATE, PARSER_VERSION, REFERENCE_MONTH,
    RELEASE_DATE, YOY_LOCATOR, YOY_TYPE,
)
from services.figure_qualification import ObservationIdentity, evaluate_qualification


NOVEMBER_DAY = datetime.fromisoformat(OBSERVATION_DATE)
NOVEMBER_MD5 = "266b30c1263a4bc44d84608736209ee4"
NOVEMBER_VALUES = {YOY_TYPE: Decimal("7.6"), MOM_TYPE: Decimal("0.4"), INDEX_TYPE: Decimal("158.30")}
NOVEMBER_LOCATORS = {YOY_TYPE: YOY_LOCATOR, MOM_TYPE: MOM_LOCATOR, INDEX_TYPE: INDEX_LOCATOR}


def november_receipt_matches(receipt):
    if not isinstance(receipt, dict):
        return False
    request = receipt.get("request")
    return (
        isinstance(request, dict) and request.get("method") == "GET"
        and receipt.get("request_url") == receipt.get("response_url") == NOVEMBER_URL
        and receipt.get("digest") == receipt.get("storage_key") == NOVEMBER_SHA256
        and receipt.get("byte_size") == NOVEMBER_BYTES and receipt.get("status") == 200
        and receipt.get("source_kind") == "pdf" and receipt.get("parser_version") == PARSER_VERSION
        and str(receipt.get("content_type", "")).split(";", 1)[0].strip().lower() == "application/pdf"
    )


def november_point_matches(kind, value, source, evidence, receipt):
    """Bind the stored value to the reviewed physical cell and sealed manifest."""
    if (value != NOVEMBER_VALUES.get(kind) or not isinstance(evidence, dict)
            or evidence.get("locator") != NOVEMBER_LOCATORS.get(kind)
            or not november_receipt_matches(receipt)):
        return False
    is_index = kind == INDEX_TYPE
    identity = ObservationIdentity(
        measure=kind, geography="KEN", period=REFERENCE_MONTH, basis="actual",
        unit=INDEX_UNIT if is_index else "percent",
        dimensions={"base_period": INDEX_BASE_PERIOD} if is_index else {},
    )
    return evaluate_qualification(identity, value, source=source, evidence=evidence,
                                  receipt=receipt).status == "verified"


def november_cpi_publication_failure(row, source, extraction, value):
    if (row.indicator_date != NOVEMBER_DAY or row.meta.get("release_date") != RELEASE_DATE
            or row.source_hash != NOVEMBER_SHA256 or source.md5 != NOVEMBER_MD5
            or source.meta.get("release_date") != RELEASE_DATE):
        return "CPI November edition conflict"
    if (extraction is None or extraction.source_document_id != source.id
            or extraction.extractor != "pdf-receipt-v1" or extraction.page_number != INDEX_LOCATOR["page"]
            or row.source_page != INDEX_LOCATOR["page"] or row.page_ref != f"p.{INDEX_LOCATOR['page']} / Figure 1"
            or not isinstance(extraction.extracted_json, dict)):
        return "CPI missing matching figure/extraction"
    evidence = row.meta.get("source_evidence")
    if not isinstance(evidence, list) or len(evidence) != 1 or not isinstance(evidence[0], dict):
        return "CPI missing reviewed figure evidence"
    ref = evidence[0].get("receipt")
    if (not isinstance(ref, dict) or ref.get("extraction_id") != extraction.id
            or not november_point_matches(INDEX_TYPE, value, source, evidence[0],
                                          extraction.extracted_json.get("response_receipt"))):
        return "CPI November observation conflict"
    return None
