"""Replay the reviewed KRA historic edition through the native domain and public reader."""

from contextlib import nullcontext
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from hashlib import sha256
from io import BytesIO
import os
from pathlib import Path

import httpx
from PIL import Image
import pytest
from sqlalchemy import select

from models import DocumentType, Extraction, IngestionJob, IngestionStatus, RevenueBySource, SourceDocument
from seeding.config import SeedingSettings
from seeding.domains import revenue_by_source
from seeding.domains.revenue_by_source import historical_annual as history
from seeding.domains.revenue_by_source.annual_publication import NAMES
from seeding.domains.revenue_by_source.kra_discovery import ANNUAL_TOTALS
from seeding.types import DomainRunContext
from services.receipt_store import LocalReceiptStore
from test_kra_annual_publication_postgres import public_release
from test_kra_public_replacements_postgres import pg  # noqa: F401

PERIOD = "FY 2023/24"


@pytest.fixture(params=("controlled", "issuer"))
def reviewed_pair(request, monkeypatch):
    if request.param == "issuer":
        root = os.getenv("KRA_HISTORICAL_ARTIFACT_DIR")
        if not root:
            pytest.skip("Set KRA_HISTORICAL_ARTIFACT_DIR for retained original issuer bytes")
        directory = Path(root)
        return ((directory / "fy2324-press.html").read_bytes(),
                (directory / "fy2324-annual.pdf").read_bytes())
    rows = "".join(
        f"<p>{cell['press_prefix']} collection Kshs. {cell['raw_value']} "
        f"{cell['raw_unit'].split('_')[0].title()}</p>" for cell in history._REVIEW["cells"].values()
    )
    skeleton = ('<div class="blog-content">' + rows + '</div>'
                '<div class="bottom-wrapper"><p>PRESS RELEASE 08/07/2024</p></div>'
                '<input id="token" type="hidden" name="%s" value="1" />'
                '<script type="application/json">{"csrf.token":"%s"}</script>')
    canonical = (skeleton % ("0" * 32, "0" * 32)).encode()
    press = (skeleton % ("a" * 32, "a" * 32)).encode()
    output = BytesIO()
    Image.new("RGB", (20, 20), "white").save(output, format="PDF")
    report = output.getvalue()
    monkeypatch.setattr(history, "_REVIEW", {
        **history._REVIEW, "press_edition_sha256": sha256(canonical).hexdigest(),
        "infographic_sha256": sha256(report).hexdigest(), "infographic_bytes": len(report),
    })
    return press, report


def historical_job(pg, tmp_path, monkeypatch, pair, *, session=None, wrong_url=False):
    press, report = pair
    requests = []

    class Publisher:
        receipt_store = LocalReceiptStore(tmp_path / "historical-bodies")

        def get(self, url, **options):
            requests.append(url)
            assert options["allowed_hosts"] == {"www.kra.go.ke"} and options["cache"] is False
            content, media = {
                history.PRESS_URL: (press, "text/html; charset=utf-8"),
                history.INFOGRAPHIC_URL: (report, "application/pdf"),
            }[url]
            target = url + "?different=edition" if wrong_url else url
            return httpx.Response(200, content=content, headers={"content-type": media},
                                  request=httpx.Request("GET", target))

    monkeypatch.setattr(revenue_by_source, "create_http_client", lambda _: nullcontext(Publisher()))
    settings = SeedingSettings(kra_revenue_url=history.PRESS_URL, enrich_with_worldbank=False)
    with (nullcontext(session) if session is not None else pg.begin()) as db:
        job = IngestionJob(domain="revenue_by_source", status=IngestionStatus.RUNNING, dry_run=False,
                           started_at=datetime.now(timezone.utc), errors=[], meta={})
        db.add(job)
        db.flush()
        result = revenue_by_source.run(db, settings, DomainRunContext(None, False, job.id))
        job.status = IngestionStatus.COMPLETED_WITH_ERRORS if result.errors else IngestionStatus.COMPLETED
        job.finished_at = result.finished_at
    return result, requests


