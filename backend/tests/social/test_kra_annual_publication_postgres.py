"""Exercise annual discovery, paired receipts, PostgreSQL and the public reader."""
from contextlib import nullcontext
from datetime import datetime, timezone
from gzip import decompress
from hashlib import sha256
import json
import os
from pathlib import Path

from fastapi.testclient import TestClient
import httpx
import pytest
from sqlalchemy import select

import main
from database import get_db
from models import Extraction, IngestionJob, IngestionStatus, RevenueBySource, SourceDocument
from seeding.config import SeedingSettings
from seeding.domains import revenue_by_source
from seeding.domains.revenue_by_source import annual_publication, fetcher, parser, writer
from seeding.domains.revenue_by_source.kra_discovery import ANNUAL_TOTALS
from seeding.types import DomainRunContext
from services.receipt_store import LocalReceiptStore
from test_kra_public_replacements_postgres import pg  # noqa: F401

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "kra"
OFFICIAL = json.loads((FIXTURES / "fy2025_26_primary_source_comparison_298.json").read_text())
FY = "FY 2025/26"
OLDER = "FY 2024/25"
URL = OFFICIAL["official_page"]
BUNDLE = OFFICIAL["dashboard"]["source_url"]
REPORT = OFFICIAL["publisher_pdf"]["source_url"]
FRAME = "https://krarevenue2526testingdashboard.bolt.host"
NOTICE = "https://www.kra.go.ke/news-center/press-release/99999-synthetic-review-fixture"
CORRECTED = b"Synthetic local fixture: reviewed authority directs a PAYE correction."
JS = decompress((FIXTURES / "fy2025_26_dashboard_bundle.js.gz").read_bytes())


def _pdf_bytes(pages):
    """Tiny, test-owned PDF with real text geometry and no parser mocking."""
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Count 13 /Kids [" + " ".join(f"{4 + 2*i} 0 R" for i in range(13)) + "] >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    for index in range(13):
        objects.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 720 540] "
                       f"/Resources << /Font << /F1 3 0 R >> >> /Contents {5 + 2*index} 0 R >>")
        content = "\n".join(
            f"BT /F1 8 Tf {x*720:.3f} {(1-y)*540-6:.3f} Td "
            f"({text.replace('(', '[').replace(')', ']')}) Tj ET"
            for x, y, text in pages.get(index + 1, [])
        )
        objects.append(f"<< /Length {len(content)} >>\nstream\n{content}\nendstream")
    pdf = b"%PDF-1.4\n"
    offsets = []
    for i, obj in enumerate(objects, 1):
        offsets.append(len(pdf))
        pdf += f"{i} 0 obj\n{obj}\nendobj\n".encode()
    xref = len(pdf)
    pdf += (f"xref\n0 {len(offsets)+1}\n0000000000 65535 f \n" +
            "".join(f"{offset:010} 00000 n \n" for offset in offsets) +
            f"trailer\n<< /Size {len(offsets)+1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n").encode()
    return pdf


def print_fixture(*, paye="598.807", customs="988.780", excise="61.845", agency="276.139",
                  cover="2025/2026", total="2.844"):
    return _pdf_bytes({
        1: [(.08, .30, "REVENUE PERFORMANCE"), (.13, .55, f"FY {cover}")],
        3: [(.10, .10, "PERFORMANCE AT A GLANCE"), (.15, .38, "COLLECTED"), (.22, .43, "FY 2025/2026"),
            (.19, .65, total), (.20, .72, "TRILLION"), (.73, .66, "2.969")],
        10: [(.30, .20, "Exchequer Revenue"), (.48, .33, "FY 2025/26"), (.46, .56, "2.568 T"),
             (.46, .61, "Collected"), (.75, .56, "2.698 T")],
        11: [(.36, .14, "Agency Revenue"), (.52, .24, "FY 2025/26"), (.50, .37, "COLLECTED"),
             (.52, .41, agency), (.52, .44, "BILLION"), (.15, .41, "248.276")],
        12: [(.25, .12, "Customs & Domestic Revenue Performance"), (.51, .23, "COLLECTED"),
             (.51, .31, customs), (.52, .35, "BILLION"), (.27, .30, "980.794")],
        13: [(.29, .12, "Performance of Key Tax Heads"),
             (.10, .27, "PAYE"), (.09, .52, paye), (.09, .56, "BILLION"),
             (.25, .27, "Domestic VAT"), (.24, .52, "355.255"), (.24, .56, "BILLION"),
             (.38, .27, "Corporation Tax"), (.39, .52, "347.066"), (.39, .56, "BILLION"),
             (.71, .27, "Domestic Excise"), (.71, .52, excise), (.71, .56, "BILLION")],
    })


