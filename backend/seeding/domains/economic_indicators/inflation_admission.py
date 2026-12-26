"""Bind national monthly inflation writes to their retained publisher cells."""

from calendar import monthrange
from datetime import date, datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
import re
from types import SimpleNamespace

from sqlalchemy import text

from services.figure_qualification import ObservationIdentity, evaluate_qualification
from services.response_receipts import receipt_is_sealed

from ...cbk_inflation_source import CBK_INFLATION_PAGE, INFLATION_TABLE_ID
from ...knbs_monthly_inflation import DATASET, PARSER as MONTHLY_KNBS_PARSER, monthly_locator, official_pdf_url
from ...knbs_november_inflation import (
    KNBS_PUBLISHER, MOM_LOCATOR, MOM_TYPE, NOVEMBER_BYTES, NOVEMBER_SHA256, NOVEMBER_URL,
    PARSER_VERSION as KNBS_PARSER, REFERENCE_MONTH, RELEASE_DATE, YOY_LOCATOR, YOY_TYPE,
)
from .cbk_inflation import CBK_INFLATION_URL, INDICATOR_TYPE, MEASURE, PUBLISHER, SOURCE_LABEL


MONTHLY_RATE_TYPES = frozenset((INDICATOR_TYPE, MOM_TYPE))
_CBK_WIDGET_URL = "https://centralbank.go.ke/wp-admin/admin-ajax.php"
_CBK_PARSERS = frozenset(("cbk-inflation-table-v1", "cbk-inflation-widget-v1"))
_MONTHLY_PARSERS = _CBK_PARSERS | {KNBS_PARSER, MONTHLY_KNBS_PARSER}
_KNBS_CELLS = {YOY_TYPE: (YOY_LOCATOR, MEASURE), MOM_TYPE: (MOM_LOCATOR, "one-month CPI inflation")}
_MONTHLY_SOURCE_URLS = (CBK_INFLATION_URL, CBK_INFLATION_PAGE, NOVEMBER_URL)


class MonthlyRateRefused(ValueError):
    """A monthly inflation candidate lacked evidence or conflicted with storage."""


def lock_monthly_rates(session):
    """Serialize national writes, whose nullable entity ID allows duplicate SQL keys."""
    if session.get_bind().dialect.name != "postgresql":
        return
    if session.connection().get_isolation_level() != "READ COMMITTED":
        raise MonthlyRateRefused("monthly publication requires PostgreSQL READ COMMITTED")
    session.execute(text("SELECT pg_advisory_xact_lock(1229, 1)"))


def _method_and_url_match(receipt, method, url, media_type):
    return (
        receipt.get("request") == {"method": method, "url": url}
        and receipt.get("request_url") == receipt.get("response_url") == url
        and receipt.get("status") == 200
        and str(receipt.get("content_type") or "").partition(";")[0].strip().lower() == media_type
    )


def _cbk_rate_cell(record, receipt, locator, reference):
    if (record.indicator_type != INDICATOR_TYPE or record.metadata.get("publisher") != PUBLISHER
            or record.metadata.get("measure") != MEASURE or record.metadata.get("source_label") != SOURCE_LABEL
            or receipt.get("source_kind") != "web" or locator.get("date") != reference
            or locator.get("column") != "12-month inflation" or locator.get("edition") != receipt.get("digest")):
        return False
    row, cell = locator.get("row"), locator.get("cell")
    if type(row) is not int or row < 0 or type(cell) is not int or cell < 0:
        return False
    if receipt["parser_version"] == "cbk-inflation-widget-v1":
        return (record.source_url == CBK_INFLATION_PAGE and cell == 3
                and locator.get("table") == f"CBK statistics table {INFLATION_TABLE_ID}"
                and locator.get("json_pointer") == f"/data/{row}/3"
                and _method_and_url_match(receipt, "POST", _CBK_WIDGET_URL, "application/json"))
    return (record.source_url == CBK_INFLATION_URL
            and re.fullmatch(r"table\[[0-9]+\]", str(locator.get("table", ""))) is not None
            and _method_and_url_match(receipt, "GET", CBK_INFLATION_URL, "text/html"))


def _knbs_rate_cell(record, receipt, locator, reference):
    return (
        _KNBS_CELLS.get(record.indicator_type) == (locator, record.metadata.get("measure"))
        and record.metadata.get("publisher") == KNBS_PUBLISHER
        and record.metadata.get("source_label") == KNBS_PUBLISHER
        and record.metadata.get("frequency") == "monthly" and record.metadata.get("observation_basis") == "actual"
        and reference == REFERENCE_MONTH and record.metadata.get("release_date") == RELEASE_DATE
        and record.source_url == NOVEMBER_URL and receipt.get("parser_version") == KNBS_PARSER
        and receipt.get("source_kind") == "pdf" and receipt.get("digest") == NOVEMBER_SHA256
        and receipt.get("byte_size") == NOVEMBER_BYTES
        and _method_and_url_match(receipt, "GET", NOVEMBER_URL, "application/pdf")
    )


