"""Reviewed amounts are an additive projection of the published OAG cases."""

from datetime import datetime, timezone
from decimal import Decimal
from uuid import uuid4

import pytest
from sqlalchemy import update

from models import Audit, DocumentType, Extraction, Severity
from services.audit_derived import derive_unaccounted_cases
from services.reviewed_questioned_amounts import (
    _published_evidence, _qualified_quote, _sitting_allowance_subtotal,
    attach_reviewed_questioned_amounts, review_events,
)

TITLE = "Unaccounted synthetic expenditure"
ACCOUNT_LINE = "The account line reflects Kshs. 2,635,125,855."
QUESTIONED = "Kshs. 25,000.25 was unsupported."
TEXT = f"{TITLE} {ACCOUNT_LINE} {QUESTIONED}"
NOW = datetime(2026, 11, 15, 18, 2, tzinfo=timezone.utc)


@pytest.mark.parametrize(("decision", "quote", "amount", "expected"), [
    ("reviewed", QUESTIONED, Decimal("25000.25"), True),
    ("reviewed", ACCOUNT_LINE, Decimal("2635125855"), False),
    ("reviewed", f"{ACCOUNT_LINE} {QUESTIONED}", Decimal("2635125855"), False),
    ("reviewed", QUESTIONED, Decimal("2635125855"), False),
    ("withheld", f"{ACCOUNT_LINE} {QUESTIONED}", None, True),
    ("withheld", QUESTIONED, Decimal("25000.25"), False),
    ("withheld", "Words absent from the edition.", None, False),
    ("not_stated", QUESTIONED, None, False),
    ("not_stated", "The supply records were not provided.", None, True),
])
def test_literal_quote_is_required(decision, quote, amount, expected):
    text = f"{TEXT} The supply records were not provided."
    assert _qualified_quote(decision, quote, amount, text) == expected


def test_subtotal_requires_both_distinct_approved_report_locators():
    wajir = ((38, 39), 3433, Decimal("17772841.00"))
    kakamega = ((176, 176), 3749, Decimal("22792000.00"))
    assert _sitting_allowance_subtotal([wajir, kakamega], 36) == {
        "currency": "KES", "total": "40564841.00", "reviewed_count": 2, "finding_count": 36,
        "subtotal_basis": "county_assembly_sitting_allowances_fy2020_21",
        "subtotal_finding_ids": [3433, 3749],
    }
    for partial in ([], [wajir], [wajir, wajir], [wajir, ((176, 177), 3749, kakamega[2])]):
        summary = _sitting_allowance_subtotal(partial, 36)
        assert summary["total"] is None
        assert summary["subtotal_finding_ids"] == []


@pytest.fixture()
def published_case(db_session, seed_entity, seed_source_doc, seed_fiscal_period):
    seed_source_doc.publisher = "Office of the Auditor-General"
    seed_source_doc.title = "County Assemblies Vol. 1"
    seed_source_doc.url = "https://www.oagkenya.go.ke/synthetic-report.pdf"
    seed_source_doc.doc_type = DocumentType.AUDIT
    seed_source_doc.md5 = "a" * 32
    citation = Extraction(
        source_document_id=seed_source_doc.id,
        extractor="oag_county_volume",
        page_number=1,
        extracted_json={
            "title": TITLE, "finding_text": TEXT,
            "entity_name": "County Assembly of Nairobi", "pdf_page": 1,
        },
    )
    db_session.add(citation)
    db_session.flush()
    row = Audit(
        entity_id=seed_entity.id, period_id=seed_fiscal_period.id,
        finding_text=TEXT, severity=Severity.WARNING, amount=Decimal("2635125855.00"),
        source_document_id=seed_source_doc.id, extraction_id=citation.id, page_ref="p.1",
    )
    db_session.add(row)
    db_session.commit()
    return row


def test_old_schema_leaves_legacy_projection_untouched(db_session, published_case):
    cases = derive_unaccounted_cases(db_session)["cases"]
    before = [case.copy() for case in cases]
    assert len(before) == 1
    assert attach_reviewed_questioned_amounts(db_session, cases) is None
    assert cases == before


@pytest.fixture()
def private_ledger(db_session):
    conn = db_session.connection()
    if review_events.schema not in {row[1] for row in conn.exec_driver_sql("PRAGMA database_list")}:
        conn.exec_driver_sql("ATTACH DATABASE ':memory:' AS auditgava_private")
    review_events.create(conn)
    yield conn
    review_events.drop(conn)