class Publisher:
    def __init__(self, directory, report, bundle, failure_code, notice, report_url=REPORT):
        self.receipt_store = LocalReceiptStore(directory / "receipts")
        self.responses = {
            URL: (200, "text/html", (FIXTURES / "fy2025_26_annual_page.html").read_bytes()),
            FRAME: (200, "text/html", (FIXTURES / "fy2025_26_dashboard_shell.html").read_bytes()),
            BUNDLE: (200, "application/javascript", bundle),
            report_url: (failure_code, "application/pdf", report),
            NOTICE: (200, "text/html", notice),
        }
        self.requests = []

    def get(self, url, **_):
        self.requests.append(url)
        status, media, content = self.responses.get(url, (404, "text/html", b""))
        return httpx.Response(status, content=content, headers={"content-type": media},
                              request=httpx.Request("GET", url))


def native_job(factory, directory, monkeypatch, *, report=None, bundle=JS, failure_code=200, notice=CORRECTED,
               report_url=REPORT, session=None):
    client = Publisher(directory, report if report is not None else print_fixture(), bundle, failure_code, notice, report_url)
    monkeypatch.setattr(revenue_by_source, "create_http_client", lambda _: nullcontext(client))
    monkeypatch.setattr(fetcher, "load_json_resource", lambda **_: [{"fiscal_year": OLDER}])
    with (nullcontext(session) if session is not None else factory.begin()) as db:
        job = IngestionJob(domain="revenue_by_source", status=IngestionStatus.RUNNING, dry_run=False,
                           started_at=datetime.now(timezone.utc), errors=[], meta={"source_mode": "live"})
        db.add(job)
        db.flush()
        result = revenue_by_source.run(db, SeedingSettings(enrich_with_worldbank=False),
                                       DomainRunContext(None, False, job.id))
        job.status = IngestionStatus.COMPLETED_WITH_ERRORS if result.errors else IngestionStatus.COMPLETED
        job.finished_at = result.finished_at
    return result, client


def public_release(factory, monkeypatch, fiscal_year=FY):
    def owned_db():
        with factory() as db:
            yield db
    monkeypatch.setitem(main.app.dependency_overrides, get_db, owned_db)
    monkeypatch.setattr(main, "redis_cache", None)
    main._clear_endpoint_mem_caches()
    response = TestClient(main.app).get("/api/v1/budget/enhanced")
    assert response.status_code == 200
    return {
        row["revenue_type"]: row for release in response.json()["revenue_by_source"]
        if release["fiscal_year"] == fiscal_year for row in release["sources"]
    }


def legacy_dashboard(factory, directory):
    """Create the pre-change rendered baseline without inventing issuer precedence."""
    client = Publisher(directory, b"", JS, 200, b"")
    release = fetcher._read_release(client, URL, FY)
    rows, _ = fetcher._overlay_kra_release([], release)
    with factory.begin() as db:
        result = writer._persist_revenue_records(db, parser.parse_revenue_payload(rows), SeedingSettings(),
                                                  DomainRunContext(None, False, None))
        assert not result.errors


