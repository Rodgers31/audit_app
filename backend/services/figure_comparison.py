"""Independently qualified figure history and like-for-like publisher comparisons."""

from datetime import date
from decimal import Decimal, ROUND_HALF_UP
import re
from types import SimpleNamespace
from typing import Literal
from urllib.parse import quote, urlsplit, urlunsplit

from pydantic import BaseModel, Field
from sqlalchemy import select

from models import DocumentStatus, DocumentType, EntityType, Extraction, Loan, SourceDocument
from .figure_qualification import FigureQualification, evaluate_qualification, explicit_origin, _number

COVERAGE = "kenya_national_domestic_treasury_bonds"
LENDER = "Domestic Treasury Bonds"
CBK_TABLE = "Composition of Government Gross Domestic Debt"
SCALES = {"million_KES": Decimal(1_000_000), "billion_KES": Decimal(1_000_000_000)}

# The catalogue migrated these editions without changing the PDF bytes.
# Retained acquisition URLs remain part of the immutable receipt.
CBK_BOND_EDITIONS = {
    "2025-12": (
        "a056dd65b8f5dca2e5356718a87f5d11b5a5162c89979efdbab412160dc318eb",
        "https://www.centralbank.go.ke/uploads/statistical_bulletin/107371226_Statistical%20Bulletin%20-%20December%202025.pdf",
        "https://centralbank.go.ke/wp-content/uploads/documents/Statistical-Bulletin-December-2025.pdf",
    ),
    "2026-06": (
        "1e813b3a6f0009273a3bd9cf904e2fdf6e91cdd56425d16b2bd0d0cea8c707cd",
        "https://www.centralbank.go.ke/uploads/statistical_bulletin/75890805_Statistical%20Bulletin%20-%20June%202026.pdf",
        "https://centralbank.go.ke/wp-content/uploads/documents/75890805_Statistical-Bulletin-June-2026.pdf",
    ),
}


class PublishedObservation(BaseModel):
    amount_kes: str
    reported_amount: str
    reported_unit: Literal["million_KES", "billion_KES"]
    precision_kes: str
    coverage: Literal["kenya_national_domestic_treasury_bonds"] = COVERAGE
    document: str
    acquired_at: str
    qualification: FigureQualification


class FigureComparison(BaseModel):
    status: Literal["unavailable", "agreement", "difference"] = "unavailable"
    reason: Literal[
        "no_verified_observations", "no_two_verified_same_period_sources",
        "ambiguous_same_period_sources", "values_agree_at_common_precision",
        "values_differ_at_common_precision",
    ] = "no_verified_observations"
    period: str | None = None
    period_basis: Literal["selected_reporting_period", "latest_verified_reporting_period"] | None = None
    observation_indices: list[int] = Field(default_factory=list)
    precision_kes: str | None = None
    difference_kes: str | None = None


class LoanFigureEvidence(BaseModel):
    observations: list[PublishedObservation]
    selected_observation: int | None = None
    selection_reason: Literal[
        "matches_stored_balance_and_document", "no_verified_observation_matches_stored_balance_and_document",
        "multiple_verified_observations_match_stored_balance",
    ]
    comparison: FigureComparison


