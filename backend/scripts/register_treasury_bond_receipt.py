"""Register the reviewed National Treasury comparison for loan 381."""

import argparse
from contextlib import nullcontext
from datetime import datetime
from decimal import Decimal
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from sqlalchemy import select, update

from models import DebtCategory, DocumentStatus, DocumentType, EntityType, Extraction, Loan, SourceDocument
from seeding.config import get_settings
from seeding.http_client import SeedingHttpClient
from seeding.treasury_bond_receipt import (
    CBK_AMOUNTS, CBK_BOND_EDITIONS, LENDER, LOCATOR, PARSER, PERIOD, SHA256, TITLE, URL,
    acquire_cbk_aliases, acquire_treasury, observation_identity,
)
from services.figure_comparison import loan_figure_evidence
from services.figure_qualification import FigureQualification, ObservationIdentity, evaluate_qualification
from services.receipt_store import LocalReceiptStore, configured_receipt_store
from services.response_receipts import persist_receipt, receipt_is_sealed

LOAN_ID = 381
ORIGINAL_DOCUMENT_ID = 2430
DATASET = "treasury-june-2026-bond-stock-comparison"
EXPECTED_BALANCE = Decimal("4564000000000.00")
_METADATA = {"dataset": DATASET, "sha256": SHA256}


def _history(session, loan):
    identity = ObservationIdentity.model_validate(observation_identity(loan.entity_id))
    return loan_figure_evidence(session, loan, FigureQualification(
        identity=identity, status="unavailable", reason="comparison_registration",
    ))


def _require_cbk_history(history):
    for period, (digest, _, public_url) in CBK_BOND_EDITIONS.items():
        matches = [
            observation for observation in history.observations
            if observation.qualification.identity.period == period and observation.qualification.digest == digest
            and observation.qualification.source_url == public_url
            and observation.reported_amount == CBK_AMOUNTS[period]
            and observation.reported_unit == "million_KES"
            and observation.qualification.locator.get("page") == 57
        ] if history else []
        if len(matches) != 1:
            raise ValueError("Required CBK historical receipt is missing or differs")
    if history.selected_observation is not None:
        raise ValueError("Unexpected verified match for the original loan balance")


def _prepare_evidence(item, loan):
    receipt = item.get("_response_receipt")
    if (
        not receipt_is_sealed(receipt) or receipt["digest"] != SHA256 or receipt["parser_version"] != PARSER
        or receipt["response_url"] != URL or receipt["request_url"] != URL or receipt["status"] != 200
        or item.get("locator") != LOCATOR or item.get("identity") != observation_identity()
        or item.get("raw_value") != "6021.15" or Decimal(item["value"]) != 6_021_150_000_000
        or not all(item.get("checks", {}).get(key) for key in ("identity", "value", "transport", "bytes", "locator"))
        or receipt["observations"] != [{
            field: item[field] for field in ("identity", "locator", "raw_value", "raw_unit", "transformation")
        }]
    ):
        raise ValueError("Expected an intact acquired and parsed Treasury edition")
    evidence = {key: value for key, value in item.items() if key != "_response_receipt"}
    evidence["identity"] = observation_identity(loan.entity_id)
    return receipt, evidence


def _stored_extraction(session, document):
    if document is None:
        return None
    extractions = session.scalars(select(Extraction).where(Extraction.source_document_id == document.id)).all()
    if len(extractions) > 1:
        raise ValueError("Ambiguous Treasury comparison receipt")
    return extractions[0] if extractions else None


def _verify_extraction(extraction, document, receipt, evidence):
    stored = extraction.extracted_json.get("response_receipt", {})
    fields = ("digest", "request_url", "response_url", "parser_version", "observations", "byte_size", "storage_key")
    evidence["receipt"] = {"extraction_id": extraction.id, "digest": SHA256, "source_document_id": document.id}
    proof = evaluate_qualification(
        ObservationIdentity.model_validate(evidence["identity"]), evidence["value"],
        source=document, evidence=evidence, receipt=stored,
    )
    if (
        extraction.extractor != "pdf-receipt-v1" or extraction.page_number != LOCATOR["page"]
        or any(stored.get(field) != receipt[field] for field in fields) or proof.status != "verified"
    ):
        raise ValueError("Treasury comparison extraction conflicts with the acquired edition")


def _linked_entries(loan, document):
    return [
        entry for entry in loan.provenance
        if entry.get("dataset_id") == DATASET or any(
            isinstance(item, dict) and isinstance(item.get("receipt"), dict)
            and (item["receipt"].get("digest") == SHA256
                 or (document and item["receipt"].get("source_document_id") == document.id))
            for item in (entry.get("source_evidence") or [])
        )
    ]


