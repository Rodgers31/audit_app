"""Normal revenue collection, retained proof and public API on owned PostgreSQL."""
from contextlib import nullcontext
from copy import deepcopy
from datetime import datetime, timezone
from decimal import Decimal
import os

from fastapi.testclient import TestClient
import httpx
import pytest
from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

import main
from database import get_db
from models import Country, IngestionJob, IngestionStatus, RevenueBySource, SourceDocument
from seeding.config import SeedingSettings
from seeding.domains import revenue_by_source
from seeding.domains.revenue_by_source import fetcher
from seeding.types import DomainRunContext
from services.receipt_store import LocalReceiptStore
from test_b86_native_authority import HTML, KRA_URL


@pytest.fixture
def pg(monkeypatch):
    raw = os.environ.get("HEADLINE_REVENUE_TEST_PG")
    if not raw:
        pytest.skip("Requires the owned revenue replacement PostgreSQL fixture")
    url = make_url(raw)
    if (url.drivername, url.host, url.port, url.database, url.username) != (
        "postgresql+psycopg2", "127.0.0.1", 56386, "headline_revenue_test", "headline_revenue_fixture",
    ) or url.query:
        raise RuntimeError("Use only the owned public headline test database")
    engine = create_engine(url)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    with factory.begin() as db:
        assert db.scalar(text("SELECT current_database()")) == "headline_revenue_test"
        db.execute(text("TRUNCATE countries, revenue_by_source, ingestion_jobs RESTART IDENTITY CASCADE"))
        db.add(Country(iso_code="KEN", name="Kenya", currency="KES", timezone="Africa/Nairobi", default_locale="en"))
    monkeypatch.setenv("SEED_NATIVE_FINANCIAL_SOURCE_ADMISSION_ENABLED", "true")
    try:
        yield factory
    finally:
        engine.dispose()


def collect(factory, directory, monkeypatch, *, paye="560", transform=None, extra=b""):
    article = HTML.replace(b'560 Billion', f'{paye} Billion'.encode()).replace(
        b'</div>\n<div class="bottom-wrapper">',
        b'<p>Corporation Tax collected Kshs. 300 Billion.</p><p>Domestic VAT collected Kshs. 320 Billion.</p>'
        b'<p>Domestic Excise collection stood at Kshs. 70 Billion.</p><p>Customs collection stood at Kshs. 800 Billion.</p></div>\n<div class="bottom-wrapper">',
    ) + extra

    class Publisher:
        receipt_store = LocalReceiptStore(directory / "receipts")

        def get(self, url, **_):
            assert url == KRA_URL
            return httpx.Response(200, content=article, headers={"content-type": "text/html"},
                                  request=httpx.Request("GET", url))

    def publisher_payload(client, settings):
        release = fetcher._read_release(client, KRA_URL, None)
        monkeypatch.setattr(fetcher, "discover_kra_releases", lambda *args: ([release], release.fiscal_year, release.url))
        payload, status = fetcher._apply_kra_live([], client, settings)
        assert status.startswith("promoted"), status
        if transform:
            transform(payload)
        return payload

    monkeypatch.setattr(revenue_by_source, "create_http_client", lambda _: nullcontext(Publisher()))
    monkeypatch.setattr(fetcher, "fetch_revenue_payload", publisher_payload)
    with factory.begin() as db:
        job = IngestionJob(domain="revenue_by_source", status=IngestionStatus.RUNNING, dry_run=False,
                           started_at=datetime.now(timezone.utc),
                           errors=[], meta={"source_mode": "live"})
        db.add(job)
        db.flush()
        result = revenue_by_source.run(db, SeedingSettings(), DomainRunContext(None, False, job.id))
        job.status = IngestionStatus.COMPLETED_WITH_ERRORS if result.errors else IngestionStatus.COMPLETED
        job.finished_at = result.finished_at
    return result


def stored_paye(factory):
    with factory() as db:
        row = db.scalar(select(RevenueBySource).where(RevenueBySource.revenue_type == "PAYE"))
        source = db.get(SourceDocument, row.source_document_id)
        return (row.id, row.amount_billion_kes, deepcopy(row.meta), deepcopy(source.meta), row.publishable)


def public_paye(factory, monkeypatch):
    def owned_db():
        with factory() as db:
            yield db
    monkeypatch.setitem(main.app.dependency_overrides, get_db, owned_db)
    client = TestClient(main.app)
    response = client.get("/api/v1/budget/enhanced")
    assert response.status_code == 200
    return response.json()["revenue_by_source"][0]["sources"]


def candidate_cell(payload):
    return next(row for row in payload if row["revenue_type"] == "PAYE")


