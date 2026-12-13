"""Opt-in native stock replacement rehearsal with four exact publisher PDFs."""
from contextlib import nullcontext
from copy import deepcopy
from decimal import Decimal
from hashlib import sha256
import os
from pathlib import Path
import re

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from models import Country, DocumentStatus, Entity, EntityType, Extraction, IngestionJob, IngestionStatus, Loan, SourceDocument
from seeding import freshness
from seeding.cob_cbirr import LISTING_URL, download_cbirr
from seeding.config import SeedingSettings
from seeding.domains import pending_bills
from seeding.http_client import SeedingHttpClient
from seeding.storage import SimpleHTTPCache
from seeding.types import DomainRunContext
from services.receipt_store import LocalReceiptStore
from test_pending_bills_aging_persistence import populate_counties
from test_pending_bills_aging_postgres import pg_engine  # noqa: F401


COB_2026_POST = "https://cob.go.ke/download/county-governments-budget-implementation-review-report-for-the-financial-year-2025-26/"
COB_2025_POST = "https://cob.go.ke/download/county-governments-budget-implementation-review-report-fy-2024-25/"
COB_2026 = COB_2026_POST + "?wpdmdl=16482"
COB_2025 = COB_2025_POST + "?wpdmdl=16263"
BROP_LISTING = "https://www.treasury.go.ke/budget-review-and-outlook-paper/"
BROP_2026 = (
    "https://www.treasury.go.ke/sites/default/files/BROP%20-%20Budget%20Review%20Outlook%20Paper/"
    "2026%20Budget%20Review%20and%20Outlook%20Paper....pdf"
)
BROP_2025 = "https://www.treasury.go.ke/sites/default/files/2025-Budget-Review-and-Outlook-Paper-1.pdf"
BROP_2026_DIGEST = "39c2e290ecdb6be0d8768344514711a5b0c6a350f0416ed81e529cded60def24"
BROP_2025_DIGEST = "e0479eca5a318aa97d6daf11672880433b7d6a4686a09fa3d4895e09d93cf1f4"
COB_2026_DIGEST = "919930622bc9fbc0c0b5cdcb566219e4f1432e7c9a3329dfd5bb23616cd33c20"
COB_2025_DIGEST = "825edf1e1a347016a61477002471761e5f826e540ac153d74764087bb920b213"


def _native_settings(cache_path, *, parse_cache_enabled=False):
    return SeedingSettings(cache_path=cache_path, storage_path=cache_path,
        max_retries=1, live_pdf_fetch_enabled=True, parse_cache_enabled=parse_cache_enabled,
        counties_budget_cob_reports_url=LISTING_URL, treasury_brop_page_url=BROP_LISTING, treasury_brop_url=BROP_2026)