def test_reviewed_historical_cells_and_stable_receipts(pg, tmp_path, monkeypatch, reviewed_pair):
    result, requests = historical_job(pg, tmp_path, monkeypatch, reviewed_pair)
    assert result.items_created == 8 and not result.errors
    assert requests == [history.PRESS_URL, history.INFOGRAPHIC_URL]
    before = public_release(pg, monkeypatch, PERIOD)
    assert set(before) == set(NAMES)
    receipt_ids = set()
    for name, item in before.items():
        source = history._REVIEW["cells"][name]
        printed = Decimal(source["raw_value"]) * (1000 if source["raw_unit"] == "trillion_KES" else 1)
        assert Decimal(str(item["amount"])) == printed.quantize(Decimal(".01"), rounding=ROUND_HALF_UP)
        assert item["category"] == ("total" if name in ANNUAL_TOTALS else "tax")
        assert item["share_pct"] is None
        pair = item["annual_publication"]
        assert pair["status"] == "matched" and "dashboard" not in pair
        press, report = pair["press"], pair["report"]
        assert press["sha256"] == sha256(reviewed_pair[0]).hexdigest()
        assert press["locator"]["publication_date"] == "2024-07-08"
        assert press["locator"]["edition_sha256"] == history._REVIEW["press_edition_sha256"]
        assert press["locator"]["paragraph"] > 0 and press["locator"]["cell"] == source["field"]
        assert report["raw_value"] == press["raw_value"] == source["raw_value"]
        assert report["raw_unit"] == press["raw_unit"] == source["raw_unit"]
        assert report["locator"]["page"] == 1 and report["locator"]["box_per_thousand"] == source["box_per_thousand"]
        proof = item["qualifications"]["amount_billion_kes"]
        assert proof["status"] == "verified" and proof["identity"]["period"] == PERIOD
        assert proof["source_url"] == history.INFOGRAPHIC_URL and proof["locator"]["page"] == 1
        receipt_ids.update((pair["press_extraction_id"], pair["report_extraction_id"], proof["receipt_id"]))
    with pg() as db:
        reports = db.scalars(select(Extraction)).all()
        assert {row.id for row in reports} == receipt_ids
        assert {e.extractor for e in reports if e.source_document.url == history.PRESS_URL} == {history.PRESS_EXTRACTOR}

    nonce = history._PRESS_NONCES[0].search(reviewed_pair[0])[2]
    alternate_nonce = b"f" * len(nonce) if nonce != b"f" * len(nonce) else b"0" * len(nonce)
    fresh = reviewed_pair[0].replace(nonce, alternate_nonce)
    for replay_press in (reviewed_pair[0], fresh):
        replay, _ = historical_job(pg, tmp_path, monkeypatch, (replay_press, reviewed_pair[1]))
        assert not replay.errors and replay.items_created == replay.items_updated == 0
        assert public_release(pg, monkeypatch, PERIOD) == before
    with pg() as db:
        assert {row.id for row in db.scalars(select(Extraction)).all()} == receipt_ids