def test_print_cells_follow_current_year_collected_columns():
    cells = annual_publication.extract_pdf_cells(print_fixture(), FY)
    assert {
        name: (cell["raw_value"], cell["raw_unit"], cell["locator"]["page"])
        for name, cell in cells.items()
    } == {
        ANNUAL_TOTALS[0]: ("2.844", "trillion_KES", 3),
        ANNUAL_TOTALS[1]: ("2.568", "trillion_KES", 10),
        ANNUAL_TOTALS[2]: ("276.139", "billion_KES", 11),
        "Customs & Import Duty": ("988.780", "billion_KES", 12),
        "PAYE": ("598.807", "billion_KES", 13),
        "VAT": ("355.255", "billion_KES", 13),
        "Corporation Tax": ("347.066", "billion_KES", 13),
        "Excise Duty": ("61.845", "billion_KES", 13),
    }
    assert annual_publication.extract_pdf_cells(print_fixture(cover="2026/2027"), FY) == {}


def test_unresolved_real_pair_keeps_previously_rendered_paye_and_records_both_cells(pg, tmp_path, monkeypatch):
    legacy_dashboard(pg, tmp_path)
    before = public_release(pg, monkeypatch)
    local = os.environ.get("KRA_ANNUAL_REAL_PDF")
    if local:
        report = Path(local).read_bytes()
        assert sha256(report).hexdigest() == OFFICIAL["publisher_pdf"]["sha256"]
    else:
        report = print_fixture(paye="598.803", agency="276.135", customs="988.757", excise="61.844")
    run, publisher = native_job(pg, tmp_path, monkeypatch, report=report)
    assert not run.errors, run.errors
    assert publisher.requests.count(REPORT) == 1
    after = public_release(pg, monkeypatch)
    for name in ("PAYE", "Excise Duty", "Customs & Import Duty", "Total Agency Revenue"):
        assert after[name]["amount"] == before[name]["amount"]
        assert after[name]["source"] == before[name]["source"]
        assert after[name]["qualifications"] == before[name]["qualifications"]
        assert after[name]["annual_publication"]["status"] == "disputed"
    for name in ("VAT", "Corporation Tax", "Total KRA Collections", "Total Exchequer Revenue"):
        assert after[name]["qualifications"]["amount_billion_kes"]["status"] == "verified"
        assert after[name]["annual_publication"]["status"] == "matched"
    paye = after["PAYE"]["annual_publication"]
    assert paye["dashboard"]["amount_billion_kes"] == "598.807"
    assert paye["report"]["amount_billion_kes"] == "598.803"
    assert paye["dashboard"]["sha256"] == OFFICIAL["dashboard"]["sha256"]
    assert paye["report"]["locator"]["page"] == 13


def test_unaccepted_disputed_year_creates_only_explicitly_withheld_observations(pg, tmp_path, monkeypatch):
    run, _ = native_job(pg, tmp_path, monkeypatch, report=print_fixture(paye="598.803"))
    assert not run.errors
    rows = public_release(pg, monkeypatch)
    assert all(rows[name]["amount"] is None for name in annual_publication.NAMES)
    assert rows["PAYE"]["annual_publication"]["status"] == "disputed"
    assert rows["Total KRA Collections"]["annual_publication"]["status"] == "edition_incomplete"
    run, _ = native_job(pg, tmp_path, monkeypatch)
    assert not run.errors, run.errors
    admitted = public_release(pg, monkeypatch)
    assert all(admitted[name]["qualifications"]["amount_billion_kes"]["status"] == "verified"
               for name in annual_publication.NAMES)
    assert [admitted[name]["amount"] for name in ANNUAL_TOTALS] == [2844.0, 2568.0, 276.14]
    run, _ = native_job(pg, tmp_path, monkeypatch)
    assert not run.errors and run.items_updated == 0
    assert public_release(pg, monkeypatch) == admitted


@pytest.mark.parametrize("direction", ["580", "620"])
def test_agreeing_same_period_movement_needs_separate_supersession(pg, tmp_path, monkeypatch, direction):
    first, _ = native_job(pg, tmp_path, monkeypatch)
    assert not first.errors, first.errors
    before = public_release(pg, monkeypatch)
    bundle = JS.replace(b'598807e6', f'{direction}e9'.encode())
    run, _ = native_job(pg, tmp_path, monkeypatch, bundle=bundle, report=print_fixture(paye=f"{direction}.000"))
    assert not run.errors
    after = public_release(pg, monkeypatch)
    assert after["PAYE"]["amount"] == before["PAYE"]["amount"]
    assert after["PAYE"]["qualifications"] == before["PAYE"]["qualifications"]
    assert after["PAYE"]["annual_publication"]["status"] == "unproven_revision"


