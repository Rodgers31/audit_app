"""Registry and HTTP controls for the distinct statutory county allocation."""

from dataclasses import replace
from hashlib import md5, sha256

import pytest
from sqlalchemy import func, select

from models import DocumentStatus, Extraction, SourceDocument
from scripts import register_enacted_equitable_share as importer
from services import enacted_equitable_share as enacted
from tests.test_civic_figures import _framework_row

CIVIC_URL = "/api/v1/learn/civic-figures"
VERIFY_URL = "/api/v1/provenance/verify/extractions"
AMOUNT = 428_000_000_000


@pytest.fixture
def reviewed_files(tmp_path, monkeypatch):
    """Synthetic artifacts exercise the same digest gate without bundling the Acts."""
    paths = []
    schedules = []
    for schedule in enacted.SCHEDULES:
        payload = f"%PDF-1.7\nInert test file simulating Act No. {schedule.number}".encode()
        path = tmp_path / f"test-act-{schedule.number}.pdf"
        path.write_bytes(payload)
        paths.append(path)
        schedules.append(replace(
            schedule, size_bytes=len(payload), sha256=sha256(payload).hexdigest(),
            md5=md5(payload, usedforsecurity=False).hexdigest(),
        ))
    monkeypatch.setattr(importer, "SCHEDULES", tuple(schedules))
    monkeypatch.setattr(enacted, "SCHEDULES", tuple(schedules))
    return tuple(paths)


def civic_figures(client):
    response = client.get(CIVIC_URL)
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "success"
    return body["figures"]


def test_enacted_share_preserves_treasury_framework_and_verifies_exact_two_citations(
    client, db_session, seed_country, seed_source_doc, reviewed_files,
):
    fiscal = _framework_row("FY 2026/27", 495.5, 420.0)
    fiscal.source_document_id = seed_source_doc.id
    db_session.add(fiscal)
    assert importer.register_schedules(db_session, reviewed_files) == 2
    db_session.commit()

    figures = civic_figures(client)
    assert figures["equitable_share"]["value"] == 420_000_000_000
    assert figures["equitable_share"]["citation"]["column"] == "Approved"
    statutory = figures["enacted_equitable_share"]
    assert statutory["available"] is True
    assert statutory["value"] == AMOUNT
    assert statutory["unit"] == "kes"
    assert statutory["period"] == "FY 2026/27"
    assert statutory["basis"] == "enacted_national_allocation"
    assert statutory["as_of"] == "2026-06-19"
    assert statutory["citation"]["basis"] == "enacted_national_allocation"
    assert statutory["supporting_citation"]["basis"] == "enacted_county_distribution_printed_total"
    for field, physical_page, printed_page, locator in (
        ("citation", 5, 341, "Section 4 Schedule, line D"),
        ("supporting_citation", 9, 461, "First Schedule, column G, printed total"),
    ):
        receipt = statutory[field]
        assert (receipt["page"], receipt["printed_page"], receipt["locator"]) == (
            physical_page, printed_page, locator,
        )
        result = client.get(VERIFY_URL, params={
            "measure": "enacted_equitable_share", "record_id": receipt["extraction_id"], "year": 2026,
        }).json()
        assert result["verification_status"] == "publishable"
        assert result["source_url"] == f"{receipt['url']}#page={physical_page}"
        assert f"KES {AMOUNT:,}" in result["value"]

    other_period = client.get(VERIFY_URL, params={
        "measure": "enacted_equitable_share", "record_id": statutory["citation"]["extraction_id"],
        "year": 2027,
    }).json()
    assert other_period["verification_status"] == "unverified"
    assert other_period["value"] is None


@pytest.mark.parametrize("control", [
    "absent", "draft_bill", "different_year", "reported_receipt", "null",
    "changed_digest", "changed_value", "missing_corroboration", "archive", "wrong_page",
])
def test_unqualified_enacted_share_has_no_value(
    client, db_session, seed_country, reviewed_files, control,
):
    if control != "absent":
        importer.register_schedules(db_session, reviewed_files)
        document = db_session.scalar(select(SourceDocument).where(
            SourceDocument.url == enacted.DIVISION_ACT.url,
        ))
        primary = document.extractions[0]
        if control == "draft_bill":
            document.url = "https://www.parliament.go.ke/mediated-division-of-revenue-bill.pdf"
        elif control == "different_year":
            primary.extracted_json = dict(primary.extracted_json, period="FY 2027/28")
        elif control == "reported_receipt":
            primary.extracted_json = dict(primary.extracted_json, basis="reported_receipts")
        elif control == "null":
            primary.extracted_json = dict(primary.extracted_json, value=None)
        elif control == "changed_digest":
            document.meta = dict(document.meta, artifact_sha256="f" * 64)
        elif control == "changed_value":
            primary.extracted_json = dict(primary.extracted_json, value=AMOUNT + 1)
        elif control == "missing_corroboration":
            county = db_session.scalar(select(SourceDocument).where(
                SourceDocument.url == enacted.COUNTY_ACT.url,
            ))
            db_session.delete(county.extractions[0])
        elif control == "archive":
            document.status = DocumentStatus.ARCHIVED
        elif control == "wrong_page":
            primary.page_number = 4
        db_session.commit()

    statutory = civic_figures(client)["enacted_equitable_share"]
    assert statutory["available"] is False
    assert statutory["value"] is None
    assert statutory["citation"] is None
    assert statutory["supporting_citation"] is None


def test_registration_is_idempotent_and_refuses_conflicting_edition(
    db_session, seed_country, reviewed_files,
):
    assert importer.register_schedules(db_session, reviewed_files) == 2
    assert importer.register_schedules(db_session, reviewed_files) == 0
    assert db_session.scalar(select(func.count(Extraction.id))) == 2
    county = db_session.scalar(select(SourceDocument).where(
        SourceDocument.url == enacted.COUNTY_ACT.url,
    ))
    county.md5 = "a" * 32
    db_session.flush()
    with pytest.raises(ValueError, match="Act No. 22 conflicts"):
        importer.register_schedules(db_session, reviewed_files)
    assert county.md5 == "a" * 32
    assert db_session.scalar(select(func.count(Extraction.id))) == 2


def test_registration_checks_both_files_before_any_write(db_session, seed_country, reviewed_files):
    original = reviewed_files[1].read_bytes()
    reviewed_files[1].write_bytes(original[:-1] + b"x")
    with pytest.raises(ValueError, match="Act No. 22 does not match"):
        importer.register_schedules(db_session, reviewed_files)
    assert db_session.scalar(select(func.count(SourceDocument.id))) == 0
    assert db_session.scalar(select(func.count(Extraction.id))) == 0


def test_registration_preserves_a_preexisting_exact_document(
    db_session, seed_country, reviewed_files,
):
    importer.register_schedules(db_session, reviewed_files)
    document = db_session.scalar(select(SourceDocument).where(
        SourceDocument.url == enacted.COUNTY_ACT.url,
    ))
    db_session.delete(document.extractions[0])
    db_session.flush()
    assert importer.register_schedules(db_session, reviewed_files) == 1
    assert db_session.scalar(select(func.count(SourceDocument.id))) == 2
    assert db_session.scalar(select(func.count(Extraction.id))) == 2
