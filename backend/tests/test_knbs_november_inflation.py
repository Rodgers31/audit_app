"""Exact KNBS November CPI publication and parser boundary checks."""

from contextlib import nullcontext
from hashlib import sha256
import os
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

from seeding import knbs_november_inflation as report
from seeding.config import SeedingSettings
from seeding.http_client import SeedingHttpClient
from services.receipt_store import LocalReceiptStore
from services.response_receipts import receipt_is_sealed


class Page:
    def __init__(self, text, regions=None, words=None):
        self.text = text
        self.regions = regions or {}
        self.words = words or []

    def extract_text(self):
        return self.text

    def crop(self, bbox):
        return self.regions[bbox]

    def extract_words(self):
        return self.words


@pytest.fixture
def reviewed_layout(monkeypatch):
    body = b"%PDF-1.7\nsynthetic reviewed layout\n%%EOF\n"
    monkeypatch.setattr(report, "NOVEMBER_BYTES", len(body))
    monkeypatch.setattr(report, "NOVEMBER_SHA256", sha256(body).hexdigest())
    cover = Page("THE KENYA CONSUMER PRICE INDEX AND\nINFLATION REPORT\nReleased on: 30th November 2026\nCONTACT PERSON:")
    narrative = Page(
        "The base period for comparison, which for the current CPI is February 2019.\n"
        "As presented in Figure 1, the overall index increased from 157.60 in October 2026 to\n"
        "158.30 in November 2026, resulting in a monthly inflation rate of 0.4 per cent. The year-\n"
        "on-year inflation stood at 7.6 per cent in November 2026 as shown in Figure 2."
    )
    footer = (0, 745, 612, 792)
    chart = (110, 76, 586, 322)
    labels = [*(f"{146 + i}.00" for i in range(11)), "157.60", "158.30"]
    figure = Page("Figure 1: Overall CPI, November 2025 – November 2026\n",
                  {footer: Page("2"), chart: Page("", words=[{"x0": i, "text": value}
                                                             for i, value in enumerate(labels)])})
    table = Page(
        "Table 1: One and Twelve-Month Percentage Changes in the Consumer Price Indices\n"
        "Total 100.0000 0.4 7.6\n3",
        {footer: Page("3"),
         (414, 75, 495, 152): Page("% Change on last month (November 2026 / October 2026)"),
         (495, 75, 588, 152): Page("% Change on same month of the previous year November 2026 /November 2025)")},
    )
    pages = [cover, Page(""), narrative, figure, table, *[Page("") for _ in range(9)]]
    monkeypatch.setattr(report.pdfplumber, "open", lambda _: nullcontext(SimpleNamespace(pages=pages)))
    return body, pages


def _acquire(tmp_path, body, *, handler=None, store=None):
    if handler is None:
        def handler(request):
            assert request.method == "GET" and str(request.url) == report.NOVEMBER_URL
            return httpx.Response(200, headers={"content-type": "application/pdf"}, content=body)

    if store is None:
        store = LocalReceiptStore(tmp_path)
    with SeedingHttpClient(SeedingSettings(), client=httpx.Client(transport=httpx.MockTransport(handler)),
                           receipt_store=store) as client:
        return report.acquire_november_release(client)


def _assert_publication(records):
    assert [(row["indicator_type"], row["value"], row["unit"]) for row in records] == [
        ("inflation_rate_12m", "7.6", "percent"),
        ("inflation_rate_mom", "0.4", "percent"),
        ("cpi", "158.30", "index_2019_02_100"),
    ]
    assert [row.get("base_period") for row in records] == [None, None, "2019-02"]
    cells = [row["source_evidence"][0] for row in records]
    assert [cell["locator"] for cell in cells] == [report.YOY_LOCATOR, report.MOM_LOCATOR, report.INDEX_LOCATOR]
    assert [cell["identity"]["dimensions"] for cell in cells] == [{}, {}, {"base_period": "2019-02"}]
    assert all(all(cell["checks"].values()) for cell in cells)
    assert all(cell["_response_receipt"] is cells[0]["_response_receipt"] for cell in cells)
    for row, cell in zip(records, cells, strict=True):
        assert row["date"] == row["release_date"] == "2026-11-30"
        assert row["frequency"] == "monthly" and row["reference_month"] == "2026-11"
        assert cell["identity"]["basis"] == row["observation_basis"] == "actual"
        receipt = cell["_response_receipt"]
        assert receipt_is_sealed(receipt)
        assert cell["receipt"] == {"digest": report.NOVEMBER_SHA256}
        assert receipt["digest"] == receipt["storage_key"] == report.NOVEMBER_SHA256
        assert receipt["request"] == {"method": "GET", "url": report.NOVEMBER_URL}
        assert receipt["parser_version"] == report.PARSER_VERSION
        assert [item["locator"] for item in receipt["observations"]] == [c["locator"] for c in cells]


