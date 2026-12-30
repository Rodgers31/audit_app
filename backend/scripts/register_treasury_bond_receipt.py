"""Register the reviewed National Treasury comparison for loan 381."""

import argparse
from datetime import datetime
from decimal import Decimal
from hashlib import sha256
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory

from sqlalchemy import inspect, select, text, update

from models import DebtCategory, DocumentStatus, DocumentType, EntityType, Extraction, Loan, SourceDocument
from seeding.config import get_settings
from seeding.domains.national_debt.writer import _lock_debt_register
from seeding.http_client import SeedingHttpClient
from seeding.treasury_bond_receipt import (
    BOND_REGISTER_LOAN_ID as LOAN_ID, CBK_JUNE_DOCUMENT_ID as JUNE_DOCUMENT_ID,
    CBK_AMOUNTS, CBK_BOND_EDITIONS, LENDER, LOCATOR, PARSER, PERIOD, SHA256, SIZES, TITLE,
    TREASURY_AMOUNT_KES, TREASURY_BYTES, TREASURY_PRINTED_BILLIONS, URL,
    acquire_cbk_aliases, acquire_treasury, observation_identity,
)
from services.figure_comparison import CBK_TABLE, loan_figure_evidence
from services.figure_qualification import FigureQualification, ObservationIdentity, _number, evaluate_qualification, qualify_rows
from services.receipt_store import LocalReceiptStore, configured_receipt_store, receipt_target
from services.response_receipts import persist_receipt, promote_verified_pdf_receipt, receipt_is_sealed

DECEMBER_DOCUMENT_ID = 2430
DATASET = "treasury-june-2026-bond-stock-comparison"
EXPECTED_BALANCE = Decimal("6021154100000.00")
_METADATA = {"dataset": DATASET, "sha256": SHA256}


def _row_state(row):
    return {column.key: getattr(row, column.key) for column in inspect(row).mapper.column_attrs}


def _current_cbk(session, loan):
    primary = FigureQualification.model_validate(
        qualify_rows(session, "loans", [loan], refresh_identity_map=True)[loan.id]["outstanding"]
    )
    history = loan_figure_evidence(session, loan, primary)
    if history is None or history.selected_observation is None:
        raise ValueError("The repaired register lacks its selected CBK balance")

    history_bindings = []
    for period, document_id in (("2025-12", DECEMBER_DOCUMENT_ID), (PERIOD, JUNE_DOCUMENT_ID)):
        digest, archival_url, public_url = CBK_BOND_EDITIONS[period]
        locator = {"page": 57, "table": CBK_TABLE, "cell": f"{period} / column 2: {LENDER}"}
        matches = [
            observation for observation in history.observations
            if observation.qualification.identity.model_dump() == observation_identity(loan.entity_id, period)
            and observation.qualification.publisher == "Central Bank of Kenya"
        ]
        if len(matches) != 1:
            raise ValueError("Required CBK historical receipt is missing or conflicts")
        [published] = matches
        qualification = published.qualification
        if (
            qualification.source_document_id != document_id or qualification.digest != digest
            or qualification.source_url != public_url or qualification.locator != locator
            or published.reported_amount != CBK_AMOUNTS[period] or published.reported_unit != "million_KES"
            or Decimal(published.precision_kes) != 100_000
        ):
            raise ValueError("Required CBK historical receipt differs from the enrolled cell")
        if period == PERIOD and (
            history.observations[history.selected_observation] != published
            or primary.status != "verified" or primary.identity != qualification.identity
            or primary.source_document_id != document_id or primary.digest != digest or primary.locator != locator
        ):
            raise ValueError("The repaired register's active June CBK cell differs")

        document = session.get(SourceDocument, document_id)
        if (
            document is None or document.country_id != loan.entity.country_id
            or document.publisher != "Central Bank of Kenya" or document.doc_type != DocumentType.LOAN
            or document.status != DocumentStatus.AVAILABLE or document.http_status != 200
            or not isinstance(document.url, str) or document.url.replace(" ", "%20") not in (archival_url, public_url)
        ):
            raise ValueError("Stored CBK source identity differs")
        receipt_ids = {qualification.receipt_id}
        if period == PERIOD:
            receipt_ids.add(primary.receipt_id)
        stored = []
        for receipt_id in sorted(receipt_ids):
            extraction = session.get(Extraction, receipt_id)
            payload = extraction.extracted_json if extraction is not None else None
            receipt = payload.get("response_receipt") if isinstance(payload, dict) else None
            if (
                extraction is None or extraction.source_document_id != document_id
                or extraction.extractor != "pdf-receipt-v1" or extraction.page_number != locator["page"]
                or not isinstance(receipt, dict) or receipt.get("digest") != digest
                or receipt.get("byte_size") != SIZES[period] or receipt.get("storage_key") != digest
            ):
                raise ValueError("Stored CBK PDF custody differs")
            stored.append(_row_state(extraction))
        history_bindings.append({"document": _row_state(document), "extractions": stored})
    return history, primary, history_bindings