@pytest.fixture
def native_payables(pg_engine, monkeypatch, tmp_path):
    location = os.environ.get("PENDING_BILLS_848_ARTIFACT_DIR")
    if not location:
        pytest.skip("Set PENDING_BILLS_848_ARTIFACT_DIR to the exact retained publisher editions")
    root = Path(location)
    bodies = {}
    for url, file, digest in (
        (COB_2026, "16482.pdf", COB_2026_DIGEST),
        (COB_2025, "cob-annual-2025.pdf", COB_2025_DIGEST),
        (BROP_2026, "brop-2026.pdf", BROP_2026_DIGEST),
        (BROP_2025, "brop-2025.pdf", BROP_2025_DIGEST),
        (COB_2026_POST, "cob-fy26-wrapper.html", None),
        (COB_2025_POST, "cob-annual-2025-post.html", None),
        (BROP_LISTING, "treasury-brop-listing.html", None),
        (LISTING_URL, "cob-listing.html", None),
    ):
        bodies[url] = (root / file).read_bytes()
        if digest:
            assert sha256(bodies[url]).hexdigest() == digest

    def publisher(request):
        body = bodies[str(request.url)]
        if body is None:
            return httpx.Response(503)
        media_type = "application/pdf" if body.startswith(b"%PDF-") else "text/html"
        return httpx.Response(200, headers={"content-type": media_type, "content-length": str(len(body))},
                              content=b"" if request.method == "HEAD" else body)

    def client(settings):
        return SeedingHttpClient(settings, client=httpx.Client(transport=httpx.MockTransport(publisher)),
                                 cache=SimpleHTTPCache(settings.cache_path, settings.cache_ttl_seconds)
                                 if settings.http_cache_enabled else None,
                                 receipt_store=LocalReceiptStore(settings.cache_path / "receipts"))

    monkeypatch.setattr(pending_bills, "create_http_client", client)
    monkeypatch.setattr("seeding.cob_cbirr._FINGERPRINTS", {})
    for flag in ("SEED_NATIVE_FINANCIAL_SOURCE_ADMISSION_ENABLED", "SEED_PENDING_BILLS_AGING_ENABLED",
                 "SEED_PENDING_BILLS_ASSEMBLY_AGING_ENABLED"):
        monkeypatch.setenv(flag, "false")

    with Session(pg_engine) as db:
        country = db.scalar(select(Country.id))
        populate_counties(db, country)
        db.add(Entity(country_id=country, type=EntityType.NATIONAL, canonical_name="National Government", slug="national"))
        db.commit()

    def execute(attempt, *, commit=True, session=None, dry_run=False, parse_cache_enabled=False):
        freshness.reset("pending_bills")
        settings = _native_settings(tmp_path / attempt, parse_cache_enabled=parse_cache_enabled)
        with (nullcontext(session) if session is not None else Session(pg_engine)) as db:
            job = IngestionJob(domain="pending_bills", status=IngestionStatus.RUNNING, dry_run=dry_run)
            db.add(job)
            db.flush()
            result = pending_bills.run(db, settings, DomainRunContext(None, dry_run, job.id))
            if commit:
                job.status = IngestionStatus.COMPLETED_WITH_ERRORS if result.errors else IngestionStatus.COMPLETED
                job.finished_at = result.finished_at
                db.commit()
            return result

    def snapshot():
        with Session(pg_engine) as db:
            return {
                r.id: (r.entity.canonical_name, r.outstanding, r.source_document_id, deepcopy(r.provenance))
                for r in db.scalars(select(Loan).order_by(Loan.id))
            }

    return bodies, execute, snapshot


def test_native_pending_bills_uses_source_receipts_on_warm_caches(native_payables, pg_engine, tmp_path, caplog):
    _, execute, snapshot = native_payables
    attempt = "warm-caches"
    first = execute(attempt, parse_cache_enabled=True)
    assert first.errors == [] and first.items_created == 48
    accepted = snapshot()

    # A standalone preview can use normalized entries, even if the PDF was
    # freshly downloaded. Such a cache hit does not grant writer authority.
    preview_settings = _native_settings(tmp_path / attempt, parse_cache_enabled=True).model_copy(
        update={"pdf_cache_ttl_seconds": 0}
    )
    with caplog.at_level("INFO", logger="seeding.parse_cache"):
        with pending_bills.create_http_client(preview_settings) as client:
            pending_bills.fetcher.fetch_county_payables_payload(client, preview_settings)
            cached = pending_bills.fetcher.fetch_county_payables_payload(client, preview_settings)
    assert any("cob_cbirr_year_end_payables parse cache HIT" in record.message for record in caplog.records)
    with Session(pg_engine) as db:
        with pytest.raises(ValueError, match="native PDF cell evidence|intact PDF manifest"):
            pending_bills.writer.write_pending_bills(
                db, pending_bills.parser.parse_pending_bills_payload(cached),
                source_url=cached["source_url"], source_title=cached["source_title"],
                publication=cached["publication"], publisher=cached["publisher"],
                county_table=cached["county_table"], require_native_stock=True,
            )
        db.commit()
    assert snapshot() == accepted

    def publication_rows():
        with Session(pg_engine) as db:
            return [list(db.execute(select(model.__table__).order_by(model.id)).mappings())
                    for model in (Loan, SourceDocument, Extraction)]

    before_preview_run = publication_rows()
    caplog.clear()
    with caplog.at_level("INFO", logger="seeding.parse_cache"):
        dry = execute(attempt, dry_run=True, parse_cache_enabled=True)
    assert dry.errors == [] and dry.items_updated == 48
    assert not dry.metadata["refresh_completion"]["complete"]
    assert publication_rows() == before_preview_run
    assert any("cob_cbirr_year_end_payables parse cache disabled" in record.message for record in caplog.records)

    live = execute(attempt, parse_cache_enabled=True)
    assert live.errors == [] and live.items_created == 0 and live.items_updated == 48
    assert live.metadata["refresh_completion"]["complete"]
    assert _stable_rows(snapshot()) == _stable_rows(accepted)