def test_reviewed_projection_tracks_exact_evidence_and_withdrawal(db_session, published_case, private_ledger):
    conn = private_ledger
    cases = derive_unaccounted_cases(db_session)["cases"]
    finding_id = published_case.id
    item = _published_evidence(db_session, cases)[finding_id]
    reviewer = uuid4()
    event = {
        "id": 1, "finding_id": finding_id, "finding_identity": item.identity,
        "document_sha256": "b" * 64, "reviewed_by": reviewer,
        "decision": "reviewed", "amount_kes": Decimal("25000.25"),
        "source_quote": QUESTIONED, "quote_pdf_page": 2, "recorded_at": NOW,
    }
    db_session.execute(review_events.insert().values(**event))
    page = attach_reviewed_questioned_amounts(db_session, cases)
    assert page == {
        "currency": "KES", "total": None, "reviewed_count": 0, "finding_count": 1,
        "subtotal_basis": None, "subtotal_finding_ids": [],
    }
    assert cases[0]["amount_questioned"] == "25000.25"
    assert cases[0]["amount_questioned_source_quote"] == QUESTIONED
    assert cases[0]["amount_questioned_source_page"] == 2
    assert cases[0]["amount_questioned_reviewed_at"].startswith("2026-11-15T18:02:00")
    assert str(reviewer) not in str(cases)

    db_session.execute(update(Audit).where(Audit.id == finding_id).values(page_ref="p.2"))
    changed = derive_unaccounted_cases(db_session)["cases"]
    assert attach_reviewed_questioned_amounts(db_session, changed)["total"] is None
    assert changed[0]["amount_questioned_status"] == "withheld"
    db_session.execute(update(Audit).where(Audit.id == finding_id).values(page_ref="p.1"))

    # Old ledgers and reviews remain readable without a continuation column.
    conn.exec_driver_sql("ALTER TABLE auditgava_private.audit_questioned_amount_reviews DROP COLUMN quote_pdf_page")
    legacy_cases = derive_unaccounted_cases(db_session)["cases"]
    assert attach_reviewed_questioned_amounts(db_session, legacy_cases)["total"] is None
    assert legacy_cases[0]["amount_questioned"] == "25000.25"
    assert legacy_cases[0]["amount_questioned_source_page"] is None

    withdrawn = {**event, "id": 2, "decision": "withdrawn", "amount_kes": None, "source_quote": None}
    del withdrawn["quote_pdf_page"]
    db_session.execute(review_events.insert().values(**withdrawn))
    cases = derive_unaccounted_cases(db_session)["cases"]
    assert attach_reviewed_questioned_amounts(db_session, cases)["reviewed_count"] == 0
    assert cases[0]["amount_questioned_status"] == "withheld"
    assert cases[0]["amount_questioned_source_quote"] is None


def test_cited_withheld_quote_contributes_no_amount(db_session, published_case, private_ledger):
    cases = derive_unaccounted_cases(db_session)["cases"]
    finding_id = published_case.id
    item = _published_evidence(db_session, cases)[finding_id]
    quote = f"{ACCOUNT_LINE} {QUESTIONED}"
    db_session.execute(review_events.insert().values(
        id=1, finding_id=finding_id, finding_identity=item.identity, document_sha256="b" * 64,
        reviewed_by=uuid4(), decision="withheld", amount_kes=None, source_quote=quote,
        quote_pdf_page=2, recorded_at=NOW,
    ))
    assert attach_reviewed_questioned_amounts(db_session, cases) == {
        "currency": "KES", "total": None, "reviewed_count": 0, "finding_count": 1,
        "subtotal_basis": None, "subtotal_finding_ids": [],
    }
    assert cases[0]["amount_questioned_status"] == "withheld"
    assert cases[0]["amount_questioned"] is None
    assert cases[0]["amount_questioned_source_quote"] == quote
    assert cases[0]["amount_questioned_source_page"] == 2


def test_exact_quote_can_be_on_the_next_page_of_the_same_finding(tmp_path):
    import hashlib

    import pypdfium2

    from services.reviewed_questioned_amounts import Evidence, _check_pdf
    from tests.county_borrowing_fixture import pdf_bytes

    pdf_path = tmp_path / "report.pdf"
    with pypdfium2.PdfDocument.new() as document:
        for lines in ([TITLE, ACCOUNT_LINE, "80"], [QUESTIONED, "Next numbered finding", "81"]):
            with pypdfium2.PdfDocument(pdf_bytes(lines)) as page:
                document.import_pages(page)
        document.save(pdf_path)
    data = pdf_path.read_bytes()
    md5 = hashlib.md5(data, usedforsecurity=False).hexdigest()
    sha256 = hashlib.sha256(data).hexdigest()
    item = Evidence("a" * 64, md5, 1, TEXT)
    _check_pdf(pdf_path, sha256, item, QUESTIONED, quote_pdf_page=2)

    with pytest.raises(ValueError, match="same finding"):
        neighbor = Evidence(item.identity, md5, 1, f"{TITLE} {ACCOUNT_LINE}")
        _check_pdf(pdf_path, sha256, neighbor, QUESTIONED, quote_pdf_page=2)
    with pytest.raises(ValueError, match="the next physical page"):
        _check_pdf(pdf_path, sha256, item, QUESTIONED, quote_pdf_page=3)
    with pytest.raises(ValueError, match="differs"):
        _check_pdf(pdf_path, "c" * 64, item, QUESTIONED, quote_pdf_page=2)