@pytest.mark.parametrize("proposed", [490, 670])
def test_missing_proof_holds_amount_in_either_direction(pg, tmp_path, monkeypatch, proposed):
    assert not collect(pg, tmp_path, monkeypatch).errors
    accepted = stored_paye(pg)
    assert accepted[1] == Decimal("560.00") and accepted[4] is True

    def unsupported(payload):
        cell = candidate_cell(payload)
        cell.pop("source_evidence")
        cell["amount_billion_kes"] = proposed

    candidate = collect(pg, tmp_path, monkeypatch, transform=unsupported, extra=b"<!-- moved edition -->")
    assert stored_paye(pg) == accepted
    assert candidate.errors and candidate.items_updated == candidate.items_created == 0
    assert candidate.metadata["withheld_replacements"] == [{
        "fiscal_year": "FY 2024/25", "revenue_type": "PAYE", "accepted_amount_billion_kes": "560.00",
        "candidate_amount_billion_kes": str(proposed), "reason": "candidate_receipt_missing",
    }]
    sources = public_paye(pg, monkeypatch)
    row = next(source for source in sources if source["revenue_type"] == "PAYE")
    assert row["amount"] == 560.0 and row["qualifications"]["amount_billion_kes"]["status"] == "verified"


@pytest.mark.parametrize("proposed", [490, 670])
def test_claimed_amount_disagreeing_with_bytes_rolls_back_entire_release(pg, tmp_path, monkeypatch, proposed):
    assert not collect(pg, tmp_path, monkeypatch).errors
    accepted = stored_paye(pg)

    def tampered(payload):
        candidate_cell(payload)["amount_billion_kes"] = proposed

    candidate = collect(pg, tmp_path, monkeypatch, transform=tampered, extra=b"<!-- changed source bytes -->")
    assert stored_paye(pg) == accepted
    assert candidate.errors and candidate.items_updated == candidate.items_created == 0
    assert candidate.metadata["withheld_replacements"][0]["reason"] == "candidate_cell_unverified"


@pytest.mark.parametrize("revised", ["550", "570"])
def test_real_publisher_adapter_replaces_a_verified_genuine_change(pg, tmp_path, monkeypatch, revised):
    assert not collect(pg, tmp_path, monkeypatch).errors
    accepted = stored_paye(pg)
    result = collect(pg, tmp_path, monkeypatch, paye=revised)
    after = stored_paye(pg)
    assert not result.errors and result.items_updated
    assert after[0] == accepted[0] and after[1] == Decimal(revised) and after[4] is True
    assert after[2]["source_evidence"][0]["receipt"]["digest"] != accepted[2]["source_evidence"][0]["receipt"]["digest"]
    sources = public_paye(pg, monkeypatch)
    row = next(source for source in sources if source["revenue_type"] == "PAYE")
    assert row["amount"] == float(revised) and row["qualifications"]["amount_billion_kes"]["status"] == "verified"


def test_same_amount_without_proof_retains_original_receipt(pg, tmp_path, monkeypatch):
    assert not collect(pg, tmp_path, monkeypatch).errors
    accepted = stored_paye(pg)

    def replay(payload):
        for row in payload:
            row.pop("source_evidence", None)

    result = collect(pg, tmp_path, monkeypatch, transform=replay)
    assert not result.errors and stored_paye(pg) == accepted


def test_verified_sibling_cannot_rebind_an_incomplete_release(pg, tmp_path, monkeypatch):
    assert not collect(pg, tmp_path, monkeypatch).errors
    accepted = stored_paye(pg)

    def incomplete(payload):
        next(row for row in payload if row["revenue_type"] == "VAT").pop("source_evidence")

    result = collect(pg, tmp_path, monkeypatch, paye="570", transform=incomplete)
    assert result.metadata["withheld_replacements"][0]["reason"] == "related_head_unverified"
    assert stored_paye(pg) == accepted


def test_same_period_different_publisher_edition_needs_separate_review(pg, tmp_path, monkeypatch):
    assert not collect(pg, tmp_path, monkeypatch).errors
    accepted = stored_paye(pg)

    def other_edition(payload):
        candidate_cell(payload)["source"]["version"] = "dashboard_bundle"

    result = collect(pg, tmp_path, monkeypatch, paye="570", transform=other_edition)
    assert result.metadata["withheld_replacements"][0]["reason"] == "incomparable_publisher_release"
    assert stored_paye(pg) == accepted


def test_same_source_version_does_not_allow_measure_relabeling(pg, tmp_path, monkeypatch):
    assert not collect(pg, tmp_path, monkeypatch).errors
    accepted = stored_paye(pg)

    def shifted_scope(payload):
        candidate_cell(payload)["measure"] = "PAYE plus withholding and agency collections"

    result = collect(pg, tmp_path, monkeypatch, paye="570", transform=shifted_scope)
    assert result.metadata["withheld_replacements"][0]["reason"] == "incomparable_publisher_release"
    assert stored_paye(pg) == accepted


def test_same_artifact_url_does_not_allow_publisher_relabeling(pg, tmp_path, monkeypatch):
    assert not collect(pg, tmp_path, monkeypatch).errors
    accepted = stored_paye(pg)

    def relabeled(payload):
        candidate_cell(payload)["publisher"] = "Other publisher"

    result = collect(pg, tmp_path, monkeypatch, paye="570", transform=relabeled)
    assert result.metadata["withheld_replacements"][0]["reason"] == "incomparable_publisher_release"
    assert stored_paye(pg) == accepted