def test_historical_refusals_preserve_every_accepted_cell(pg, tmp_path, monkeypatch, reviewed_pair):
    initial, _ = historical_job(pg, tmp_path, monkeypatch, reviewed_pair)
    assert not initial.errors
    before = public_release(pg, monkeypatch, PERIOD)
    press, report = reviewed_pair
    malformed_nonce = history._PRESS_NONCES[0].sub(lambda m: m[1] + b"z" * 32 + m[3], press)
    changed_amount = press.replace(b"543.186", b"543.185")
    changed_report = report[:-1] + bytes([report[-1] ^ 1])
    for candidate, wrong in [((malformed_nonce, report), False), ((changed_amount, report), False),
                              ((press, changed_report), False), (reviewed_pair, True)]:
        result, _ = historical_job(pg, tmp_path, monkeypatch, candidate, wrong_url=wrong)
        assert result.errors and result.items_created == result.items_updated == 0
        assert public_release(pg, monkeypatch, PERIOD) == before

    for extractor, name in ((history.PRESS_EXTRACTOR, "press"), (history.REPORT_EXTRACTOR, "infographic")):
        with pg.begin() as db:
            stored = db.scalar(select(Extraction).where(Extraction.extractor == extractor))
            receipt = stored.extracted_json["response_receipt"]
            stored.extracted_json = {"response_receipt": {**receipt, "byte_check": []}}
        refused, _ = historical_job(pg, tmp_path, monkeypatch, reviewed_pair)
        assert refused.errors == [f"Previously retained KRA historical {name} receipt could not be verified"]
        assert public_release(pg, monkeypatch, PERIOD) == before
        with pg.begin() as db:
            db.scalar(select(Extraction).where(Extraction.extractor == extractor)).extracted_json = {
                "response_receipt": receipt,
            }


def test_historical_replay_refreshes_held_session_without_requalifying_other_heads(pg, tmp_path, monkeypatch, reviewed_pair):
    with pg.begin() as db:
        document = SourceDocument(country_id=1, publisher="Kenya Revenue Authority", url=history.PRESS_URL,
                                  title="Historical KRA press", fetch_date=datetime.now(timezone.utc),
                                  doc_type=DocumentType.REPORT)
        db.add(document)
        db.flush()
        db.add(RevenueBySource(fiscal_year=PERIOD, revenue_type="PAYE", category="tax",
                               amount_billion_kes=Decimal("543.20"), source_document_id=document.id,
                               meta={"basis": "published"}))
        db.add(RevenueBySource(fiscal_year=PERIOD, revenue_type="Capital Gains Tax", category="tax",
                               amount_billion_kes=Decimal("8.38"), source_document_id=document.id,
                               meta={"basis": "published"}))
        db.add(RevenueBySource(fiscal_year="FY 2024/25", revenue_type="PAYE", category="tax",
                               amount_billion_kes=Decimal("561"), source_document_id=document.id,
                               meta={"basis": "published", "annual_publication": {"status": "disputed"}}))
        db.add(RevenueBySource(fiscal_year="FY 2025/26", revenue_type="PAYE", category="tax",
                               amount_billion_kes=None, source_document_id=document.id,
                               meta={"annual_publication": {"status": "disputed"}}))
    on_year = select(RevenueBySource).where(RevenueBySource.fiscal_year == PERIOD, RevenueBySource.revenue_type == "PAYE")
    locked_scope = [public_release(pg, monkeypatch, year) for year in ("FY 2024/25", "FY 2025/26")]
    unknown = public_release(pg, monkeypatch, PERIOD)["Capital Gains Tax"]
    with pg.begin() as stale:
        held = stale.scalar(on_year)
        initial_url = held.source_document.url
        peer, _ = historical_job(pg, tmp_path, monkeypatch, reviewed_pair)
        assert not peer.errors and peer.items_created == 7 and peer.items_updated == 1
        accepted = public_release(pg, monkeypatch, PERIOD)
        assert held.amount_billion_kes == Decimal("543.20") and initial_url == history.PRESS_URL
        retry, _ = historical_job(pg, tmp_path, monkeypatch, reviewed_pair, session=stale)
        assert not retry.errors and retry.items_created == retry.items_updated == 0
    after = public_release(pg, monkeypatch, PERIOD)
    assert after == accepted
    assert after["PAYE"]["amount"] == 543.19
    assert after["PAYE"]["qualifications"]["amount_billion_kes"]["status"] == "verified"
    assert after["Capital Gains Tax"] == unknown
    assert after["Capital Gains Tax"]["qualifications"]["amount_billion_kes"]["status"] != "verified"
    assert [public_release(pg, monkeypatch, year) for year in ("FY 2024/25", "FY 2025/26")] == locked_scope
