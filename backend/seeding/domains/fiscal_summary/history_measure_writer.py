"""Register independently qualified fiscal history on the existing national rows."""

from datetime import datetime

from models import Country, DocumentStatus, DocumentType, Extraction, FiscalSummary, SourceDocument
from services.fiscal_qualification import VERSION, fiscal_year_key, measure_evidence, qualify_measure
from services.response_receipts import persist_evidence, receipt_is_sealed

from . import treasury_plan_editions as plans
from .history_measures import (
    BUDGETS, CABRI_REVIEWED_COPY, EDITIONS, GROSS_BASIS, PARSER, RETAINED_15997_PARSER, TREASURY_EDITION,
    acquisition_matches,
    is_retained_15997, manifest_digest, reviewed_15997_acquisition, reviewed_manifest,
)

# Previously persisted Table 4 receipts included the FY 2022/23 restatement.
# Accept that exact manifest only when reusing an existing extraction.
_LEGACY_TREASURY_MANIFEST = "938882fb1ea83c85ac850bf8cf34b27fed1fe1deb75f743c71e0cc13db46fea0"


def _expected_parser(edition, receipt):
    return RETAINED_15997_PARSER if is_retained_15997(edition, receipt) else PARSER


def _reviewed_inventory(entries):
    inventory = dict(entries)
    if len(entries) != len(EDITIONS) or set(inventory) != set(EDITIONS):
        raise ValueError("Expected one receipt for each reviewed fiscal history edition")
    for edition, receipt in inventory.items():
        if (not receipt_is_sealed(receipt) or not acquisition_matches(edition, receipt)
                or receipt.get("parser_version") != _expected_parser(edition, receipt)):
            raise ValueError(f"Unqualified fiscal history receipt: {edition.title}")
        if manifest_digest(receipt["observations"]) != reviewed_manifest(edition, receipt):
            raise ValueError(f"Unexpected fiscal history observations: {edition.title}")
    return inventory


def _source_document(session, kenya, edition, receipt):
    matching = session.query(SourceDocument).filter_by(
        country_id=kenya.id, publisher=edition.publisher, url=edition.url,
    ).all()
    documents = [
        doc for doc in matching if (doc.meta or {}).get("source_sha256") == edition.sha256
    ]
    if len(documents) > 1:
        raise ValueError(f"Ambiguous fiscal history source edition: {edition.title}")
    if documents:
        doc = documents[0]
        if doc.status != DocumentStatus.AVAILABLE:
            raise ValueError(f"Stored fiscal history source unavailable: {edition.title}")
        return doc
    retained = is_retained_15997(edition, receipt)
    source_meta = {"source_sha256": edition.sha256}
    if retained:
        previous = reviewed_15997_acquisition()
        source_meta["reviewed_historical_acquisition"] = previous
        acquired = datetime.fromisoformat(previous["completed_at"])
        verified = datetime.fromisoformat(receipt["byte_check"]["checked_at"])
    else:
        acquired = verified = datetime.fromisoformat(receipt["acquired_at"])
    reviewed_copy = receipt["request_url"] == CABRI_REVIEWED_COPY
    if reviewed_copy:
        source_meta["custody_acquisition_url"] = CABRI_REVIEWED_COPY
    doc = SourceDocument(
        country_id=kenya.id, publisher=edition.publisher, title=edition.title, url=edition.url,
        fetch_date=acquired, last_verified_at=verified, last_seen_at=acquired,
        doc_type=DocumentType.REPORT, status=DocumentStatus.AVAILABLE,
        http_status=None if reviewed_copy else receipt["status"],
        content_type="application/pdf" if retained else receipt["content_type"], meta=source_meta,
    )
    session.add(doc)
    session.flush()
    return doc


def _register_receipt(session, doc, edition, receipt):
    rows = session.query(Extraction).filter_by(
        source_document_id=doc.id, extractor="pdf-receipt-v1",
    ).all()
    candidates = [
        row for row in rows
        if row.extracted_json.get("response_receipt", {}).get("parser_version") in (PARSER, RETAINED_15997_PARSER)
    ]
    if len(candidates) > 1:
        raise ValueError(f"Ambiguous fiscal history extraction: {edition.title}")
    if candidates:
        extraction = candidates[0]
    else:
        observations = receipt["observations"]
        result = persist_evidence(session, doc, [{**observations[0], "_response_receipt": receipt}])
        extraction = session.get(Extraction, result[0]["receipt"]["extraction_id"])
    saved = extraction.extracted_json["response_receipt"] if extraction else {}
    accepted_manifests = {reviewed_manifest(edition, saved)}
    if edition == TREASURY_EDITION:
        accepted_manifests.add(_LEGACY_TREASURY_MANIFEST)
    if (
        not extraction or extraction.page_number != edition.page
        or not acquisition_matches(edition, saved) or saved.get("parser_version") != _expected_parser(edition, saved)
        or manifest_digest(saved.get("observations")) not in accepted_manifests
    ):
        raise ValueError(f"Stored fiscal history receipt disagrees with reviewed edition: {edition.title}")
    retained_copy = saved["request_url"] == CABRI_REVIEWED_COPY
    retained = is_retained_15997(edition, saved)
    if (doc.http_status != (None if retained_copy or retained else 200)
            or doc.meta.get("custody_acquisition_url") != (CABRI_REVIEWED_COPY if retained_copy else None)
            or doc.meta.get("reviewed_historical_acquisition") != (reviewed_15997_acquisition() if retained else None)):
        raise ValueError(f"Stored fiscal history custody origin disagrees with its document: {edition.title}")
    return extraction