def test_exact_reviewed_correction_appends_proof_and_can_change_accepted_amount(pg, tmp_path, monkeypatch):
    first, _ = native_job(pg, tmp_path, monkeypatch)
    assert not first.errors, first.errors
    prior = public_release(pg, monkeypatch)
    report = print_fixture(paye="590.000")
    bundle = JS.replace(b"598807e6", b"590e9")
    review = annual_publication.ReviewedCorrection(
        FY, prior["PAYE"]["source"]["sha256"], sha256(bundle).hexdigest(), sha256(report).hexdigest(),
        NOTICE, sha256(CORRECTED).hexdigest(), ("PAYE",),
    )
    monkeypatch.setattr(annual_publication, "REVIEWED_CORRECTIONS", (review,))
    refused, _ = native_job(pg, tmp_path, monkeypatch, bundle=bundle, report=report, notice=b"Wrong notice")
    assert not refused.errors
    assert public_release(pg, monkeypatch)["PAYE"]["amount"] == prior["PAYE"]["amount"]
    result, _ = native_job(pg, tmp_path, monkeypatch, bundle=bundle, report=report)
    assert not result.errors, result.errors
    revised = public_release(pg, monkeypatch)
    assert revised["PAYE"]["amount"] == 590.0
    assert revised["PAYE"]["annual_publication"]["supersession"]["sha256"] == review.authority_digest
    assert revised["VAT"]["amount"] == prior["VAT"]["amount"]
    assert revised["VAT"]["qualifications"] == prior["VAT"]["qualifications"]
    replay, _ = native_job(pg, tmp_path, monkeypatch, bundle=bundle, report=report)
    assert not replay.errors and replay.items_updated == 0
    assert public_release(pg, monkeypatch) == revised


def test_already_loaded_annual_row_preserves_peer_amount_and_receipt_on_dispute(pg, tmp_path, monkeypatch):
    first, _ = native_job(pg, tmp_path, monkeypatch)
    assert not first.errors
    initial = public_release(pg, monkeypatch)["PAYE"]
    revised_url = REPORT.replace("_.pdf", "_revised.pdf")
    revised_pdf = print_fixture(paye="590.000")
    revised_bundle = JS.replace(b"598807e6", b"590e9").replace(REPORT.encode(), revised_url.encode())
    review = annual_publication.ReviewedCorrection(
        FY, initial["source"]["sha256"],
        sha256(revised_bundle).hexdigest(), sha256(revised_pdf).hexdigest(),
        NOTICE, sha256(CORRECTED).hexdigest(), ("PAYE",),
    )
    monkeypatch.setattr(annual_publication, "REVIEWED_CORRECTIONS", (review,))
    observed = select(RevenueBySource).where(RevenueBySource.fiscal_year == FY, RevenueBySource.revenue_type == "PAYE")

    def receipt(db):
        row = db.scalar(observed)
        [evidence] = row.meta["source_evidence"]
        source = db.get(SourceDocument, row.source_document_id)
        extraction = db.get(Extraction, evidence["receipt"]["extraction_id"])
        return (row.amount_billion_kes, source.id, source.url, extraction.id, evidence["receipt"]["digest"],
                extraction.source_document_id)

    with pg.begin() as stale:
        held = stale.scalar(observed)
        before = receipt(stale)
        revised, _ = native_job(pg, tmp_path, monkeypatch, bundle=revised_bundle, report=revised_pdf,
                                report_url=revised_url)
        assert not revised.errors
        with pg() as reader:
            peer = receipt(reader)
        assert peer[0] != before[0] and peer[1] != before[1] and peer[3] != before[3]
        assert peer[2] == revised_url and peer[4] == sha256(revised_pdf).hexdigest()
        assert stale.scalar(observed) is held and held.amount_billion_kes == before[0]

        disputed, _ = native_job(pg, tmp_path, monkeypatch, session=stale,
                                  report=print_fixture(paye="598.803", excise="61.844"))
        assert not disputed.errors
        [dispute] = [r for r in disputed.metadata["withheld_replacements"] if r["revenue_type"] == "PAYE"]
    with pg() as reader:
        assert receipt(reader) == peer
    assert dispute["accepted_amount_billion_kes"] == str(peer[0])
    public = public_release(pg, monkeypatch)["PAYE"]
    assert public["amount"] == float(peer[0])
    assert public["source"]["sha256"] == peer[4]
    assert public["qualifications"]["amount_billion_kes"]["source_document_id"] == peer[1]
    assert public["qualifications"]["amount_billion_kes"]["receipt_id"] == peer[3]
    assert public["annual_publication"]["status"] == "disputed"


