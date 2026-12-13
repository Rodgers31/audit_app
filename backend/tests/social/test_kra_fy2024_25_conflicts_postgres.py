"""Retain an archival publisher disagreement without changing accepted revenue."""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import datetime, timezone
from decimal import Decimal
from hashlib import sha256
from io import BytesIO
import os
from pathlib import Path
from threading import Barrier

import httpx
from PIL import Image
import pytest
from sqlalchemy import select

from models import DocumentType, Extraction, RevenueBySource, SourceDocument
from scripts import register_kra_fy2024_25_conflicts as conflict
from services.receipt_store import LocalReceiptStore
from test_kra_annual_publication_postgres import public_release
from test_kra_public_replacements_postgres import collect, pg  # noqa: F401

PRESS_AMOUNTS = {"PAYE": "560.963", "Corporation Tax": "304.833"}
REPORT_AMOUNTS = {"PAYE": "560.945", "Corporation Tax": "301.809"}


@pytest.fixture(params=("controlled", "publisher"))
def pair(request, monkeypatch):
    if request.param == "publisher":
        directory = os.getenv("KRA_FY2425_ARTIFACT_DIR")
        if not directory:
            pytest.skip("Set KRA_FY2425_ARTIFACT_DIR to replay the retained KRA originals")
        path = Path(directory)
        return (path / "press.html").read_bytes(), (path / "infographic.pdf").read_bytes()
    paragraphs = "".join(
        f"<p>{cell['press_prefix']} collected Kshs. {PRESS_AMOUNTS[name]} Billion.</p>"
        for name, cell in conflict._REVIEW["cells"].items()
    )
    skeleton = ('<div class="blog-content">' + paragraphs + '</div>'
                '<div class="bottom-wrapper"><p>PRESS RELEASE 10/07/2025</p></div>'
                '<input id="token" type="hidden" name="%s" value="1" />'
                '<script type="application/json">{"csrf.token":"%s"}</script>')
    canonical = (skeleton % ("0" * 32, "0" * 32)).encode()
    press = (skeleton % ("a" * 32, "a" * 32)).encode()
    buffer = BytesIO()
    Image.new("RGB", (18, 18), "white").save(buffer, format="PDF")
    report = buffer.getvalue()
    monkeypatch.setattr(conflict, "_REVIEW", {
        **conflict._REVIEW, "press_edition_sha256": sha256(canonical).hexdigest(),
        "infographic_sha256": sha256(report).hexdigest(), "infographic_bytes": len(report),
    })
    return press, report


def acquire(pair, tmp_path, *, alias=False):
    requests = []

    class Publisher:
        receipt_store = LocalReceiptStore(tmp_path / "originals")

        def get(self, url, **options):
            assert options["allowed_hosts"] == {"www.kra.go.ke"} and options["cache"] is False
            requests.append(url)
            body, media = {
                conflict.PRESS_URL: (pair[0], "text/html"),
                conflict.INFOGRAPHIC_URL: (pair[1], "application/pdf"),
            }[url]
            delivery = url + "?other=edition" if alias else url
            return httpx.Response(200, content=body, headers={"content-type": media},
                                  request=httpx.Request("GET", delivery))

    artifacts = conflict.acquire(Publisher())
    assert requests == [conflict.PRESS_URL, conflict.INFOGRAPHIC_URL]
    return artifacts


def seed(pg, *, missing=False):
    with pg.begin() as db:
        press = SourceDocument(country_id=1, publisher=conflict.PUBLISHER,
                               title="Existing KRA press title", url=conflict.PRESS_URL,
                               doc_type=DocumentType.REPORT, fetch_date=datetime.now(timezone.utc),
                               meta={"prior_receipt_marker": "preserve"})
        db.add(press)
        db.flush()
        for period, name, amount in (
            (conflict.PERIOD, "PAYE", "561.00"),
            (conflict.PERIOD, "Corporation Tax", "304.80"),
            (conflict.PERIOD, "VAT", "327.30"),
            ("FY 2023/24", "PAYE", "543.19"),
            ("FY 2025/26", "PAYE", "598.81"),
        ):
            if missing and period == conflict.PERIOD and name == "Corporation Tax":
                continue
            db.add(RevenueBySource(fiscal_year=period, revenue_type=name, source_document_id=press.id,
                                   category="tax", amount_billion_kes=Decimal(amount),
                                   meta={"basis": "published", "case": f"{period}-{name}"}))
        return press.id


