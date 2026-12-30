"""Register exact National Treasury fiscal plan editions as one bounded write."""

import argparse
from copy import deepcopy
from datetime import datetime
from decimal import Decimal
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from database import SessionLocal
from models import Country, DocumentStatus, DocumentType, Extraction, FiscalSummary, SourceDocument
from seeding.config import SeedingSettings
from seeding.domains.fiscal_summary.fiscal_framework import FrameworkSplit, framework_payload
from seeding.domains.fiscal_summary.treasury_plan_editions import (
    ANNEX, ANNEX_TOP_LEVEL, DOCUMENTS, PARSER, PLAN_METADATA, PUBLISHER,
    acquire, matches_document, read_receipt, source_locator, valid_stored_editions,
)
from seeding.http_client import SeedingHttpClient
from services.fiscal_framework_qualification import bind_framework_evidence
from services.fiscal_qualification import MONEY_BASES, VERSION, measure_evidence, published_framework, qualify_measure
from services.response_receipts import persist_receipt, receipt_is_sealed

EXTRACTOR = "pdf-receipt-v1"


def _source_document(db, kenya, document, receipt, *, apply):
    # A native source may already use this URL. This registration owns only a
    # separate versioned edition identity and does not update that source.
    candidates = db.query(SourceDocument).filter(
        SourceDocument.country_id == kenya.id,
        SourceDocument.meta["treasury_plan_scope"].astext == PARSER,
        SourceDocument.meta["sha256"].astext == document.digest,
    ).all()
    if len(candidates) > 1:
        raise ValueError("Multiple reviewed Treasury plan documents claim one edition")
    if candidates:
        source = candidates[0]
        if (source.url != document.url or source.publisher != PUBLISHER or source.title != document.title
                or source.doc_type != DocumentType.REPORT or source.status != DocumentStatus.AVAILABLE):
            raise ValueError("Stored Treasury plan document conflicts with the reviewed edition")
        return source, False
    if not apply:
        return None, False
    fetched = datetime.fromisoformat(receipt["acquired_at"])
    source = SourceDocument(
        country_id=kenya.id, doc_type=DocumentType.REPORT, status=DocumentStatus.AVAILABLE,
        publisher=PUBLISHER, title=document.title, url=document.url, fetch_date=fetched,
        http_status=200, content_type="application/pdf", last_verified_at=fetched,
        meta={"sha256": document.digest, "treasury_plan_scope": PARSER},
    )
    db.add(source)
    db.flush()
    return source, True


def _extraction(db, document, source, receipt, *, created):
    if source is None:
        return None
    extractions = db.query(Extraction).filter(Extraction.source_document_id == source.id).all()
    if len(extractions) > 1:
        raise ValueError("Multiple extractions claim one Treasury plan edition")
    if extractions:
        extraction = extractions[0]
    elif created:
        extraction = persist_receipt(db, source, receipt, extractor=EXTRACTOR, page_number=document.page)
    else:
        raise ValueError("Treasury plan document is missing its immutable extraction")
    stored = (extraction.extracted_json or {}).get("response_receipt")
    if extraction.extractor != EXTRACTOR or extraction.page_number != document.page or read_receipt(document, stored) is None:
        raise ValueError("Stored Treasury plan extraction conflicts with the reviewed edition")
    return extraction


def _attach_measures(row, document, observation, document_id, extraction_id, meta):
    """Fill accepted-plan slots when empty, leaving independent observations intact."""
    source = {"url": document.url, "title": document.title, "publisher": PUBLISHER,
              "sha256": document.digest, "page": source_locator(document, [observation])}
    contract = meta.get("fiscal_measure_contract") or {"version": VERSION, "measures": {}}
    if contract.get("version") != VERSION:
        raise ValueError("Unknown existing fiscal measure contract")
    if observation["stage"] == "original_approved":
        initial, incumbent, reason = qualify_measure(row, "appropriated_budget")
        amount = observation["gross_budget_kes"]
        # Existing Controller of Budget or historical observations remain
        # independent. Upgrade an exact same-edition rounded original only.
        same_edition = (matches_document((incumbent or {}).get("source"), document)
                        and abs(initial - amount) <= incumbent["precision_kes"] / 2)
        if reason is not None or same_edition:
            row.appropriated_budget = amount
            meta["budget_basis"] = "cob_gross"
            meta["budget_basis_source"] = source
            meta["debt_redemption_billion"] = observation["planned_debt_redemption_kes"] / 1e9
            contract["measures"]["appropriated_budget"] = _proof(
                row, "appropriated_budget", amount, observation, source, document_id, extraction_id,
            )
            # Keep debt-service actuals in the incumbent independent series.
            paid, existing, _ = qualify_measure(row, "debt_service_cost")
            planned = observation["planned_debt_service_kes"]
            same_plan = (matches_document((existing or {}).get("source"), document)
                         and existing["vintage"] == "Approved"
                         and abs(paid - planned) <= existing["precision_kes"] / 2)
            if paid is None or same_plan:
                row.debt_service_cost = planned
                service_source = {**source, "page": f"CFS interest & redemption, PDF p.{observation['locator']['cfs']}"}
                meta["debt_service_source"] = service_source
                contract["measures"]["debt_service_cost"] = _proof(
                    row, "debt_service_cost", planned, observation, service_source, document_id, extraction_id,
                )
    elif observation["stage"] == "framework_budget" and published_framework(row) is None:
        values = {key: Decimal(value) / Decimal("1e9") for key, value in observation["cells_kes"].items()}
        split = FrameworkSplit(row.fiscal_year, 5, "approved_budget", values, True, None, column_label="Approved")
        framework = framework_payload(split, source_url=document.url, page=document.page)
        framework["source"].update(sha256=document.digest, edition=document.title)
        meta["fiscal_framework"] = bind_framework_evidence(framework)
        meta["split_basis"] = "treasury_fiscal_framework"
        meta.pop("fiscal_framework_absent_reason", None)
        for field, cell in ANNEX_TOP_LEVEL.items():
            if qualify_measure(row, field)[0] is not None:
                continue
            amount = observation["cells_kes"][cell]
            setattr(row, field, amount)
            if field == "total_revenue":
                meta["revenue_source"] = framework["source"]
            contract["measures"][field] = _proof(
                row, field, amount, observation, framework["source"], document_id, extraction_id,
            )
    meta["fiscal_measure_contract"] = contract