def test_native_county_stock_recovers_a_shared_pdf_without_original_receipt(
    pg_engine, tmp_path, monkeypatch,
):
    artifact_dir = os.environ.get("PENDING_BILLS_848_ARTIFACT_DIR")
    if not artifact_dir:
        pytest.skip("Set PENDING_BILLS_848_ARTIFACT_DIR to the retained publisher edition")
    body = (Path(artifact_dir) / "16482.pdf").read_bytes()
    assert len(body) == 53_561_130 and sha256(body).hexdigest() == COB_2026_DIGEST
    settings = _native_settings(tmp_path, parse_cache_enabled=True)
    pdf_requests = []
    delivery_status = 200

    def publisher(request):
        if str(request.url) == LISTING_URL:
            return httpx.Response(200, content=f'<a href="{COB_2026}">Annual report</a>')
        if str(request.url) == COB_2026_POST:
            return httpx.Response(404)
        assert str(request.url) == COB_2026
        headers = {"content-type": "application/pdf", "content-length": str(len(body))}
        if request.method == "HEAD":
            return httpx.Response(200, headers=headers)
        assert request.method == "GET" and request.headers.get("Range") is None
        pdf_requests.append(delivery_status)
        return (
            httpx.Response(200, headers=headers, content=body)
            if delivery_status == 200 else httpx.Response(delivery_status)
        )

    def client(settings):
        return SeedingHttpClient(
            settings, client=httpx.Client(transport=httpx.MockTransport(publisher)),
            receipt_store=LocalReceiptStore(settings.cache_path / "receipts"),
        )

    monkeypatch.setattr(pending_bills, "create_http_client", client)
    monkeypatch.setattr("seeding.cob_cbirr._FINGERPRINTS", {})
    for flag in ("SEED_NATIVE_FINANCIAL_SOURCE_ADMISSION_ENABLED", "SEED_PENDING_BILLS_AGING_ENABLED",
                 "SEED_PENDING_BILLS_ASSEMBLY_AGING_ENABLED"):
        monkeypatch.setenv(flag, "false")

    with Session(pg_engine) as db, db.begin():
        populate_counties(db, db.scalar(select(Country.id)))

    def run_counties():
        freshness.reset("pending_bills")
        errors = []
        with Session(pg_engine) as db, db.begin():
            job = IngestionJob(domain="pending_bills", status=IngestionStatus.RUNNING, dry_run=False)
            db.add(job)
            db.flush()
            result = pending_bills._seed_counties(
                db, settings, DomainRunContext(None, False, job.id), errors,
            )
        return result, errors

    def snapshot():
        with Session(pg_engine) as db:
            return [
                list(db.execute(select(model.__table__).order_by(model.id)).mappings())
                for model in (Loan, SourceDocument, Extraction)
            ]

    # A peer domain primes the file cache. Closing the peer client leaves its
    # serialized sidecar but no original acquisition for pending-bills.
    with client(settings) as peer:
        shared = download_cbirr(peer, COB_2026, settings)
    assert shared.sha256 == COB_2026_DIGEST and pdf_requests == [200]

    result, errors = run_counties()
    assert errors == []
    assert result == (46, 46, 0) and pdf_requests == [200, 200]
    with Session(pg_engine) as db:
        loans = db.scalars(select(Loan).order_by(Loan.id)).all()
        assert len(loans) == len({loan.entity_id for loan in loans}) == 46
        assert all(loan.provenance["as_at"] == "2026-06-30" for loan in loans)
        assert all(loan.source_document.url == COB_2026 for loan in loans)
        assert all(loan.provenance["source_evidence"][0]["receipt"]["digest"] == COB_2026_DIGEST for loan in loans)
        accepted = [(loan.id, loan.entity_id, loan.outstanding, loan.source_document_id) for loan in loans]

    result, errors = run_counties()
    assert errors == []
    assert result == (46, 0, 46) and pdf_requests == [200, 200]
    with Session(pg_engine) as db, db.begin():
        rows = db.execute(select(Loan.id, Loan.entity_id, Loan.outstanding, Loan.source_document_id)
                          .order_by(Loan.id)).all()
        assert rows == accepted
        db.get(SourceDocument, accepted[0][3]).status = DocumentStatus.FAILED

    # Retained admission refuses an unavailable original. A failed fresh GET
    # must leave both the prior stock and the shared cached PDF untouched.
    before_refusal = snapshot()
    delivery_status = 503
    result, errors = run_counties()
    assert result == (0, 0, 0) and len(errors) == 1 and "503" in errors[0]
    assert pdf_requests == [200, 200, 503]
    assert snapshot() == before_refusal
    assert sha256(shared.path.read_bytes()).hexdigest() == COB_2026_DIGEST


