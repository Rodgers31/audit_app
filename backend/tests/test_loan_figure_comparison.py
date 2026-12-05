"""Exact figure entrypoint tests. Source envelopes are synthetic local fixtures."""
from datetime import datetime
from decimal import Decimal
from hashlib import sha256

import pytest

from models import DebtCategory, DocumentType, Entity, EntityType, Extraction, Loan, SourceDocument

CBK_TABLE = "Composition of Government Gross Domestic Debt"
CBK_TITLE = "CBK Statistical Bulletin"
TREASURY_TITLE = "Treasury Public Debt Bulletin"
CBK_COVERAGE = "kenya_national_domestic_treasury_bonds"
LENDER = "Domestic Treasury Bonds"
DECEMBER = "2025-12"
JUNE = "2026-06"


def add_observation(db, loan, *, period=JUNE, raw="6021154.1", bureau="cbk",
                    document_id, verified=True, locator_change=None, edition_digest=None):
    cbk = bureau == "cbk"
    publisher = "Central Bank of Kenya" if cbk else "National Treasury"
    document = db.get(SourceDocument, document_id)
    if document is None:
        url = (f"https://www.centralbank.go.ke/uploads/statistical_bulletin/{document_id}_Statistical Bulletin.pdf"
               if cbk else f"https://pdmo.treasury.go.ke/publications/{document_id}/download")
        document = SourceDocument(id=document_id, country_id=loan.entity.country_id,
            publisher=publisher, title=CBK_TITLE if cbk else TREASURY_TITLE,
            url=url, fetch_date=datetime(2026, 7, 1), doc_type=DocumentType.REPORT)
        db.add(document)
        db.flush()
    identity = {
        "measure": "outstanding", "entity_id": loan.entity_id, "geography": "KEN",
        "period": period, "unit": "KES", "basis": "actual",
        "dimensions": {"lender": LENDER, "debt_category": "domestic_bonds"},
    }
    locator = {"page": 57 if cbk else 2, "table": CBK_TABLE if cbk else "4. Domestic Debt",
               "cell": f"{period} / column 2: {LENDER}" if cbk else f"{period} / Treasury Bonds"}
    raw_unit, factor = ("million_KES", "1000000") if cbk else ("billion_KES", "1000000000")
    transformation = {"operation": "multiply", "factor": factor}
    normalized = str(Decimal(raw) * Decimal(factor))
    digest = edition_digest or sha256(document.url.encode()).hexdigest()
    stored_observation = {"identity": {**identity, "entity_id": None}, "locator": dict(locator),
                          "raw_value": raw, "raw_unit": raw_unit, "transformation": transformation}
    receipt = {
        "source_kind": "pdf", "status": 200, "content_type": "application/pdf",
        "request_url": document.url.replace(" ", "%20"), "response_url": document.url.replace(" ", "%20"),
        "parser_version": "cbk-debt-bulletin-v1" if cbk else "treasury-domestic-debt-bulletin-v1",
        "digest": digest, "acquired_at": "2026-07-02T10:30:01+00:00",
        "byte_size": 100, "storage_key": digest,
        "byte_check": {"status": "matched", "sha256": digest, "checked_at": "2026-07-02T10:30:02+00:00"},
        "observations": [stored_observation],
    }
    if not verified:
        receipt["byte_check"]["status"] = "missing"
    extraction = Extraction(source_document_id=document_id, extractor="pdf-receipt-v1",
                            extracted_json={"response_receipt": receipt})
    db.add(extraction)
    db.flush()
    if locator_change:
        locator.update(locator_change)
    evidence = {
        "version": 1, "source_kind": "pdf", "identity": identity, "value": normalized, "unit": "KES",
        "raw_value": raw, "raw_unit": raw_unit, "locator": locator,
        "receipt": {"extraction_id": extraction.id, "digest": digest, "source_document_id": document_id},
        "transformation": transformation,
        "checks": dict.fromkeys(("identity", "value", "transport", "bytes", "locator"), True),
        "reconciliation": {"status": "matched"},
    }
    loan.provenance = [*(loan.provenance or []), {"measurement_period": period, "source_evidence": [evidence]}]
    return evidence