def test_one_http_acquisition_preserves_three_distinct_observation_identities(tmp_path, reviewed_layout):
    body, _ = reviewed_layout
    _assert_publication(_acquire(tmp_path, body))


@pytest.mark.parametrize("change,error", [
    ("cover_month", "release date"),
    ("reference_base", "reference base"),
    ("wrong_rate_period", "narrative comparison"),
    ("wrong_table_heading", "comparison columns"),
    ("swapped_totals", "do not agree"),
    ("duplicate_total", "one national Total"),
    ("wrong_index_bar", "do not agree"),
])
def test_layout_requires_exact_date_basis_and_column_agreement(tmp_path, reviewed_layout, change, error):
    body, pages = reviewed_layout
    if change == "cover_month":
        pages[0].text = pages[0].text.replace("November 2026", "October 2026")
    elif change == "reference_base":
        pages[2].text = pages[2].text.replace("February 2019", "February 2018")
    elif change == "wrong_rate_period":
        pages[2].text = pages[2].text.replace("year-\non-year", "month-on-month")
    elif change == "wrong_table_heading":
        pages[4].regions[(414, 75, 495, 152)].text = "% Change on last month (November 2026 / September 2026)"
    elif change == "swapped_totals":
        pages[4].text = pages[4].text.replace("0.4 7.6", "7.6 0.4")
    elif change == "duplicate_total":
        pages[4].text += "\nTotal 100.0000 0.4 7.6"
    else:
        pages[3].regions[(110, 76, 586, 322)].words[-1]["text"] = "158.31"
    with pytest.raises(report.NovemberReleaseRefused, match=error):
        _acquire(tmp_path, body)


def test_changed_bytes_and_non_pdf_refused(tmp_path, reviewed_layout):
    body, _ = reviewed_layout
    with pytest.raises(report.NovemberReleaseRefused, match="reviewed edition"):
        _acquire(tmp_path, body.replace(b"synthetic", b"rewritten"))

    def non_pdf(_):
        return httpx.Response(200, headers={"content-type": "text/html"}, content=body)

    with pytest.raises(report.NovemberReleaseRefused, match="source or media type"):
        _acquire(tmp_path, body, handler=non_pdf)


def test_same_publisher_redirect_to_unreviewed_url_refused(tmp_path, reviewed_layout):
    body, _ = reviewed_layout

    def redirect(request):
        if str(request.url) == report.NOVEMBER_URL:
            return httpx.Response(302, headers={"location": "/other-edition.pdf"})
        return httpx.Response(200, headers={"content-type": "application/pdf"}, content=body)

    with pytest.raises(report.NovemberReleaseRefused, match="source or media type"):
        _acquire(tmp_path, body, handler=redirect)


def test_unretained_http_bytes_cannot_acquire_publication(tmp_path, reviewed_layout):
    body, _ = reviewed_layout

    def unavailable(_):
        raise OSError("test receipt storage unavailable")

    with pytest.raises(report.NovemberReleaseRefused, match="bytes were not retained"):
        _acquire(tmp_path, body, store=SimpleNamespace(put=unavailable))


def test_exact_retained_publisher_pdf_replays_with_real_layout(tmp_path):
    path = os.environ.get("KNBS_NOVEMBER_TEST_PDF")
    if not path:
        pytest.skip("Set KNBS_NOVEMBER_TEST_PDF to the retained exact November publisher PDF")
    _assert_publication(_acquire(tmp_path, Path(path).read_bytes()))
