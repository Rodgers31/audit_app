"""Register independently qualified fiscal history on the existing national rows."""

from datetime import datetime

from models import Country, DocumentStatus, DocumentType, Extraction, FiscalSummary, SourceDocument
from services.fiscal_qualification import VERSION, fiscal_year_key, measure_evidence, qualify_measure
from services.response_receipts import persist_evidence, receipt_is_sealed

from . import treasury_plan_editions as plans
from .history_measures import BUDGETS, TREASURY_EDITION, EDITIONS, GROSS_BASIS, PARSER, SERVICE_BASIS


def _reviewed_inventory(entries):
    inventory = dict(entries)
    if len(entries) != len(EDITIONS) or set(inventory) != set(EDITIONS):
        raise ValueError("Expected one receipt for each reviewed fiscal history edition")
    for edition, receipt in inventory.items():
        if (not receipt_is_sealed(receipt) or receipt["source_kind"] != "pdf"
                or receipt["digest"] != edition.sha256 or receipt["byte_size"] != edition.size
                or receipt["request_url"] != edition.url or receipt["response_url"] != edition.url
                or receipt["status"] != 200 or receipt["parser_version"] != PARSER
                or receipt["byte_check"]["status"] != "matched"):
            raise ValueError(f"Unqualified fiscal history receipt: {edition.title}")
        if edition == TREASURY_EDITION:
            expected = [(year, "debt_service_cost", SERVICE_BASIS, "Actual") for year in BUDGETS]
        else:
            year = next(year for year, source in BUDGETS.items() if source == edition)
            expected = [(year, "appropriated_budget", GROSS_BASIS, "Approved")]
        observations = receipt["observations"]
        identities = [
            (data["period"], data["measure"], data["basis"], data["dimensions"]["vintage"])
            for data in (observation["identity"] for observation in observations)
            if data["unit"] == "KES" and data["geography"] == "KEN"
        ]
        if identities != expected or len(observations) != len(expected):
            raise ValueError(f"Unexpected fiscal history measure, units or period: {edition.title}")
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
        if doc.status != DocumentStatus.AVAILABLE or doc.http_status != 200:
            raise ValueError(f"Stored fiscal history source unavailable: {edition.title}")
        return doc
    acquired = datetime.fromisoformat(receipt["acquired_at"])
    doc = SourceDocument(
        country_id=kenya.id, publisher=edition.publisher, title=edition.title, url=edition.url,
        fetch_date=acquired, last_verified_at=acquired, last_seen_at=acquired,
        doc_type=DocumentType.REPORT, status=DocumentStatus.AVAILABLE, http_status=200,
        content_type=receipt["content_type"], meta={"source_sha256": edition.sha256},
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
        if row.extracted_json.get("response_receipt", {}).get("parser_version") == PARSER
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
    if (
        not extraction or extraction.page_number != edition.page
        or saved.get("byte_check", {}).get("status") != "matched"
        or any(saved.get(key) != receipt[key] for key in (
            "digest", "byte_size", "request_url", "response_url", "status",
            "parser_version", "observations",
        ))
    ):
        raise ValueError(f"Stored fiscal history receipt disagrees with reviewed edition: {edition.title}")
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
    if field == "debt_service_cost" and period == "FY 2022/23":
        # The existing FY 2022/23 publication is a different (preliminary)
        # edition. Store the restated actual in this extraction only.
        outcome = "alternate_edition"
    elif proof and not (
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