def _valid_month(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-(?:0[1-9]|1[0-2])", value):
        return False
    try:
        date.fromisoformat(f"{value}-01")
    except ValueError:
        return False
    return True


def _document_url(value):
    """Match exact published editions, including paths stored with literal spaces."""
    if not isinstance(value, str):
        return None
    try:
        url = urlsplit(value)
        if url.scheme != "https" or url.username or url.password or url.port not in (None, 443) or url.fragment:
            return None
        path = quote(url.path, safe="/%")
        return (url.hostname, path, url.query)
    except ValueError:
        return None


def _cbk_public_url(url, period, digest):
    edition = CBK_BOND_EDITIONS.get(period)
    if edition and digest == edition[0] and url in tuple(map(_document_url, edition[1:])):
        return edition[2]
    return None


def _published_precision(document, receipt, evidence, period):
    url = _document_url(document.url)
    if url is None or _document_url(receipt.get("request_url")) != url or _document_url(receipt.get("response_url")) != url:
        return None
    host, path, _ = url
    locator = evidence.get("locator")
    if not isinstance(locator, dict):
        return None
    page = locator.get("page")
    if type(page) is not int or page < 1:
        return None
    # Coverage comes from the checked publisher table and instrument cell.
    # A national total or another type of bond never enters this comparison.
    if (
        host in ("centralbank.go.ke", "www.centralbank.go.ke")
        and document.publisher == "Central Bank of Kenya"
        and ((page == 57 and _cbk_public_url(url, period, receipt.get("digest")))
             or re.fullmatch(r"/uploads/statistical_bulletin/[^/]+\.pdf", path))
        and receipt.get("parser_version") == "cbk-debt-bulletin-v1"
        and locator.get("table") == CBK_TABLE
        and locator.get("cell") == f"{period} / column 2: {LENDER}"
    ):
        unit = "million_KES"
    elif (
        host == "pdmo.treasury.go.ke" and document.publisher == "National Treasury"
        and re.fullmatch(r"/publications/\d+/download", path)
        and receipt.get("parser_version") == "treasury-domestic-debt-bulletin-v1"
        and locator.get("table") == "4. Domestic Debt"
        and locator.get("cell") == f"{period} / Treasury Bonds"
    ):
        unit = "billion_KES"
    else:
        return None
    raw = evidence.get("raw_value")
    if evidence.get("raw_unit") != unit or not isinstance(raw, str) or not re.fullmatch(r"\d{1,16}(?:\.\d{1,9})?", raw):
        return None
    precision = SCALES[unit].scaleb(-len(raw.partition(".")[2]))
    transform = evidence.get("transformation")
    rounding = transform.get("rounding") if isinstance(transform, dict) else None
    if type(rounding) is int and 0 <= rounding <= 9:
        precision = max(precision, Decimal(1).scaleb(-rounding))
    return precision


def verified_treasury_bond_supplement(loan, identity, active, documents, extractions):
    """Identify the reviewed supplemental cell without changing its public history."""
    if loan.lender != LENDER or active is None or not isinstance(loan.provenance, list):
        return None
    from seeding.treasury_bond_receipt import (
        BOND_REGISTER_LOAN_ID, CBK_AMOUNTS, CBK_JUNE_DOCUMENT_ID, LOCATOR, PARSER, PERIOD, SHA256, TITLE,
        TREASURY_AMOUNT_KES, TREASURY_BYTES, TREASURY_PRINTED_BILLIONS, URL, observation_identity,
    )

    if (
        loan.id != BOND_REGISTER_LOAN_ID or active.id != CBK_JUNE_DOCUMENT_ID
        or active.publisher != "Central Bank of Kenya"
        or loan.principal != loan.outstanding or loan.outstanding != Decimal(CBK_AMOUNTS[PERIOD]) * SCALES["million_KES"]
    ):
        return None

    dataset = "treasury-june-2026-bond-stock-comparison"
    marked = [entry for entry in loan.provenance if isinstance(entry, dict) and entry.get("dataset_id") == dataset]
    if len(marked) != 1 or marked[0].get("measurement_period") != PERIOD:
        return None
    items = marked[0].get("source_evidence")
    if not isinstance(items, list) or len(items) != 1 or not isinstance(items[0], dict):
        return None
    [evidence] = items
    ref = evidence.get("receipt")
    expected = identity.model_copy(update={"period": PERIOD})
    if (
        expected.model_dump() != observation_identity(loan.entity_id)
        or evidence.get("locator") != LOCATOR or not isinstance(ref, dict)
        or evidence.get("raw_value") != TREASURY_PRINTED_BILLIONS or _number(evidence.get("value")) != TREASURY_AMOUNT_KES
        or ref.get("digest") != SHA256 or type(ref.get("source_document_id")) is not int
        or type(ref.get("extraction_id")) is not int
    ):
        return None
    document = documents.get(ref["source_document_id"])
    extraction = extractions.get(ref["extraction_id"])
    if (
        document is None or document.id == active.id or document.country_id != active.country_id
        or document.publisher != "National Treasury" or document.url != URL or document.title != TITLE
        or document.doc_type != DocumentType.REPORT or document.status != DocumentStatus.AVAILABLE
        or document.http_status != 200
        or document.meta != {"dataset": dataset, "sha256": SHA256}
        or extraction is None or extraction.source_document_id != document.id
        or extraction.extractor != "pdf-receipt-v1" or extraction.page_number != LOCATOR["page"]
        or not isinstance(extraction.extracted_json, dict)
    ):
        return None
    receipt = extraction.extracted_json.get("response_receipt")
    if (
        not isinstance(receipt, dict) or receipt.get("digest") != SHA256
        or receipt.get("status") != 200 or receipt.get("parser_version") != PARSER
        or receipt.get("byte_size") != TREASURY_BYTES or receipt.get("storage_key") != SHA256
        or receipt.get("request") != {"method": "GET", "url": URL}
        or _published_precision(document, receipt, evidence, PERIOD) is None
    ):
        return None
    proof = evaluate_qualification(expected, evidence.get("value"), source=document, evidence=evidence, receipt=receipt)
    return evidence if proof.status == "verified" and proof.source_kind == "pdf" else None


def _loan_observations(db, loan, identity):
    entries = loan.provenance if isinstance(loan.provenance, list) else [loan.provenance]
    candidates = []
    for entry in entries:
        if not isinstance(entry, dict) or not _valid_month(entry.get("measurement_period")):
            continue
        period = entry["measurement_period"]
        items = entry.get("source_evidence")
        if not isinstance(items, list):
            continue
        for evidence in items:
            if not isinstance(evidence, dict):
                continue
            ref = evidence.get("receipt")
            if (isinstance(ref, dict) and type(ref.get("extraction_id")) is int
                    and type(ref.get("source_document_id")) is int):
                candidates.append((period, evidence, ref))
    if not candidates:
        return []

    docs = {
        doc.id: doc for doc in db.scalars(select(SourceDocument).where(SourceDocument.id.in_(
            {loan.source_document_id, *(ref["source_document_id"] for _, _, ref in candidates)}
        )))
    }
    if explicit_origin(loan, docs.get(loan.source_document_id)):
        return []
    receipts = {
        item.id: item for item in db.execute(select(
            Extraction.id, Extraction.source_document_id, Extraction.extractor,
            Extraction.extracted_json["response_receipt"].label("receipt"),
        ).where(Extraction.id.in_({ref["extraction_id"] for _, _, ref in candidates})))
    }

    result = {}
    for period, evidence, ref in candidates:
        document = docs.get(ref["source_document_id"])
        extraction = receipts.get(ref["extraction_id"])
        value = _number(evidence.get("value"))
        if (
            document is None or document.country_id != loan.entity.country_id or not document.title
            or extraction is None or extraction.extractor != "pdf-receipt-v1"
            or extraction.source_document_id != document.id or not isinstance(extraction.receipt, dict)
            or value is None or value < 0 or explicit_origin(loan, document)
        ):
            continue
        receipt = extraction.receipt
        expected_digest = document.meta.get("sha256") if isinstance(document.meta, dict) else None
        if expected_digest and expected_digest != ref.get("digest"):
            continue
        precision = _published_precision(document, receipt, evidence, period)
        if precision is None:
            continue
        # The register historically stored literal spaces in the CBK upload
        # path. Canonicalize it only after both receipt URLs matched.
        host, path, query = _document_url(document.url)
        source = SimpleNamespace(id=document.id, publisher=document.publisher,
                                 url=urlunsplit(("https", host, path, query, "")))
        proof = evaluate_qualification(
            identity.model_copy(update={"period": period}), value,
            source=source, evidence=evidence, receipt=receipt,
        )
        if proof.status != "verified" or proof.source_kind != "pdf":
            continue
        locator = proof.locator
        if document.publisher == "Central Bank of Kenya" and locator["page"] == 57:
            public_url = _cbk_public_url((host, path, query), period, proof.digest)
            if public_url:
                proof = proof.model_copy(update={"source_url": public_url})
        key = (period, value, document.publisher, proof.digest, locator["page"], locator["table"], locator["cell"])
        # Reacquisition or a second registry entry for these bytes is still
        # the same cell. Prefer its binding to the currently stored document.
        existing = result.get(key)
        order = (document.id != loan.source_document_id, proof.receipt_id)
        if not existing or order < (
            existing.qualification.source_document_id != loan.source_document_id,
            existing.qualification.receipt_id,
        ):
            result[key] = PublishedObservation(
                amount_kes=format(value, "f"), reported_amount=evidence["raw_value"],
                reported_unit=evidence["raw_unit"], precision_kes=format(precision, "f"),
                document=document.title, acquired_at=receipt["acquired_at"], qualification=proof,
            )
    return sorted(result.values(), key=lambda o: (
        o.qualification.identity.period, o.qualification.source_document_id, o.qualification.receipt_id,
    ))


def _compare(observations, selected):
    if not observations:
        return FigureComparison()
    period = observations[selected if selected is not None else -1].qualification.identity.period
    options = [i for i, observation in enumerate(observations) if observation.qualification.identity.period == period]
    period_basis = "selected_reporting_period" if selected is not None else "latest_verified_reporting_period"
    result = FigureComparison(reason="no_two_verified_same_period_sources", period=period, period_basis=period_basis)
    if len(options) > 2:
        return result.model_copy(update={"reason": "ambiguous_same_period_sources"})
    if len(options) < 2:
        return result
    left, right = [observations[i] for i in options]
    first, second = left.qualification, right.qualification
    if (
        first.digest == second.digest or first.source_document_id == second.source_document_id
        or _document_url(first.source_url) == _document_url(second.source_url)
        or first.identity != second.identity or left.coverage != right.coverage
    ):
        return result

    a, b = Decimal(left.amount_kes), Decimal(right.amount_kes)
    a_precision, b_precision = Decimal(left.precision_kes), Decimal(right.precision_kes)
    precision = max(a_precision, b_precision)
    quantized = [(amount / precision).quantize(Decimal(1), rounding=ROUND_HALF_UP) for amount in (a, b)]
    # Compare the printed figures at the coarser published precision.
    agrees = quantized[0] == quantized[1]
    return result.model_copy(update={
        "status": "agreement" if agrees else "difference",
        "reason": "values_agree_at_common_precision" if agrees else "values_differ_at_common_precision",
        "observation_indices": options,
        "precision_kes": format(precision, "f"),
        "difference_kes": None if agrees else format(abs(quantized[0] - quantized[1]) * precision, "f"),
    })


def loan_figure_evidence(db, loan: Loan, primary: FigureQualification) -> LoanFigureEvidence | None:
    identity = primary.identity
    entity = loan.entity
    amount = _number(loan.outstanding)
    if (
        identity.measure != "outstanding" or identity.unit != "KES" or identity.basis != "actual"
        or identity.dimensions != {"lender": LENDER, "debt_category": "domestic_bonds"}
        or identity.geography != "KEN" or entity is None or entity.type != EntityType.NATIONAL
        or getattr(entity.country, "iso_code", None) != "KEN" or amount is None or amount < 0
    ):
        return None
    observations = _loan_observations(db, loan, identity)
    if not observations and primary.status == "verified":
        return None
    matches = [
        i for i, observation in enumerate(observations)
        if observation.qualification.source_document_id == loan.source_document_id
        and Decimal(observation.amount_kes) == loan.outstanding
    ]
    selected = matches[0] if len(matches) == 1 else None
    if selected is not None:
        reason = "matches_stored_balance_and_document"
    elif matches:
        reason = "multiple_verified_observations_match_stored_balance"
    else:
        reason = "no_verified_observation_matches_stored_balance_and_document"
    return LoanFigureEvidence(observations=observations, selected_observation=selected,
                              selection_reason=reason, comparison=_compare(observations, selected))
