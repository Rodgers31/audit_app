"""Replay exact retained publisher bytes through the job and public stock routes."""

from copy import deepcopy
from hashlib import sha256
import os
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from models import (
    Country,
    Entity,
    EntityType,
    Extraction,
    IngestionJob,
    IngestionStatus,
)
from models import Loan, SourceDocument
from seeding import freshness
from seeding.cob_cbirr import LISTING_URL
from seeding.config import SeedingSettings
from seeding.domains import pending_bills
from seeding.http_client import SeedingHttpClient
from seeding.native_report_authority import KEY
from seeding.types import DomainRunContext
from services.receipt_store import LocalReceiptStore
from test_pending_bills_aging_persistence import populate_counties
from test_pending_bills_aging_postgres import pg_engine  # noqa: F401

COB_POST = "https://cob.go.ke/download/county-governments-budget-implementation-review-report-for-the-financial-year-2025-26/"
COB_PDF = COB_POST + "?wpdmdl=16482"
BROP_LISTING = "https://www.treasury.go.ke/budget-review-and-outlook-paper/"
BROP_PDF = (
    "https://www.treasury.go.ke/sites/default/files/BROP%20-%20Budget%20Review%20Outlook%20Paper/"
    "2026%20Budget%20Review%20and%20Outlook%20Paper....pdf"
)
COB_DIGEST = "919930622bc9fbc0c0b5cdcb566219e4f1432e7c9a3329dfd5bb23616cd33c20"
COB_REVIEWED_CATALOGUE_CAPTURES = {
    (
        "d594195c2cdfc01db3c6ab3fa77e0d9ef4a5722ea1fb07b3e1d369a664707817",
        "1b3e19d9e38a05d5808962620cafd1c7a786610ac7f20a7a0f40770684eb2f73",
    ),
    # The retained September 26 download-link excerpt and the December 6 post.
    (
        "fd1b1aa168cc7459a8f32e58e4410713fda4bab3b0b4ee1434c8d298c5b75812",
        "73dda41da739790a4c397c9719b7c8c72008497b15cb9190f1afa06483e01fe6",
    ),
}


def _reviewed_cob_catalogue_pair(directory):
    listing = (directory / "cob-listing.html").read_bytes()
    post = (directory / "cob-fy26-wrapper.html").read_bytes()
    digests = (sha256(listing).hexdigest(), sha256(post).hexdigest())
    assert digests in COB_REVIEWED_CATALOGUE_CAPTURES, "Unreviewed CoB catalogue/post capture pair"
    return {LISTING_URL: listing, COB_POST: post}


def _receipt_body(directory, name, expected_digest):
    body = (directory / name).read_bytes()
    assert sha256(body).hexdigest() == expected_digest, name
    return body


def _run_job(engine, settings):
    freshness.reset("pending_bills")
    with Session(engine) as db:
        job = IngestionJob(
            domain="pending_bills", status=IngestionStatus.RUNNING, dry_run=False
        )
        db.add(job)
        db.flush()
        result = pending_bills.run(db, settings, DomainRunContext(None, False, job.id))
        job.status = (
            IngestionStatus.COMPLETED_WITH_ERRORS
            if result.errors
            else IngestionStatus.COMPLETED
        )
        job.finished_at = result.finished_at
        db.commit()
    return result


def _committed_counties(engine):
    with Session(engine) as db:
        source = db.scalar(select(SourceDocument).where(SourceDocument.url == COB_PDF))
        binding = source.meta[KEY]["pending_bills"]
        receipt = db.get(Extraction, binding["extraction_id"]).extracted_json[
            "response_receipt"
        ]
        assert receipt["digest"] == COB_DIGEST
        assert receipt["observations"][0]["published_on"] == "2026-09-25"
        rows = [
            (row.id, row.outstanding, row.provenance)
            for row in db.scalars(
                select(Loan)
                .where(Loan.source_document_id == source.id)
                .order_by(Loan.id)
            )
        ]
        assert len(rows) == 46
        for _, _, provenance in rows:
            [evidence] = provenance["source_evidence"]
            assert evidence["receipt"]["digest"] == COB_DIGEST
            assert evidence["locator"]["table"] == "Table 2.10"
            assert evidence["reconciliation"]["status"] == "matched"
        return source.id, binding, rows


def _stock_facts(snapshot):
    # Reacquisition appends receipts and refreshes job timestamps. Compare the
    # persistent row identities, amounts, cohort and source cell facts.
    source_id, _, rows = deepcopy(snapshot)
    for _, _, provenance in rows:
        provenance.pop("extracted_at")
        provenance.pop("ingestion_job_id")
        provenance["source_evidence"][0]["receipt"].pop("extraction_id")
    return source_id, rows