def register(session, item, *, apply=False):
    """Read back the exact existing row and register only supplemental provenance."""
    with session.begin_nested() if apply else nullcontext():
        query = select(Loan).where(Loan.id == LOAN_ID)
        loan = session.scalars(query.with_for_update() if apply else query).one_or_none()
        if (
            loan is None or loan.lender != LENDER or loan.debt_category != DebtCategory.DOMESTIC_BONDS
            or loan.currency != "KES" or loan.outstanding != EXPECTED_BALANCE
            or loan.source_document_id != ORIGINAL_DOCUMENT_ID or loan.entity.type != EntityType.NATIONAL
            or loan.entity.country.iso_code != "KEN" or not isinstance(loan.provenance, list) or not loan.provenance
            or any(not isinstance(entry, dict) for entry in loan.provenance)
        ):
            raise ValueError("Loan 381 no longer matches the reviewed original record")
        history = _history(session, loan)
        _require_cbk_history(history)
        receipt, evidence = _prepare_evidence(item, loan)
        documents = session.scalars(select(SourceDocument).where(SourceDocument.url == URL)).all()
        if len(documents) > 1:
            raise ValueError("Ambiguous Treasury comparison source document")
        document = documents[0] if documents else None
        if document and (
            document.country_id != loan.entity.country_id or document.publisher != "National Treasury"
            or document.title != TITLE or document.meta != _METADATA or document.doc_type != DocumentType.REPORT
            or document.status != DocumentStatus.AVAILABLE or document.http_status != 200
        ):
            raise ValueError("Treasury comparison document conflicts with the reviewed edition")
        document_created = document is None
        if document is None and apply:
            acquired = datetime.fromisoformat(receipt["acquired_at"])
            document = SourceDocument(
                country_id=loan.entity.country_id, publisher="National Treasury", title=TITLE, url=URL,
                fetch_date=acquired, last_seen_at=acquired, last_verified_at=acquired,
                doc_type=DocumentType.REPORT, status=DocumentStatus.AVAILABLE,
                content_type=receipt["content_type"], http_status=200, meta=_METADATA,
            )
            session.add(document)
            session.flush()
        extraction = _stored_extraction(session, document)
        extraction_created = extraction is None
        linked = _linked_entries(loan, document)
        if linked and extraction is None:
            raise ValueError("Loan links a missing Treasury comparison extraction")
        if extraction is None and apply:
            extraction = persist_receipt(
                session, document, receipt, extractor="pdf-receipt-v1", page_number=LOCATOR["page"],
            )
        if extraction is not None:
            _verify_extraction(extraction, document, receipt, evidence)
        entry = {
            "dataset_id": DATASET, "measurement_period": PERIOD, "source_evidence": [evidence],
            "source_note": "Supplemental publisher comparison. Treasury Annex III, PDF page 4, confirms the rounded page 2 figure.",
        }
        if linked and linked != [entry]:
            raise ValueError("Loan links conflicting or duplicate Treasury comparison evidence")
        if apply and not linked:
            # Readers resolve interest terms and other declarations from the
            # last instrument entry. Keep that entry and its timestamp intact.
            session.execute(update(Loan).where(Loan.id == LOAN_ID).values(
                provenance=[entry, *loan.provenance], updated_at=Loan.updated_at,
            ))
            session.expire(loan)
            history = _history(session, loan)
        if (apply or linked) and (
            history is None or history.comparison.status != "agreement"
            or history.comparison.period != PERIOD or Decimal(history.comparison.precision_kes) != 10_000_000
            or history.selected_observation is not None
        ):
            raise ValueError("Treasury comparison failed public reader readback")
        return {
            "loan_id": loan.id, "stored_balance_kes": str(loan.outstanding),
            "original_source_document_id": loan.source_document_id,
            "treasury_document_id": document.id if document else None,
            "treasury_extraction_id": extraction.id if extraction else None,
            "write_set": {
                "insert_source_document": document_created, "insert_extraction": extraction_created,
                "add_loan_provenance": not linked,
            },
            "comparison": history.comparison.model_dump(),
        }


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    storage = parser.add_mutually_exclusive_group(required=True)
    storage.add_argument("--receipt-dir", type=Path)
    storage.add_argument("--configured-receipt-store", action="store_true")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args(argv)
    if args.configured_receipt_store and not args.apply:
        parser.error("Preview requires an isolated --receipt-dir")
    settings = get_settings()
    store = (configured_receipt_store(settings) if args.configured_receipt_store
             else LocalReceiptStore(args.receipt_dir))
    with TemporaryDirectory() as directory:
        root = Path(directory)
        with SeedingHttpClient(settings, receipt_store=LocalReceiptStore(root / "cbk")) as client:
            aliases = acquire_cbk_aliases(client, root)
        with SeedingHttpClient(settings, receipt_store=store) as client:
            item, annex_kes = acquire_treasury(client, root / "treasury.pdf",
                                             cbk_amount_million_kes=aliases[PERIOD]["amount_million_kes"])
    from database import SessionLocal

    with SessionLocal.begin() as session:
        report = register(session, item, apply=args.apply)
    print(json.dumps({
        "mode": "apply" if args.apply else "preview",
        "treasury": {"url": URL, "digest": SHA256, "locator": LOCATOR,
                     "printed_amount": item["raw_value"], "printed_unit": item["raw_unit"],
                     "annex_page": 4, "annex_amount_kes": annex_kes},
        "cbk_aliases": aliases, **report,
    }, indent=2))


if __name__ == "__main__":
    main()