def _proof(row, field, amount, observation, source, document_id, extraction_id):
    return {
        **measure_evidence(amount, row.fiscal_year, next(iter(MONEY_BASES[field])), "Approved",
                           observation["precision_kes"], source),
        "source_document_id": document_id, "extraction_id": extraction_id,
    }


def _accept_plan_batch(db, receipts, *, apply):
    rows = {}
    kenya = db.query(Country).filter(Country.iso_code == "KEN").with_for_update(key_share=True).one()
    result = []
    for document, receipt in zip(DOCUMENTS, receipts, strict=True):
        observations = read_receipt(document, receipt)
        period = observations[0]["fiscal_year"]
        if period not in rows:
            rows[period] = db.query(FiscalSummary).filter_by(fiscal_year=period).with_for_update().one_or_none()
        row = rows[period]
        source, created = _source_document(db, kenya, document, receipt, apply=apply)
        extraction = _extraction(db, document, source, receipt, created=created)
        if row is None and apply:
            row = FiscalSummary(
                fiscal_year=period, unit="KES", source_document_id=source.id, extraction_id=extraction.id,
                page_ref=source_locator(document, observations), source_hash=document.digest, meta={},
            )
            db.add(row)
            rows[period] = row
        if row is not None:
            meta = row.meta or {}
            entries = meta.get(PLAN_METADATA, {})
            if not isinstance(entries, dict):
                raise ValueError("Stored Treasury plan register is malformed")
            previous = entries.get(document.digest)
        else:
            previous = None
        if previous is not None and extraction is None:
            raise ValueError("Stored fiscal plan has no source association")
        if extraction is not None:
            entry = {"source_document_id": source.id, "extraction_id": extraction.id}
            if previous is not None and previous != entry:
                raise ValueError("Stored fiscal plan conflicts with its source association")
            if apply and previous is None:
                meta = deepcopy(meta)
                _attach_measures(row, document, observations[0], source.id, extraction.id, meta)
                row.meta = {**meta, PLAN_METADATA: {**entries, document.digest: entry}}
                db.flush()
                if not {entry["stage"] for entry in observations}.issubset({
                    edition["stage"] for edition in valid_stored_editions(row)
                    if edition["source"]["sha256"] == document.digest
                }):
                    raise ValueError("Registered fiscal plan failed qualified readback")
        result.append({
            "sha256": document.digest, "fiscal_year": period, "observations": observations,
            "source_document_id": source.id if source is not None else None,
            "extraction_id": extraction.id if extraction is not None else None,
            "state": "already_accepted" if previous is not None else "registered" if apply else "validated",
        })
    return result


def register(db, receipts, *, apply=False):
    if len(receipts) != len(DOCUMENTS) or any(
        not receipt_is_sealed(receipt) or read_receipt(document, receipt) is None
        for document, receipt in zip(DOCUMENTS, receipts)
    ):
        raise ValueError("All reviewed Treasury publisher acquisitions are required")
    if db.get_bind().dialect.name != "postgresql" or db.connection().get_isolation_level() != "READ COMMITTED":
        raise ValueError("Treasury plan registration requires one READ COMMITTED PostgreSQL transaction")
    with db.begin_nested():
        return _accept_plan_batch(db, receipts, apply=apply)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Commit the complete reviewed operation")
    args = parser.parse_args()
    with TemporaryDirectory(prefix="treasury-plans-") as directory, SeedingHttpClient(SeedingSettings()) as client:
        receipts = acquire(client, Path(directory))
    with SessionLocal.begin() as db:
        result = register(db, receipts, apply=args.apply)
    print(json.dumps({"mode": "apply" if args.apply else "preview", "editions": result}, indent=2))


if __name__ == "__main__":
    main()