def _routes(monkeypatch, pg_engine):
    import main
    from database import get_db

    def owned_db():
        with Session(pg_engine) as db:
            yield db

    monkeypatch.setitem(main.app.dependency_overrides, get_db, owned_db)
    return TestClient(main.app)


def test_pending_bills_older_actual_editions_cannot_replace_current(native_payables, pg_engine, monkeypatch):
    bodies, execute, snapshot = native_payables
    assert execute("accepted").errors == []
    before = snapshot()
    bodies.update(_older_catalogues(bodies))
    outcome = execute("older-publishers")
    assert outcome.metadata["refresh_components"]["national"]["reason"] == "brop_edition_behind"
    assert len(outcome.errors) == 2
    assert all("Stale pending-bills stock date" in error for error in outcome.errors)
    assert snapshot() == before
    with _routes(monkeypatch, pg_engine) as api:
        summary = api.get("/api/v1/pending-bills/summary").json()
        assert summary["national_as_at"] == summary["county_as_at"] == "2026-06-30"
        assert summary["total_pending_amount"] is None


def _older_catalogues(bodies):
    # Replay the original older approved PDFs. Suppress only the links to the
    # future documents so discovery selects the earlier catalogue entries.
    return {
        BROP_LISTING: re.sub(rb'<a\b[^>]*2026[^>]*>[^<]*2026\s*Budget[^<]*</a>', b'', bodies[BROP_LISTING], flags=re.I),
        LISTING_URL: bodies[LISTING_URL].replace(COB_2026.encode(), b"https://example.invalid/omitted-from-earlier-catalogue"),
    }


def _stable_rows(rows):
    result = deepcopy(rows)
    for _, _, _, provenance in result.values():
        provenance.pop("extracted_at", None)
        provenance.pop("ingestion_job_id", None)
        for cell in provenance["source_evidence"]:
            cell["receipt"].pop("extraction_id", None)
    return result