def _prepare_evidence(item, loan):
    receipt = item.get("_response_receipt")
    if (
        not receipt_is_sealed(receipt) or receipt["digest"] != SHA256 or receipt["parser_version"] != PARSER
        or receipt["response_url"] != URL or receipt["request_url"] != URL or receipt["status"] != 200
        or item.get("locator") != LOCATOR or item.get("identity") != observation_identity()
        or receipt["byte_size"] != TREASURY_BYTES or receipt["source_kind"] != "pdf"
        or receipt["byte_check"]["status"] != "matched" or receipt["byte_check"]["sha256"] != SHA256
        or item.get("raw_value") != TREASURY_PRINTED_BILLIONS or _number(item.get("value")) != TREASURY_AMOUNT_KES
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
    payload = extraction.extracted_json
    stored = payload.get("response_receipt") if isinstance(payload, dict) else None
    if not isinstance(stored, dict):
        raise ValueError("Treasury comparison extraction lacks intact receipt metadata")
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


def _preflight(session, *, apply, target):
    if session.new or session.dirty or session.deleted:
        raise ValueError("Pending changes cannot share the comparison transaction")
    if apply:
        _lock_debt_register(session)
    session.expire_all()
    query = select(Loan).where(Loan.id == LOAN_ID)
    loan = session.scalars(query.with_for_update(nowait=True) if apply else query).one_or_none()
    if (
        loan is None or loan.lender != LENDER or loan.debt_category != DebtCategory.DOMESTIC_BONDS
        or loan.currency != "KES" or loan.principal != EXPECTED_BALANCE or loan.outstanding != EXPECTED_BALANCE
        or loan.source_document_id != JUNE_DOCUMENT_ID or loan.entity.type != EntityType.NATIONAL
        or loan.entity.country.iso_code != "KEN" or not isinstance(loan.provenance, list) or not loan.provenance
        or any(not isinstance(entry, dict) for entry in loan.provenance)
    ):
        raise ValueError("Loan 381 no longer matches the reviewed post-repair balance and source")

    history, primary, cbk_bindings = _current_cbk(session, loan)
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
    extraction = _stored_extraction(session, document)
    linked = _linked_entries(loan, document)
    if document is None:
        if linked or len(history.observations) != 2 or history.comparison.status != "unavailable":
            raise ValueError("Existing or conflicting comparison evidence prevents a new registration")
    elif extraction is None or len(linked) != 1:
        raise ValueError("An incomplete or duplicate Treasury comparison prevents registration")

    loan_state = _row_state(loan)
    report = {
        "loan_id": loan.id, "stored_balance_kes": str(loan.outstanding), "stored_principal_kes": str(loan.principal),
        "original_source_document_id": loan.source_document_id,
        "selected_cbk": primary.model_dump(mode="json"),
        "december_cbk": history.observations[0].qualification.model_dump(mode="json"),
        "treasury_document_id": document.id if document else None,
        "treasury_extraction_id": extraction.id if extraction else None,
        "write_set": dict.fromkeys(
            ("insert_source_document", "insert_extraction", "add_loan_provenance"), document is None,
        ),
        "comparison": history.comparison.model_dump(), "receipt_target": target,
    }
    db_identity = tuple(session.execute(text(
        "SELECT current_database(), current_schema(), inet_server_addr()::text, inet_server_port()"
    )).one()) if session.get_bind().dialect.name == "postgresql" else None
    plan = {"target": db_identity, "report": report, "loan": loan_state, "cbk": cbk_bindings,
            "treasury": {"url": URL, "digest": SHA256, "page": LOCATOR,
                         "document": _row_state(document) if document else None,
                         "extraction": _row_state(extraction) if extraction else None}}
    encoded = json.dumps(plan, sort_keys=True, separators=(",", ":"), default=str).encode()
    report["plan_sha256"] = sha256(encoded).hexdigest()
    return loan, loan_state, history, primary, cbk_bindings, document, extraction, linked, report


def _comparison_entry(evidence):
    return {
        "dataset_id": DATASET, "measurement_period": PERIOD, "source_evidence": [evidence],
        "source_note": "Supplemental publisher comparison. Treasury Annex III, PDF page 4, confirms the rounded page 2 figure.",
    }


def _verify_comparison(history, document):
    comparison = history.comparison
    treasury = [
        observation.qualification for observation in history.observations
        if observation.qualification.source_document_id == document.id
    ]
    if (
        comparison.status != "agreement" or comparison.period != PERIOD
        or comparison.period_basis != "selected_reporting_period"
        or Decimal(comparison.precision_kes) != 10_000_000 or len(history.observations) != 3
        or len(treasury) != 1 or treasury[0].digest != SHA256 or treasury[0].locator != LOCATOR
    ):
        raise ValueError("Treasury comparison failed public reader readback")


def _confirmed_custody(destination, extraction):
    receipt = extraction.extracted_json["response_receipt"]
    try:
        body = destination.read(SHA256)
    except (OSError, ValueError, RuntimeError) as exc:
        raise ValueError("Configured Treasury receipt custody could not be read") from exc
    if (
        receipt.get("storage_scope") != getattr(destination, "storage_scope", "unspecified")
        or len(body) != TREASURY_BYTES or sha256(body).hexdigest() != SHA256
    ):
        raise ValueError("Configured Treasury receipt custody differs from the approved PDF")


def register(session, acquire_item, *, target, approved_plan=None, durable_store=None):
    """Read the post-repair plan, or apply its exact supplemental write set."""
    if approved_plan is not None and not re.fullmatch(r"[0-9a-f]{64}", approved_plan):
        raise ValueError("Apply requires a new approved post-repair plan SHA-256")
    apply = approved_plan is not None
    loan, loan_state, history, primary, cbk_bindings, document, extraction, linked, report = _preflight(
        session, apply=apply, target=target,
    )
    insert = apply and document is None
    if apply and durable_store is None:
        raise ValueError("Applying a comparison requires the planned receipt custody destination")
    if insert and approved_plan != report["plan_sha256"]:
        raise ValueError("The comparison starting state differs from the approved post-repair plan")
    receipt, evidence = _prepare_evidence(acquire_item(), loan)

    if document is not None:
        _verify_extraction(extraction, document, receipt, evidence)
        if linked != [_comparison_entry(evidence)]:
            raise ValueError("Loan links conflicting Treasury comparison evidence")
        _verify_comparison(history, document)
        binding = extraction.extracted_json.get(DATASET)
        if not isinstance(binding, dict) or binding.get("receipt_target") != target:
            raise ValueError("Stored comparison does not bind the planned receipt destination")
        if apply:
            if approved_plan not in (binding.get("approved_plan_sha256"), report["plan_sha256"]):
                raise ValueError("The comparison replay does not match an approved plan")
            _confirmed_custody(durable_store(), extraction)
        return report
    if not insert:
        return report

    receipt = promote_verified_pdf_receipt(receipt, durable_store())

    with session.begin_nested():
        acquired = datetime.fromisoformat(receipt["acquired_at"])
        document = SourceDocument(
            country_id=loan.entity.country_id, publisher="National Treasury", title=TITLE, url=URL,
            fetch_date=acquired, last_seen_at=acquired, last_verified_at=acquired,
            doc_type=DocumentType.REPORT, status=DocumentStatus.AVAILABLE,
            content_type=receipt["content_type"], http_status=200, meta=_METADATA,
        )
        session.add(document)
        session.flush()
        extraction = persist_receipt(
            session, document, receipt, extractor="pdf-receipt-v1", page_number=LOCATOR["page"],
        )
        _verify_extraction(extraction, document, receipt, evidence)
        # Keep the existing final instrument entry and its timestamp intact.
        provenance = [_comparison_entry(evidence), *loan_state["provenance"]]
        session.execute(update(Loan).where(Loan.id == LOAN_ID).values(
            provenance=provenance, updated_at=Loan.updated_at,
        ))
        session.expire(loan)
        current, current_primary, current_cbk = _current_cbk(session, loan)
        _verify_comparison(current, document)
        if (
            _row_state(loan) != {**loan_state, "provenance": provenance}
            or current_primary != primary or current_cbk != cbk_bindings
            or [obs for obs in current.observations if obs.qualification.source_document_id != document.id]
            != history.observations
        ):
            raise ValueError("The comparison changed the stored register or earlier CBK proof")
        extraction.extracted_json = {
            **extraction.extracted_json, DATASET: {"receipt_target": target, "approved_plan_sha256": approved_plan},
        }
    return {**report, "treasury_document_id": document.id, "treasury_extraction_id": extraction.id,
            "comparison": current.comparison.model_dump()}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    storage = parser.add_mutually_exclusive_group(required=True)
    storage.add_argument("--receipt-dir", type=Path)
    storage.add_argument("--configured-receipt-store", action="store_true")
    parser.add_argument("--apply", metavar="APPROVED_PLAN_SHA256")
    args = parser.parse_args(argv)
    if args.configured_receipt_store != (args.apply is not None):
        parser.error("Use local --receipt-dir for preview or --configured-receipt-store with an approved --apply plan")
    if args.apply is not None and not re.fullmatch(r"[0-9a-f]{64}", args.apply):
        parser.error("--apply requires the approved post-repair plan SHA-256")
    settings = get_settings()
    from database import SessionLocal

    with TemporaryDirectory() as directory:
        root = Path(directory)
        with SeedingHttpClient(settings, receipt_store=LocalReceiptStore(root / "cbk")) as client:
            aliases = acquire_cbk_aliases(client, root)

        treasury = {}

        def acquire_item():
            store = LocalReceiptStore(args.receipt_dir or root / "treasury")
            with SeedingHttpClient(settings, receipt_store=store) as client:
                item, annex_kes = acquire_treasury(
                    client, root / "treasury.pdf", cbk_amount_million_kes=aliases[PERIOD]["amount_million_kes"],
                )
            treasury.update(url=URL, digest=SHA256, locator=LOCATOR,
                            printed_amount=item["raw_value"], printed_unit=item["raw_unit"],
                            annex_page=4, annex_amount_kes=annex_kes)
            return item

        with SessionLocal.begin() as session:
            if args.apply is None and session.get_bind().dialect.name == "postgresql":
                session.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
            if (args.apply is not None and settings.receipt_storage_backend == "local"
                    and session.get_bind().url.host not in {"127.0.0.1", "::1", "localhost"}):
                raise ValueError("A remote database requires configured durable receipt custody")
            report = register(session, acquire_item, target=receipt_target(settings), approved_plan=args.apply,
                              durable_store=lambda: configured_receipt_store(settings))
    print(json.dumps({"mode": "apply" if args.apply else "preview", "treasury": treasury,
                      "cbk_aliases": aliases, **report}, indent=2))

if __name__ == "__main__":
    main()