def test_publisher_failure_and_invalid_period_preserve_verified_rows(pg, tmp_path, monkeypatch):
    run, _ = native_job(pg, tmp_path, monkeypatch)
    assert not run.errors, run.errors
    before = public_release(pg, monkeypatch)
    run, _ = native_job(pg, tmp_path, monkeypatch, failure_code=503)
    assert run.items_updated == 0
    run, _ = native_job(pg, tmp_path, monkeypatch, report=print_fixture(cover="2026/2027"))
    assert run.items_updated == 0
    assert public_release(pg, monkeypatch) == before


def test_late_pdf_storage_failure_does_not_move_the_public_cohort(pg, tmp_path, monkeypatch):
    first, _ = native_job(pg, tmp_path, monkeypatch)
    assert not first.errors, first.errors
    before = public_release(pg, monkeypatch)
    read = LocalReceiptStore.read
    report = print_fixture(paye="620.000")
    digest = sha256(report).hexdigest()
    reads = 0

    def fail_on_readback(self, key):
        nonlocal reads
        if key == digest:
            reads += 1
            if reads > 1:
                raise OSError("controlled late storage failure")
        return read(self, key)
    monkeypatch.setattr(LocalReceiptStore, "read", fail_on_readback)
    result, _ = native_job(pg, tmp_path, monkeypatch, bundle=JS.replace(b"598807e6", b"620e9"), report=report)
    assert result.errors and reads > 1
    assert public_release(pg, monkeypatch) == before


def test_late_numeric_gate_failure_rolls_back_every_eligible_amount(pg, tmp_path, monkeypatch):
    persist = writer.persist_evidence

    def corrupt_agency_cell(session, source, evidence):
        observations = persist(session, source, evidence)
        for entry in observations:
            if entry["identity"]["dimensions"]["revenue_type"] == "Total Agency Revenue":
                entry["value"] = "0"
        return observations

    monkeypatch.setattr(writer, "persist_evidence", corrupt_agency_cell)
    result, _ = native_job(pg, tmp_path, monkeypatch)
    assert result.errors == ["KRA annual publication failed public observation verification"]
    assert public_release(pg, monkeypatch) == {}
    with pg() as db:
        assert set(db.scalars(select(Extraction.extractor))) == {
            "kra-annual-dashboard-comparison-v1", "kra-annual-report-comparison-v1",
        }
        assert db.scalar(select(RevenueBySource.id)) is None


def test_genuine_reported_zero_is_published_and_a_wrong_aggregate_is_held(pg, tmp_path, monkeypatch):
    bundle = JS.replace(b"598807e6", b"0")
    result, _ = native_job(pg, tmp_path, monkeypatch, bundle=bundle, report=print_fixture(paye="0.000"))
    assert not result.errors
    before = public_release(pg, monkeypatch)
    assert before["PAYE"]["amount"] == 0.0
    assert before["PAYE"]["qualifications"]["amount_billion_kes"]["status"] == "verified"
    result, _ = native_job(pg, tmp_path, monkeypatch, bundle=bundle,
                           report=print_fixture(paye="0.000", total="2.845"))
    assert not result.errors
    after = public_release(pg, monkeypatch)
    assert after["Total KRA Collections"]["amount"] == 2844.0
    assert after["Total KRA Collections"]["annual_publication"]["status"] == "disputed"
    assert after["Total KRA Collections"]["qualifications"] == before["Total KRA Collections"]["qualifications"]