def test_disclosed_conflicts_preserve_amount_source_and_every_other_public_row(pg, monkeypatch, tmp_path, pair):
    press_id = seed(pg)
    artifacts = acquire(pair, tmp_path)
    before = {period: public_release(pg, monkeypatch, period)
              for period in ("FY 2023/24", conflict.PERIOD, "FY 2025/26")}
    preview = conflict.register(None, artifacts)
    with pg() as db:
        assert db.scalars(select(Extraction)).all() == []
    assert set(preview) == set(PRESS_AMOUNTS)
    with pg.begin() as db:
        registered = conflict.register(db, artifacts, apply=True)
    assert {x["disposition"] for x in registered.values()} == {"recorded"}
    after = public_release(pg, monkeypatch, conflict.PERIOD)
    for name, row in after.items():
        if name not in PRESS_AMOUNTS:
            assert row == before[conflict.PERIOD][name]
            continue
        patch = row["annual_publication"]
        assert {**row, "annual_publication": None} == before[conflict.PERIOD][name]
        assert patch["status"] == "disputed"
        assert patch["press"]["raw_value"] == PRESS_AMOUNTS[name]
        assert patch["report"]["raw_value"] == REPORT_AMOUNTS[name]
        assert patch["press"]["locator"]["publication_date"] == "2025-07-10"
        assert patch["report"]["locator"]["page"] == 1
        assert patch["report"]["raw_unit"] == patch["press"]["raw_unit"] == "billion_KES"
        assert patch["press"]["sha256"] == sha256(pair[0]).hexdigest()
        assert patch["report"]["sha256"] == sha256(pair[1]).hexdigest()
        assert patch["press"]["url"] == conflict.PRESS_URL and patch["report"]["url"] == conflict.INFOGRAPHIC_URL
    for period in ("FY 2023/24", "FY 2025/26"):
        assert public_release(pg, monkeypatch, period) == before[period]
    with pg() as db:
        doc = db.get(SourceDocument, press_id)
        assert doc.title == "Existing KRA press title" and doc.meta == {"prior_receipt_marker": "preserve"}
        assert len(db.scalars(select(Extraction)).all()) == 2
    nonce = conflict.historical_annual._PRESS_NONCES[0].search(pair[0])[2]
    new_nonce = b"f" * 32 if nonce != b"f" * 32 else b"0" * 32
    repeat = acquire((pair[0].replace(nonce, new_nonce), pair[1]), tmp_path)
    with pg.begin() as db:
        assert {x["disposition"] for x in conflict.register(db, repeat, apply=True).values()} == {"unchanged"}
        assert len(db.scalars(select(Extraction)).all()) == 2
    assert public_release(pg, monkeypatch, conflict.PERIOD) == after


def test_refuses_different_edition_and_missing_head_without_writes(pg, monkeypatch, tmp_path, pair):
    seed(pg, missing=True)
    artifacts = acquire(pair, tmp_path)
    for changed, alias in (
        ((pair[0].replace(b"560.963", b"560.962"), pair[1]), False),
        ((pair[0], pair[1] + b"changed"), False),
        (pair, True),
    ):
        with pytest.raises(ValueError):
            acquire(changed, tmp_path, alias=alias)
    with pg.begin() as db:
        with pytest.raises(ValueError, match="exact reviewed"):
            conflict.register(db, replace(artifacts, fiscal_year="FY 2025/26"), apply=True)
        with pytest.raises(ValueError, match="Both existing"):
            conflict.register(db, artifacts, apply=True)
        assert db.scalars(select(Extraction)).all() == []

def test_normal_press_replay_keeps_disclosure_and_tampered_receipt_is_refused(pg, monkeypatch, tmp_path, pair):
    artifacts = acquire(pair, tmp_path)
    assert not collect(pg, tmp_path, monkeypatch).errors
    before = public_release(pg, monkeypatch, conflict.PERIOD)
    with pg.begin() as db:
        conflict.register(db, artifacts, apply=True)
    assert not collect(pg, tmp_path, monkeypatch).errors
    after = public_release(pg, monkeypatch, conflict.PERIOD)
    assert after["PAYE"]["amount"] == before["PAYE"]["amount"]
    assert after["PAYE"]["annual_publication"]["status"] == "disputed"

    with pg.begin() as db:
        receipt = db.scalar(select(Extraction).where(
            Extraction.extractor == conflict.historical_annual.REPORT_EXTRACTOR
        ))
        manifest = receipt.extracted_json["response_receipt"]
        receipt.extracted_json = {"response_receipt": {**manifest, "observations": []}}
    with pg.begin() as db:
        with pytest.raises(ValueError, match="receipt differs"):
            conflict.register(db, artifacts, apply=True)
    assert public_release(pg, monkeypatch, conflict.PERIOD) == after


def test_peer_registrations_share_the_same_receipts(pg, tmp_path, pair):
    seed(pg)
    original = acquire(pair, tmp_path)
    barrier = Barrier(2)

    def worker():
        with pg.begin() as db:
            barrier.wait(timeout=5)
            return conflict.register(db, original, apply=True)

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(worker), pool.submit(worker)]
        outputs = [future.result(timeout=10) for future in futures]
    assert sorted(next(iter(result.values()))["disposition"] for result in outputs) == ["recorded", "unchanged"]
    for name in PRESS_AMOUNTS:
        assert outputs[0][name]["comparison"] == outputs[1][name]["comparison"]
    with pg() as db:
        assert len(db.scalars(select(Extraction)).all()) == 2