def _has_registered_debt_service_plan(row, amount, proof):
    """Identify the original plan in the overlapping FY 2025/26 receipt."""
    document = plans.SUPPLEMENT
    source = proof["source"]
    if proof["vintage"] != "Approved" or not plans.matches_document(source, document):
        return False
    entries = row.meta.get(plans.PLAN_METADATA)
    if not isinstance(entries, dict) or entries.get(document.digest) != {
        key: proof.get(key) for key in ("source_document_id", "extraction_id")
    }:
        return False
    return any(
        plan["stage"] == "original_approved"
        and plans.matches_document(plan["source"], document)
        and plan["planned_debt_service_kes"] == amount
        and plan["precision_kes"] == proof["precision_kes"]
        and source["page"] == f"CFS interest & redemption, PDF p.{plan['locator']['cfs']}"
        for plan in plans.valid_stored_editions(row)
    )


def _register_observation(row, edition, observation, document_id, extraction_id):
    identity = observation["identity"]
    period, field = identity["period"], identity["measure"]
    vintage = identity["dimensions"]["vintage"]
    candidate = int(observation["value"])
    current, proof, _ = qualify_measure(row, field)
    if proof and not (
        field == "debt_service_cost" and _has_registered_debt_service_plan(row, current, proof)
    ):
        outcome = ("already_qualified" if current == candidate and proof["vintage"] == vintage
                   and proof["source"]["sha256"] == edition.sha256 else "retained_other_qualified_edition")
    else:
        source = {
            "url": edition.url, "sha256": edition.sha256, "title": edition.title,
            "publisher": edition.publisher, "page": f"{edition.table}, PDF p.{edition.page}",
            "table": edition.table, "edition": edition.title, "column": vintage,
            "column_identification": observation["locator"]["cell"],
        }
        evidence = measure_evidence(
            candidate, period, identity["basis"], vintage, observation["precision_kes"], source,
        )
        evidence.update(source_document_id=document_id, extraction_id=extraction_id)
        meta = dict(row.meta or {})
        contract = meta.get("fiscal_measure_contract") or {}
        measures = dict(contract["measures"]) if contract.get("version") == VERSION else {}
        measures[field] = evidence
        meta["fiscal_measure_contract"] = {"version": VERSION, "measures": measures}
        if field == "appropriated_budget":
            meta["budget_basis"] = GROSS_BASIS
            meta["budget_basis_source"] = source
        elif field == "debt_service_cost":
            meta["debt_service_source"] = source
        setattr(row, field, candidate)
        row.meta = meta
        if qualify_measure(row, field)[2] is not None:
            raise ValueError(f"Fiscal history measure did not pass public qualification: {period}, {field}")
        outcome = "qualified"
    return {
        "period": period, "field": field, "candidate_kes": candidate, "vintage": vintage,
        "outcome": outcome, "source_document_id": document_id, "extraction_id": extraction_id,
    }


def register_history(session, entries):
    """Apply the complete reviewed inventory atomically to existing KES fiscal rows."""
    inventory = _reviewed_inventory(entries)
    with session.begin_nested():
        kenya = session.query(Country).filter_by(iso_code="KEN").with_for_update().one()
        rows = {}
        for row in session.query(FiscalSummary).order_by(FiscalSummary.id).with_for_update():
            year = fiscal_year_key(row.fiscal_year)
            if year in BUDGETS:
                if year in rows or row.unit != "KES":
                    raise ValueError(f"Ambiguous or non-KES fiscal history row: {year}")
                rows[year] = row
        if set(rows) != set(BUDGETS):
            raise ValueError("Existing fiscal history rows are required for all reviewed years")

        results = []
        for edition in EDITIONS:
            receipt = inventory[edition]
            doc = _source_document(session, kenya, edition, receipt)
            extraction = _register_receipt(session, doc, edition, receipt)
            for observation in receipt["observations"]:
                row = rows[observation["identity"]["period"]]
                results.append(_register_observation(row, edition, observation, doc.id, extraction.id))
        session.flush()
    return results