def monthly_rate_candidate(record):
    """Return the verified identity and canonical UTC-naive timestamp before any DML."""
    period_end = record.indicator_date
    if period_end.tzinfo is not None:
        period_end = period_end.astimezone(timezone.utc).replace(tzinfo=None)
    reference = period_end.strftime("%Y-%m")
    month_end = datetime(period_end.year, period_end.month, monthrange(period_end.year, period_end.month)[1])
    if (record.entity_slug or record.entity_name or record.unit != "percent" or period_end != month_end
            or record.metadata.get("reference_month") != reference
            or record.metadata.get("frequency", "monthly") != "monthly"
            or record.metadata.get("observation_basis", "actual") != "actual"):
        raise MonthlyRateRefused("expected a national, actual monthly rate on its UTC month-end")

    evidence = record.metadata.get("source_evidence")
    if not isinstance(evidence, list) or len(evidence) != 1 or not isinstance(evidence[0], dict):
        raise MonthlyRateRefused("one publisher cell is required")
    cell = evidence[0]
    receipt = cell.get("_response_receipt")
    locator, ref = cell.get("locator"), cell.get("receipt")
    if (not receipt_is_sealed(receipt) or not isinstance(locator, dict) or not isinstance(ref, dict)
            or ref.get("digest") != receipt.get("digest") or ref.get("extraction_id") is not None
            or ref.get("source_document_id") is not None or receipt.get("storage_key") != receipt.get("digest")):
        raise MonthlyRateRefused("sealed retained acquisition and matching cell digest are required")

    parser_version = receipt.get("parser_version")
    if isinstance(parser_version, str) and parser_version in _CBK_PARSERS:
        permitted = _cbk_rate_cell(record, receipt, locator, reference)
    else:
        permitted = _knbs_rate_cell(record, receipt, locator, reference)
    if not permitted:
        raise MonthlyRateRefused("publisher, source edition or observation locator does not match")

    identity = ObservationIdentity(measure=record.indicator_type, geography="KEN", period=reference,
                                   unit="percent", basis="actual")
    # Evaluate the candidate's exact parser cell before opening an Extraction.
    # The provisional ID exists only in this in-memory proof and is never saved.
    proof = evaluate_qualification(identity, record.value,
        source=SimpleNamespace(url=record.source_url, publisher=record.metadata["publisher"]),
        evidence={**cell, "receipt": {**ref, "extraction_id": 0}}, receipt=receipt)
    if proof.status != "verified":
        raise MonthlyRateRefused(f"publisher cell failed qualification ({proof.reason})")
    return identity, period_end


def monthly_evidence_on_wrong_series(record):
    """Keep monthly rate cells out of the annual WDI rate and index paths."""
    if record.metadata.get("knbs_monthly_edition") == DATASET:
        return True
    if (record.source_url in _MONTHLY_SOURCE_URLS
            or (record.indicator_type == "inflation_rate" and record.metadata.get("frequency") == "monthly")):
        return True
    evidence = record.metadata.get("source_evidence")
    if not isinstance(evidence, list):
        return False
    for cell in evidence:
        if not isinstance(cell, dict):
            continue
        identity, receipt = cell.get("identity"), cell.get("_response_receipt")
        measure = identity.get("measure") if isinstance(identity, dict) else None
        parser_version = receipt.get("parser_version") if isinstance(receipt, dict) else None
        if isinstance(measure, str) and measure in MONTHLY_RATE_TYPES:
            return True
        if isinstance(parser_version, str) and parser_version in _MONTHLY_PARSERS:
            return True
    return False


def _verified_knbs_monthly_rate(proof, identity):
    if (
        identity.measure != YOY_TYPE or proof.get("status") != "verified"
        or proof.get("source_kind") != "pdf" or proof.get("publisher") != KNBS_PUBLISHER
        or proof.get("identity") != identity.model_dump(mode="json")
    ):
        return False
    if proof.get("source_url") == NOVEMBER_URL:
        return proof.get("digest") == NOVEMBER_SHA256 and proof.get("locator") == YOY_LOCATOR
    try:
        month = date.fromisoformat(f"{identity.period}-01")
    except ValueError:
        return False
    following = date(month.year + (month.month == 12), month.month % 12 + 1, 1)
    return (
        identity.period > REFERENCE_MONTH
        and official_pdf_url(proof.get("source_url"), month, following)
        and re.fullmatch(r"[0-9a-f]{64}", proof.get("digest") or "") is not None
        and proof.get("locator") == monthly_locator(YOY_TYPE, month)
    )


def cbk_matches_knbs_precision(cbk_value, knbs_value):
    return cbk_value.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP) == knbs_value


def cbk_repeats_reviewed_knbs_rate(record, prior_value, proof, identity):
    """A proven KNBS report states one decimal while the CBK table states two."""
    return (
        record.metadata.get("publisher") == PUBLISHER
        and _verified_knbs_monthly_rate(proof, identity)
        and cbk_matches_knbs_precision(record.value, prior_value)
    )


def accepted_monthly_authority(proof, identity):
    """Recognize comparable existing observations from the enrolled issuers."""
    if proof.get("identity") != identity.model_dump(mode="json"):
        return False
    if (proof.get("publisher") == KNBS_PUBLISHER and proof.get("source_url") == NOVEMBER_URL
            and proof.get("digest") == NOVEMBER_SHA256):
        return True
    if _verified_knbs_monthly_rate(proof, identity):
        return True
    return (identity.measure == INDICATOR_TYPE and proof.get("publisher") == PUBLISHER
            and proof.get("source_url") in (CBK_INFLATION_URL, CBK_INFLATION_PAGE))
