"""Admit one complete, source-bound CBK domestic register to native writes."""

from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
import re
from types import SimpleNamespace
from urllib.parse import urlsplit

from models import Country, Entity, EntityType, Extraction, Loan, SourceDocument
from services.figure_qualification import ObservationIdentity, evaluate_qualification
from services.response_receipts import receipt_is_sealed
from sqlalchemy import select

from ...pdf_evidence import PdfCellEvidence
from .cbk_bulletin import _COLUMN_MAPPINGS, _TABLE_TITLE_ANCHOR

_PUBLISHER = "Central Bank of Kenya"
_PARSER = "cbk-debt-bulletin-v1"
_COLUMNS = {lender: (column, category) for column, lender, category in _COLUMN_MAPPINGS}
_MANIFEST_FIELDS = ("identity", "locator", "raw_value", "raw_unit", "transformation")


class DomesticAdmissionError(ValueError):
    """The live register must not replace accepted data on this run."""


@dataclass(frozen=True)
class DomesticObservation:
    period: date
    digest: str
    amount: Decimal


def _official_pdf(url):
    parsed = urlsplit(url) if isinstance(url, str) else None
    return bool(parsed and parsed.scheme == "https" and not parsed.query and not parsed.fragment
                and parsed.netloc.lower() in ("centralbank.go.ke", "www.centralbank.go.ke")
                and re.fullmatch(r"/(?:uploads/statistical_bulletin|wp-content/uploads/documents)/[^/]+\.pdf",
                                 parsed.path, re.IGNORECASE))


def _period(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}", value):
        raise DomesticAdmissionError("CBK domestic bulletin measurement month is missing")
    try:
        return date.fromisoformat(value + "-01")
    except ValueError as exc:
        raise DomesticAdmissionError("CBK domestic bulletin measurement month is invalid") from exc


def _identity(lender, period, entity_id=None):
    return ObservationIdentity(measure="outstanding", entity_id=entity_id, geography="KEN",
        period=period, unit="KES", basis="actual",
        dimensions={"lender": lender, "debt_category": _COLUMNS[lender][1]})


def _qualify_incoming(record):
    evidence = record.source_evidence
    if (record.publisher != _PUBLISHER or not _official_pdf(record.source_url)
            or record.debt_category != _COLUMNS[record.lender][1] or record.currency != "KES"
            or record.entity_name != "National Government" or record.entity_type != "national"
            or not isinstance(evidence, list) or len(evidence) != 1 or not isinstance(evidence[0], PdfCellEvidence)):
        raise DomesticAdmissionError("CBK domestic instrument requires a qualified bulletin observation")
    period = _period(record.measurement_period)
    item = evidence[0]
    receipt = item.get("_response_receipt")
    if (not receipt_is_sealed(receipt) or receipt.get("parser_version") != _PARSER
            or receipt.get("status") != 200 or receipt.get("request", {}).get("method") != "GET"
            or receipt.get("request_url") != record.source_url.replace(" ", "%20")
            or not _official_pdf(receipt.get("response_url"))
            or receipt.get("byte_check", {}).get("status") != "matched"
            or receipt["byte_check"].get("sha256") != receipt.get("digest")):
        raise DomesticAdmissionError("CBK domestic bulletin acquisition is unqualified")
    try:
        acquired = datetime.fromisoformat(receipt["acquired_at"])
        raw = Decimal(item["raw_value"])
        finite_amount = (raw.is_finite() and raw >= 0 and record.outstanding.is_finite()
                         and raw * 1_000_000 == record.outstanding == record.principal == Decimal(item["value"]))
        identity = _identity(record.lender, record.measurement_period).model_dump()
        locator = item["locator"]
        column, _ = _COLUMNS[record.lender]
        expected_cell = f"{record.measurement_period} / column {column + 1}: {record.lender}"
        manifest = [{k: item[k] for k in _MANIFEST_FIELDS}]
        matching = [row for row in receipt["observations"] if row.get("locator") == locator]
        qualified = (acquired.utcoffset() is not None and period <= acquired.date()
                     and finite_amount and item["identity"] == identity
                     and type(locator.get("page")) is int and locator["page"] > 0
                     and locator.get("table") == _TABLE_TITLE_ANCHOR and locator.get("cell") == expected_cell
                     and item["raw_unit"] == "million_KES" and item["unit"] == "KES"
                     and matching == manifest and item["reconciliation"]["status"] == "matched"
                     and all(item["checks"].get(k) is True for k in ("identity", "value", "transport", "bytes", "locator")))
    except (AttributeError, TypeError, KeyError, ValueError, InvalidOperation):
        qualified = False
    if not qualified:
        raise DomesticAdmissionError("CBK domestic value or locator conflicts with the sealed bulletin")
    return DomesticObservation(period, receipt["digest"], record.outstanding)


