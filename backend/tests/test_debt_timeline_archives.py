"""Historical CBK debt continues to require its own source receipt."""
import hashlib
import json
from datetime import date
from decimal import Decimal

import httpx
import pytest

from seeding.config import SeedingSettings
from seeding.domains.debt_timeline import fetcher
from seeding.domains.national_debt import cbk_bulletin
from seeding.http_client import SeedingHttpClient
from services.receipt_store import LocalReceiptStore


@pytest.mark.parametrize("case", ["approved", "changed_bytes", "wrong_month", "unavailable", "explicit"])
@pytest.mark.parametrize("migrated", [False, True])
def test_archives_fill_only_missing_years_with_verified_december_stock(tmp_path, monkeypatch, case, migrated):
    from seeding.cbk_catalogue import CBK_DOCUMENT_PREFIX

    latest_url = "https://www.centralbank.go.ke/uploads/statistical_bulletin/latest.pdf"
    archive_url = (CBK_DOCUMENT_PREFIX if migrated else
                   "https://www.centralbank.go.ke/uploads/statistical_bulletin/") + "archive.pdf"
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


def test_migrated_archive_inventory_uses_current_exact_publisher_files():
    from seeding.source_plan import SourcePlan, health_source_lines

    inventory = health_source_lines(SourcePlan(("debt_timeline", "national_debt"), False, False))
    assert (
        "debt_timeline bulletins/national_debt bulletins|"
        "https://centralbank.go.ke/publications/releases/statistical-bulletin/|true|cbk_bulletins"
    ) in inventory
    urls = [entry.split("|")[1] for entry in inventory.splitlines()
            if "CBK historical balances" in entry]
    assert urls == [
        "https://centralbank.go.ke/wp-content/uploads/documents/42832087_December-2022-.pdf",
        "https://centralbank.go.ke/wp-content/uploads/documents/2067904522_Statistical-Bulletin-Dec1-2018.pdf",
        "https://centralbank.go.ke/wp-content/uploads/documents/1380322640_December-2014.pdf",
    ]


@pytest.mark.parametrize("case", ["current", "ambiguous", "off_origin", "paginated"])
def test_cbk_catalogue_qualifies_only_one_recent_official_edition(case):
    from seeding.cbk_catalogue import CBK_DOCUMENT_PREFIX, latest_cbk_bulletin

    recent = CBK_DOCUMENT_PREFIX + "75890805_Statistical-Bulletin-June-2026.pdf"
    earlier = CBK_DOCUMENT_PREFIX + "Statistical-Bulletin-December-2025.pdf"
    entries = [earlier, recent]
    if case == "ambiguous":
        entries.append(CBK_DOCUMENT_PREFIX + "Statistical-Bulletin-June-2026.pdf")
    elif case == "off_origin":
        entries = [url.replace("centralbank.go.ke", "other.example") for url in entries]
    rows = "".join(f'<tr><td><a href="{url}">View</a><a href="{url}">Download</a></td></tr>'
                   for url in entries)
    body = json.dumps({"success": True, "data": {
        "rows": rows, "pagination": "2" if case == "paginated" else "",
    }}).encode()
    if case == "current":
        assert latest_cbk_bulletin(body, date(2026, 12, 5)) == recent
    else:
        with pytest.raises(ValueError):
            latest_cbk_bulletin(body, date(2026, 12, 5))


def test_publisher_widget_alias_and_explicit_bulletin_still_follow_their_native_paths(monkeypatch):
    from seeding.cbk_catalogue import CBK_CATALOGUE_URL, CBK_LEGACY_CATALOGUE_URL, CBK_DOCUMENT_PREFIX
    from seeding.source_plan import SourcePlan, health_source_lines

    url = CBK_DOCUMENT_PREFIX + "75890805_Statistical-Bulletin-June-2026.pdf"
    monkeypatch.setattr("seeding.cbk_catalogue.discover_cbk_bulletin", lambda: url)
    settings = SeedingSettings(_env_file=None, cbk_statistical_bulletin_page_url=CBK_LEGACY_CATALOGUE_URL)
    assert cbk_bulletin._discover_bulletin_url(None, settings) == url
    plan = SourcePlan(("debt_timeline",), False, False)
    assert f"|{CBK_CATALOGUE_URL}|true|cbk_bulletins" in health_source_lines(plan, settings)
    pinned = settings.model_copy(update={"cbk_statistical_bulletin_url": url})
    assert f"configured bulletin|{url}|true" in health_source_lines(plan, pinned)
    assert "cbk_bulletins" not in health_source_lines(plan, pinned)
