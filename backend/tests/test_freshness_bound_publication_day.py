"""Freshness must honor a declared source date's retained receipt binding."""

from copy import deepcopy
import json

import pytest

from models import BudgetLine, Extraction
from seeding.domains.counties_budget.publication import bind_publication_date
from test_audit_query_payload import DIAGNOSTIC, selected_payload
from test_cob_publication_producer import URL, acquired
from test_freshness_publication_evidence import document, source


@pytest.mark.parametrize("fault", [
    None, "edition", "locator", "other_document", "missing_receipt", "retained_digest", "unrelated_response_url",
    "null_claim", "string_claim", "serialized_document", "serialized_extraction",
])
def test_freshness_uses_only_unchanged_bound_publication_receipts(
    client, db_session, seed_country, seed_entity, seed_fiscal_period, tmp_path, fault,
):
    _, receipt, _, evidence, refusal = acquired(tmp_path, label="Published on: 2026-09-25")
    assert refusal is None
    doc = document(db_session, seed_country, url=URL, meta={"sha256": receipt["digest"]})
    proof, refusal = bind_publication_date(db_session, doc, evidence, digest=receipt["digest"])
    assert refusal is None
    doc.meta = {**doc.meta, "publication_date": proof["publication_date"], "publication_date_evidence": proof}
    row = BudgetLine(
        entity_id=seed_entity.id, period_id=seed_fiscal_period.id, source_document_id=doc.id,
        category="Total", allocated_amount=100, actual_spent=0, currency="KES", publishable=True,
    )
    db_session.add(row)
    db_session.commit()
    extraction = db_session.get(Extraction, proof["extraction_id"])
    meta = deepcopy(doc.meta)
    if fault == "null_claim":
        meta["publication_date_evidence"] = None
    elif fault == "string_claim":
        meta["publication_date_evidence"] = json.dumps(proof)
    elif fault == "serialized_document":
        meta = json.dumps(meta)
    elif fault == "serialized_extraction":
        extraction.extracted_json = json.dumps(extraction.extracted_json)
    elif fault == "edition":
        meta["sha256"] = "a" * 64
    elif fault == "locator":
        meta["publication_date_evidence"]["locator"]["page"] = 32
    elif fault == "other_document":
        other = document(db_session, seed_country, url="https://cob.go.ke/another-edition.pdf")
        extraction.source_document_id = other.id
    elif fault == "missing_receipt":
        db_session.delete(extraction)
    elif fault in ("retained_digest", "unrelated_response_url"):
        payload = deepcopy(extraction.extracted_json)
        if fault == "retained_digest":
            payload["response_receipt"]["byte_check"]["sha256"] = "a" * 64
        else:
            payload["response_receipt"]["response_url"] = "https://cob.go.ke/another-edition.pdf"
        extraction.extracted_json = payload
    doc.meta = meta
    db_session.commit()
    result = source(client)
    assert result["covers_through"] == seed_fiscal_period.label
    assert result["latest_accepted_edition"]["source_document_id"] == doc.id
    assert result["last_updated"] == (None if fault else "2026-09-25")
    assert (result["status"] == "unknown") is bool(fault)


def test_unbound_claim_cannot_break_a_tie_between_accepted_editions(
    client, db_session, seed_country, seed_entity, seed_fiscal_period, tmp_path,
):
    _, receipt, _, evidence, refusal = acquired(tmp_path, label="Published on: 2026-09-25")
    assert refusal is None
    first = document(db_session, seed_country, url=URL, meta={"sha256": receipt["digest"]})
    proof, refusal = bind_publication_date(db_session, first, evidence, digest=receipt["digest"])
    assert refusal is None
    first.meta = {**first.meta, "publication_date": proof["publication_date"], "publication_date_evidence": proof}
    first_metadata = deepcopy(first.meta)
    second = document(
        db_session, seed_country, url="https://cob.go.ke/reissued.pdf",
        meta={**first_metadata, "publication_date": "2026-10-07",
              "publication_date_evidence": {**proof, "publication_date": "2026-10-07",
                                            "request_url": "https://cob.go.ke/reissued.pdf"}},
    )
    for doc, category in ((first, "Recurrent"), (second, "Development")):
        db_session.add(BudgetLine(
            entity_id=seed_entity.id, period_id=seed_fiscal_period.id, source_document_id=doc.id,
            category=category, allocated_amount=100, actual_spent=0, currency="KES", publishable=True,
        ))
    db_session.commit()
    result = source(client)
    assert result["last_updated"] == "2026-09-25"
    assert result["latest_accepted_edition"] is None


def test_bound_freshness_selects_receipt_fields_without_document_or_extraction_diagnostics(
    client, db_session, seed_country, seed_entity, seed_fiscal_period, tmp_path,
):
    _, receipt, _, evidence, refusal = acquired(tmp_path, label="Published on: 2026-09-25")
    assert refusal is None
    doc = document(db_session, seed_country, url=URL, meta={"sha256": receipt["digest"]})
    proof, refusal = bind_publication_date(db_session, doc, evidence, digest=receipt["digest"])
    assert refusal is None
    doc.meta = {
        **doc.meta, "publication_date": proof["publication_date"], "publication_date_evidence": proof,
        "last_extraction_attempt": {"proposal": DIAGNOSTIC},
    }
    extraction = db_session.get(Extraction, proof["extraction_id"])
    extraction.extracted_json = {**extraction.extracted_json, "retained_diagnostic": DIAGNOSTIC}
    db_session.add(BudgetLine(
        entity_id=seed_entity.id, period_id=seed_fiscal_period.id, source_document_id=doc.id,
        category="Total", allocated_amount=100, actual_spent=0, currency="KES", publishable=True,
    ))
    db_session.commit()
    with selected_payload(db_session, ("from source_documents", "from extractions")) as reads:
        result = source(client)
    assert result["last_updated"] == "2026-09-25"
    assert result["latest_accepted_edition"]["source_document_id"] == doc.id
    assert any("publication_date" in read["columns"] for read in reads)
    assert any("publication_receipt" in read["columns"] for read in reads)
    assert all(read["bytes"] < 4_096 for read in reads), reads