def test_real_later_partial_preserves_prior_dated_rows_and_latest_api(native_payables, pg_engine, monkeypatch):
    bodies, execute, snapshot = native_payables
    current_catalogues = {url: bodies[url] for url in (BROP_LISTING, LISTING_URL)}
    bodies.update(_older_catalogues(bodies))
    older = execute("official-2025")
    assert older.errors == []
    historical = snapshot()
    assert {row[3]["as_at"] for row in historical.values()} == {"2025-06-30"}
    prior_counties = {key: row for key, row in historical.items() if row[3]["category"] == "county"}
    assert len(prior_counties) == 47
    assert sum(bool(row[3].get("reader_notes")) for row in prior_counties.values()) == 9
    assert all(row[3]["source_evidence"][0]["receipt"]["digest"] == COB_2025_DIGEST for row in prior_counties.values())
    bodies.update(current_catalogues)
    committed = execute("official-2026")
    assert committed.errors == []
    assert committed.items_created == 48
    both = snapshot()
    assert {key: both[key] for key in prior_counties} == prior_counties
    latest = {key: row for key, row in both.items() if row[3]["as_at"] == "2026-06-30"}
    assert {row[3]["source_evidence"][0]["receipt"]["digest"] for row in latest.values()} == {COB_2026_DIGEST, BROP_2026_DIGEST}
    assert execute("idempotent-2026").items_created == 0
    assert _stable_rows(snapshot()) == _stable_rows(both)
    baseline = snapshot()
    execute("caller-rollback", commit=False)
    assert snapshot() == baseline

    with _routes(monkeypatch, pg_engine) as api:
        summary = api.get("/api/v1/pending-bills/summary").json()
        listing = api.get("/api/v1/pending-bills").json()
        nandi = api.get("/api/v1/pending-bills/counties/nandi").json()
        old_mombasa = api.get("/api/v1/pending-bills/counties/mombasa?as_at=2025-06-30").json()
    assert summary["county_as_at"] == summary["national_as_at"] == "2026-06-30"
    assert summary["reported_county_sum"] == 172_526_690_000
    assert summary["coverage"]["missing_counties"] == ["Nandi"]
    assert summary["total_pending_amount"] is None
    assert listing["summary"]["national_total"] == 475_500_000_000
    assert listing["summary"]["total_pending"] is None
    assert {(row["category"], row["total_pending"], row["page"]) for row in listing["pending_bills"]
            if row["entity_type"] == "national"} == {("state_corporation", 365_600_000_000, 18), ("mda", 109_900_000_000, 18)}
    assert nandi["total_pending"] is None
    assert nandi["selection"]["absent_reason"] == "not_reported_at_latest_date"
    assert old_mombasa["selection"]["as_at"] == "2025-06-30"
    assert old_mombasa["total_pending"] is not None


def test_pending_bills_higher_lower_and_mis_scoped_inputs_keep_exact_accepted_rows(native_payables, monkeypatch):
    _, execute, snapshot = native_payables
    assert execute("accepted").errors == []
    baseline = snapshot()
    fetch_national = pending_bills.fetcher.fetch_pending_bills_payload
    fetch_counties = pending_bills.fetcher.fetch_county_payables_payload

    for offset in (1_000_000, -1_000_000, "omitted", "mis-scoped"):
        def changed(fetch):
            def fetch_and_change(*args, **kwargs):
                payload = fetch(*args, **kwargs)
                first = payload["pending_bills"][0]
                if offset == "omitted":
                    payload["pending_bills"].pop(0)
                elif offset == "mis-scoped":
                    first["entity_type"] = "county" if first["entity_type"] == "national" else "national"
                else:
                    first["total_pending"] = str(Decimal(first["total_pending"]) + offset)
                return payload
            return fetch_and_change

        with monkeypatch.context() as patch:
            patch.setattr(pending_bills.fetcher, "fetch_pending_bills_payload", changed(fetch_national))
            patch.setattr(pending_bills.fetcher, "fetch_county_payables_payload", changed(fetch_counties))
            result = execute(f"refused-{offset}")
        assert len(result.errors) == 2
        assert result.items_created == result.items_updated == 0
        assert snapshot() == baseline


