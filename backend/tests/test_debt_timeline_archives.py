"""Historical CBK debt continues to require its own source receipt."""
import hashlib
from decimal import Decimal

import httpx
import pytest

from seeding.config import SeedingSettings
from seeding.domains.debt_timeline import fetcher
from seeding.domains.national_debt import cbk_bulletin
from seeding.http_client import SeedingHttpClient
from services.receipt_store import LocalReceiptStore


@pytest.mark.parametrize("case", ["approved", "changed_bytes", "wrong_month", "unavailable", "explicit"])
def test_archives_fill_only_missing_years_with_verified_december_stock(tmp_path, monkeypatch, case):
    latest_url = "https://www.centralbank.go.ke/uploads/statistical_bulletin/latest.pdf"
    archive_url = "https://www.centralbank.go.ke/uploads/statistical_bulletin/archive.pdf"
    approved_bytes = b"%PDF-1.7\nreviewed archive\n%%EOF"
    responses = []

    def publisher(request):
        url = str(request.url)
        responses.append(url)
        if url == latest_url:
            body = b"%PDF-1.7\nlatest edition\n%%EOF"
        else:
            assert url == archive_url
            if case == "unavailable":
                return httpx.Response(404)
            body = approved_bytes + b"\n" if case == "changed_bytes" else approved_bytes
        return httpx.Response(200, headers={"content-type": "application/pdf"}, content=body)

    def extract(body):
        if b"latest edition" in body:
            return cbk_bulletin._located_text(
                "Shillings million\n2022/2023\nDecember 100 200 300", 42)
        month = "November" if case == "wrong_month" else "December"
        return cbk_bulletin._located_text(
            f"Shillings million\n2021/2022\n{month} 30 40 70\n"
            "2022/2023\nDecember 111 222 333\n2020/2021\nDecember 1 2 3", 56)

    monkeypatch.setattr(cbk_bulletin, "_discover_bulletin_url", lambda *_: latest_url)
    monkeypatch.setattr(cbk_bulletin, "_find_public_debt_page_text", extract)
    monkeypatch.setattr(fetcher, "_CBK_ARCHIVES", {
        archive_url: (hashlib.sha256(approved_bytes).hexdigest(), 2021, 2022),
    })
    settings = SeedingSettings(_env_file=None, storage_path=tmp_path,
                               cbk_statistical_bulletin_url=latest_url if case == "explicit" else None)
    with SeedingHttpClient(settings,
            client=httpx.Client(transport=httpx.MockTransport(publisher)),
            receipt_store=LocalReceiptStore(tmp_path / "receipts")) as client:
        payload, applied = fetcher._overlay_cbk_public_debt(
            {"timeline": [{"year": 2021, "total": 1}, {"year": 2022, "total": 2}]}, client, settings)

    older, latest = payload["timeline"]
    assert [older["year"], latest["year"]] == [2021, 2022]
    assert latest["total"] == Decimal("0.3")
    assert latest["source_url"] == latest_url
    assert responses == ([latest_url] if case == "explicit" else [latest_url, archive_url])
    if case == "approved":
        assert applied == 2
        assert older["total"] == Decimal("0.07")
        assert older["source_url"] == archive_url
        assert all(item["locator"]["cell"].startswith("2021-12 / ") for item in older["source_evidence"])
    else:
        assert applied == 1
        assert older == {"year": 2021, "total": 1}