def incoming_domestic_batch(records):
    selected = [r for r in records if r.lender in _COLUMNS or (r.debt_category or "").startswith("domestic_")]
    if len(selected) != len(_COLUMNS) or {r.lender for r in selected} != _COLUMNS.keys():
        raise DomesticAdmissionError("CBK domestic bulletin does not cover the complete register")
    batch = {r.lender: _qualify_incoming(r) for r in selected}
    if len({(item.period, item.digest) for item in batch.values()}) != 1 or len({r.source_url for r in selected}) != 1:
        raise DomesticAdmissionError("CBK domestic instruments refer to conflicting bulletin vintages")
    return batch


def _observations(rows, *, head_only):
    for row in rows:
        entries = row.provenance if isinstance(row.provenance, list) else []
        for entry in entries[-1:] if head_only else entries:
            if not isinstance(entry, dict) or not isinstance(entry.get("source_evidence"), list):
                continue
            for evidence in entry["source_evidence"]:
                if isinstance(evidence, dict) and isinstance(evidence.get("receipt"), dict):
                    ref = evidence["receipt"]
                    if type(ref.get("extraction_id")) is int:
                        yield row, evidence, ref


def qualified_stored_observations(session, rows, *, head_only=False):
    """Yield verified CBK row associations without combining acquisition history."""
    observations = list(_observations(rows, head_only=head_only))
    ids = {ref["extraction_id"] for _, _, ref in observations}
    if not ids:
        return
    # Admission uses the committed receipt and publisher columns, even when the
    # caller already holds those objects or has pending edits in this session.
    sources = {row.extraction_id: row for row in session.execute(
        select(Extraction.id.label("extraction_id"), Extraction.extracted_json,
               SourceDocument.id, SourceDocument.publisher, SourceDocument.url)
        .join(SourceDocument, Extraction.source_document_id == SourceDocument.id)
        .where(Extraction.id.in_(ids), Extraction.extractor == "pdf-receipt-v1"))}
    for row, evidence, ref in observations:
        if ref["extraction_id"] not in sources:
            continue
        source = sources[ref["extraction_id"]]
        receipt = source.extracted_json.get("response_receipt") if isinstance(source.extracted_json, dict) else None
        if (not isinstance(receipt, dict) or receipt.get("parser_version") != _PARSER or source.publisher != _PUBLISHER
                or ref.get("source_document_id") != source.id or not _official_pdf(source.url)
                or receipt.get("request_url") != source.url.replace(" ", "%20")
                or (head_only and (row.source_document_id != source.id or row.principal != row.outstanding or row.currency != "KES"))):
            continue
        declared = evidence.get("identity")
        try:
            period = _period(declared.get("period") if isinstance(declared, dict) else None)
            value = row.outstanding if head_only else Decimal(evidence["value"])
            identity = _identity(row.lender, period.strftime("%Y-%m"), row.entity_id)
        except (DomesticAdmissionError, InvalidOperation, KeyError, TypeError):
            continue
        # Earlier editions can retain a literal-space catalogue URL. The
        # exact encoded URL was checked against the receipt just above.
        citation = SimpleNamespace(id=source.id, publisher=source.publisher, url=receipt["request_url"])
        if evaluate_qualification(identity, value, source=citation, evidence=evidence, receipt=receipt).status != "verified":
            continue
        yield row, evidence, receipt, DomesticObservation(period, receipt["digest"], value)


def stored_domestic_batch(session, *, head_only=False):
    rows = session.execute(select(Loan.lender, Loan.entity_id, Loan.outstanding, Loan.principal, Loan.currency,
                                  Loan.provenance, Loan.source_document_id)
        .join(Entity, Loan.entity_id == Entity.id).join(Country, Entity.country_id == Country.id)
        .where(Country.iso_code == "KEN", Entity.type == EntityType.NATIONAL,
               Entity.canonical_name == "National Government", Loan.lender.in_(_COLUMNS))).all()
    candidates = {}
    for row, _, _, observation in qualified_stored_observations(session, rows, head_only=head_only):
        period = observation.period
        latest, editions = candidates.get(row.lender, (period, set()))
        if period > latest:
            latest, editions = period, set()
        if period == latest:
            editions.add(observation)
            candidates[row.lender] = (latest, editions)
    if any(len(editions) != 1 for _, editions in candidates.values()):
        raise DomesticAdmissionError("Stored CBK domestic observations conflict for a measurement month")
    return {lender: next(iter(editions)) for lender, (_, editions) in candidates.items()}