@pytest.fixture
def register(db_session, seed_country, seed_source_doc, monkeypatch):
    from routers import data_provenance

    monkeypatch.setattr(data_provenance, "DATABASE_AVAILABLE", True)
    nation = Entity(country_id=seed_country.id, type=EntityType.NATIONAL,
                    canonical_name="Synthetic national government", slug="comparison-nation")
    db_session.add(nation)
    db_session.flush()
    loan = Loan(entity=nation, lender=LENDER, debt_category=DebtCategory.DOMESTIC_BONDS,
                outstanding=Decimal("6021154100000.00"), principal=100,
                currency="KES", issue_date=datetime(2022, 1, 1), source_document_id=seed_source_doc.id)
    db_session.add(loan)
    db_session.flush()
    return loan


def verify(client, loan):
    body = client.get("/api/v1/provenance/verify/loans", params={"record_id": loan.id})
    assert body.status_code == 200, body.text
    return body.json()


def test_separate_months_and_duplicate_acquisitions_keep_one_observation_each(client, db_session, register):
    add_observation(db_session, register, period=DECEMBER, raw="5578982.4", document_id=31)
    add_observation(db_session, register, document_id=32)
    add_observation(db_session, register, document_id=32)
    register.source_document_id = 32
    db_session.commit()
    response = verify(client, register)
    history = response["loan_evidence"]
    assert [o["qualification"]["identity"]["period"] for o in history["observations"]] == [DECEMBER, JUNE]
    assert history["selected_observation"] == 1
    assert history["selection_reason"] == "matches_stored_balance_and_document"
    assert history["comparison"]["status"] == "unavailable"
    assert history["comparison"]["difference_kes"] is None
    assert response["qualifications"]["outstanding"]["status"] == "verified"


def test_publisher_alias_of_one_pdf_keeps_the_independent_pair(client, db_session, register):
    original = add_observation(db_session, register, document_id=32)
    add_observation(db_session, register, document_id=34, edition_digest=original["receipt"]["digest"])
    add_observation(db_session, register, raw="6021.15", bureau="treasury", document_id=33)
    register.source_document_id = 34
    db_session.commit()
    history = verify(client, register)["loan_evidence"]
    assert len(history["observations"]) == 2
    selected = history["observations"][history["selected_observation"]]
    assert selected["qualification"]["source_document_id"] == 34
    assert history["comparison"]["status"] == "agreement"


@pytest.mark.parametrize("alternate,expected,difference,precision", [
    ("6021.15", "agreement", None, 10_000_000),
    ("6021.1542", "difference", Decimal("100000"), 100_000),
    ("6020.20", "difference", Decimal("950000000"), 10_000_000),
    ("0.00", "difference", Decimal("6021150000000"), 10_000_000),
])
def test_compare_independent_sources_at_published_precision(client, db_session, register, alternate, expected, difference, precision):
    add_observation(db_session, register, document_id=32)
    add_observation(db_session, register, raw=alternate, bureau="treasury", document_id=33)
    register.source_document_id = 32
    db_session.commit()
    history = verify(client, register)["loan_evidence"]
    assert history["selection_reason"] == "matches_stored_balance_and_document"
    assert [o["coverage"] for o in history["observations"]] == [CBK_COVERAGE] * 2
    compared = history["comparison"]
    assert compared["status"] == expected
    assert compared["observation_indices"] == [0, 1]
    assert Decimal(compared["precision_kes"]) == precision
    assert (Decimal(compared["difference_kes"]) if compared["difference_kes"] is not None else None) == difference


@pytest.mark.parametrize("fault", ["unverified", "wrong_cell", "different_period", "same_bytes"])
def test_incompatible_pair_and_stored_balance_mismatch_withhold_difference(client, db_session, register, fault):
    add_observation(db_session, register, document_id=32)
    other = add_observation(db_session, register, raw="6020.20", bureau="treasury", document_id=33,
                    period=DECEMBER if fault == "different_period" else JUNE,
                    verified=fault != "unverified",
                    locator_change={"cell": "wrong measure"} if fault == "wrong_cell" else None)
    if fault == "same_bytes":
        primary = register.provenance[0]["source_evidence"][0]["receipt"]["digest"]
        other["receipt"]["digest"] = primary
        extraction = db_session.get(Extraction, other["receipt"]["extraction_id"])
        receipt = extraction.extracted_json["response_receipt"]
        extraction.extracted_json = {"response_receipt": {**receipt, "digest": primary,
            "byte_check": {**receipt["byte_check"], "sha256": primary}}}
    register.source_document_id = 32
    register.outstanding = Decimal("4564000000000.00")
    db_session.commit()
    response = verify(client, register)
    history = response["loan_evidence"]
    assert history["selected_observation"] is None
    assert response["qualifications"]["outstanding"]["status"] != "verified"
    assert history["comparison"]["status"] == "unavailable"
    assert history["comparison"]["difference_kes"] is None