def test_exact_2026_stock_keeps_nandi_absent_on_replay_and_source_failure(
    pg_engine, tmp_path, monkeypatch
):
    fixture_directory = os.environ.get("PENDING_BILLS_848_ARTIFACT_DIR")
    if not fixture_directory:
        pytest.skip(
            "Requires the retained June 2026 source artifacts described in #848"
        )
    directory = Path(fixture_directory)
    bodies = {
        **_reviewed_cob_catalogue_pair(directory),
        COB_PDF: _receipt_body(directory, "16482.pdf", COB_DIGEST),
        BROP_LISTING: _receipt_body(
            directory,
            "treasury-brop-listing.html",
            "2ae3ba328683260f65ceb9466eba9c6c7529f53ac710283a24298d8adfa89e2c",
        ),
        BROP_PDF: _receipt_body(
            directory,
            "brop-2026.pdf",
            "39c2e290ecdb6be0d8768344514711a5b0c6a350f0416ed81e529cded60def24",
        ),
    }
    action_plan = _receipt_body(
        directory,
        "nandi-action-plan-2025.pdf",
        "1785f21158fcea111d78e13ca8937159eac92472fb9badcaccc4e1543fb37223",
    )

    def publisher(request):
        body = bodies[str(request.url)]
        if body is None:
            return httpx.Response(503)
        media_type = "application/pdf" if body.startswith(b"%PDF-") else "text/html"
        return httpx.Response(
            200,
            headers={"content-type": media_type, "content-length": str(len(body))},
            content=b"" if request.method == "HEAD" else body,
        )

    def create_client(settings):
        return SeedingHttpClient(
            settings,
            client=httpx.Client(transport=httpx.MockTransport(publisher)),
            receipt_store=LocalReceiptStore(settings.cache_path / "receipts"),
        )

    monkeypatch.setattr(pending_bills, "create_http_client", create_client)
    monkeypatch.setattr("seeding.cob_cbirr._FINGERPRINTS", {})
    for flag in (
        "SEED_NATIVE_FINANCIAL_SOURCE_ADMISSION_ENABLED",
        "SEED_PENDING_BILLS_AGING_ENABLED",
        "SEED_PENDING_BILLS_ASSEMBLY_AGING_ENABLED",
    ):
        monkeypatch.setenv(flag, "false")

    with Session(pg_engine) as db:
        country_id = db.scalar(select(Country.id))
        populate_counties(db, country_id)
        db.add(
            Entity(
                country_id=country_id,
                type=EntityType.NATIONAL,
                canonical_name="National Government",
                slug="national",
            )
        )
        db.commit()

    def execute(attempt):
        return _run_job(
            pg_engine,
            SeedingSettings(
                cache_path=tmp_path / attempt,
                storage_path=tmp_path / attempt,
                max_retries=1,
                live_pdf_fetch_enabled=True,
                parse_cache_enabled=False,
                counties_budget_cob_reports_url=LISTING_URL,
                treasury_brop_page_url=BROP_LISTING,
                treasury_brop_url=BROP_PDF,
            ),
        )

    first = execute("first")
    assert first.errors == []
    assert (first.items_processed, first.items_created) == (48, 48)
    baseline = _committed_counties(pg_engine)
    replay = execute("replay")
    assert replay.errors == []
    assert (replay.items_processed, replay.items_created) == (48, 0)
    replayed = _committed_counties(pg_engine)
    assert _stock_facts(replayed) == _stock_facts(baseline)

    # A wrong body behind the same selected URL must not become the current stock.
    for name, body in (("wrong-source", action_plan), ("unavailable", None)):
        bodies[COB_PDF] = body
        result = execute(name)
        assert result.items_processed == 2
        assert (
            len(result.errors) == 1
            and "County pending bills not read" in result.errors[0]
        )
        assert not result.metadata["refresh_completion"]["complete"]
        assert _committed_counties(pg_engine) == replayed

    import main
    from database import get_db

    def owned_db():
        with Session(pg_engine) as db:
            yield db

    monkeypatch.setitem(main.app.dependency_overrides, get_db, owned_db)
    with TestClient(main.app) as client:
        response = client.get("/api/v1/pending-bills/summary")
        county = client.get("/api/v1/pending-bills/counties/nandi")
    assert response.status_code == 200
    result = response.json()
    assert result["county_as_at"] == "2026-06-30"
    assert result["coverage"]["missing_counties"] == ["Nandi"]
    assert result["coverage"]["county_count"] == 46
    assert result["coverage"]["national_complete"]
    assert result["reported_county_sum"] == 172_526_690_000
    assert result["total_pending_amount"] is None
    assert result["total_absent_reason"] == "incomplete_county_publication"
    assert county.status_code == 200
    assert county.json()["total_pending"] is None
    assert county.json()["selection"]["absent_reason"] == "not_reported_at_latest_date"