def test_native_stock_requires_read_committed_to_see_the_later_vintage(native_payables, pg_engine, monkeypatch):
    bodies, execute, snapshot = native_payables
    old_catalogues = _older_catalogues(bodies)
    with pg_engine.connect().execution_options(isolation_level="REPEATABLE READ") as connection:
        with Session(connection) as repeatable, Session(pg_engine) as committed:
            assert repeatable.scalar(select(func.count(Loan.id))) == 0
            assert committed.scalar(select(func.count(Loan.id))) == 0
            assert execute("current-after-snapshot").errors == []
            accepted = snapshot()
            bodies.update(old_catalogues)
            old = execute("older-default-isolation", session=committed)
            assert len(old.errors) == 2
            assert all("Stale pending-bills stock date" in error for error in old.errors)
            assert snapshot() == accepted
            stale = execute("older-repeatable-read", session=repeatable)
            assert len(stale.errors) == 2
            assert all("requires READ COMMITTED" in error for error in stale.errors)
            assert stale.items_created == stale.items_updated == 0
    assert snapshot() == accepted
    with _routes(monkeypatch, pg_engine) as api:
        result = api.get("/api/v1/pending-bills").json()["summary"]
    assert result["national_total"] == 475_500_000_000
    assert result["coverage"]["national_components"] == 2
    assert result["national_as_at"] == result["county_as_at"] == "2026-06-30"


@pytest.mark.parametrize("layout", ["dated", "undated", "misordered", "duplicate"])
def test_native_replay_preserves_independent_legacy_national_receipts(
    native_payables, pg_engine, monkeypatch, layout,
):
    bodies, execute, snapshot = native_payables
    # This control exercises the Treasury side of the normal job. The
    # independent CoB writer is tested with its original PDFs above.
    monkeypatch.setattr(pending_bills.fetcher, "fetch_county_payables_payload", lambda *args, **kwargs: None)
    listing = bodies[BROP_LISTING]
    bodies[BROP_LISTING] = _older_catalogues(bodies)[BROP_LISTING]
    assert execute("published-2025").errors == []
    bodies[BROP_LISTING] = listing
    assert execute("published-2026").errors == []
    import main

    historical = {}
    with Session(pg_engine) as db:
        rows = db.scalars(select(Loan)).all()
        prior = {row.provenance["category"]: row.provenance for row in rows
                 if row.provenance.get("as_at") == "2025-06-30"}
        for row in rows:
            if row.provenance.get("as_at") != "2026-06-30":
                continue
            entry = dict(row.provenance)
            history = deepcopy(prior[entry["category"]])
            assert history["publication"] is None
            assert history["source_evidence"][0]["receipt"]["digest"] == BROP_2025_DIGEST
            historical[row.id] = history
            if layout == "undated":
                entry.pop("as_at")
            if layout == "misordered":
                row.provenance = [history, entry]
            elif layout == "duplicate":
                row.provenance = [entry, {**history, "publication": entry["publication"]}, history]
            else:
                row.provenance = [entry, history]
        db.commit()
    legacy = snapshot()
    main.clear_all_caches()
    with _routes(monkeypatch, pg_engine) as api:
        initial = api.get("/api/v1/pending-bills").json()["summary"]
        assert initial["coverage"]["national_components"] == 2
        assert initial["national_total"] == (475_500_000_000 if layout == "dated" else None)
        assert initial["national_as_at"] == ("2026-06-30" if layout == "dated" else None)
        replay = execute("exact-replay-on-legacy")
        if layout in {"misordered", "duplicate"}:
            assert len(replay.errors) == 1
            assert "Ambiguous stored pending-bills publication declaration" in replay.errors[0]
            assert replay.items_created == replay.items_updated == 0
            assert snapshot() == legacy
            return
        assert replay.errors == []
        assert replay.items_created == (0 if layout == "dated" else 2)
        main.clear_all_caches()
        result = api.get("/api/v1/pending-bills").json()["summary"]
        summary = api.get("/api/v1/pending-bills/summary").json()
        assert result["coverage"]["national_components"] == 2
        assert result["national_total"] == 475_500_000_000
        assert result["national_as_at"] == summary["national_as_at"] == "2026-06-30"
    with Session(pg_engine) as db:
        rows = list(db.scalars(select(Loan).where(Loan.id.in_(historical))))
        assert len(rows) == 2
        for row in rows:
            assert row.provenance[1] == historical[row.id]
            if layout == "dated":
                assert row.provenance[0]["as_at"] == "2026-06-30"
                assert row.provenance[0]["publication"] == "treasury_brop"
            else:
                assert row.provenance[0]["publication"] is None
                assert row.provenance[0]["source_evidence"][0]["receipt"]["digest"] == BROP_2026_DIGEST
