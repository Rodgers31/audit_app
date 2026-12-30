"""Offline discovery, layout and receipt checks for monthly KNBS CPI."""

from contextlib import nullcontext
from datetime import date
from hashlib import sha256
import os
from pathlib import Path
from types import SimpleNamespace

import httpx
import pdfplumber
import pytest

from seeding import knbs_monthly_inflation as monthly
from seeding.config import SeedingSettings
from seeding.http_client import SeedingHttpClient
from services import response_receipts
from services.receipt_store import LocalReceiptStore

MONTH = date(2026, 12, 1)
POST = monthly.canonical_post(MONTH)
PDF = monthly.ROOT + "/wp-content/uploads/2026/12/Kenya-Consumer-Price-Indices-and-Inflation-Rates-December-2026.pdf"
FOOTER = (0, 745, 612, 792)
CHART = (110, 76, 586, 322)
MONTHLY_COLUMN = (414, 75, 495, 152)
ANNUAL_COLUMN = (495, 75, 588, 152)


def _page(url, content):
    return f'<html><head><link rel="canonical" href="{url}"></head><body>{content}</body></html>'.encode()


def _card(title, url):
    return f'<a href="{url}">Consumer Price Indices and Inflation Rates – {title}</a>'


def _post(*links):
    downloads = "".join(f'<a href="{link}">Download PDF</a>' for link in links)
    return _page(POST, f"<h1>Consumer Price Indices and Inflation Rates – December 2026</h1>{downloads}")


def _client(tmp_path, callback, *, store=None):
    return SeedingHttpClient(
        SeedingSettings(max_retries=1),
        client=httpx.Client(transport=httpx.MockTransport(callback)),
        receipt_store=store if store is not None else LocalReceiptStore(tmp_path),
    )


class Page:
    width = 612
    height = 792

    def __init__(self, text, *, regions=None, words=None):
        self.text = text
        self.regions = regions or {}
        self.words = words or []

    def extract_text(self):
        return self.text

    def crop(self, coordinates):
        return self.regions[coordinates]

    def extract_words(self, **_):
        return self.words


@pytest.fixture
def december(monkeypatch):
    cover = Page("THE KENYA CONSUMER PRICE INDEX AND INFLATION REPORT Released on: 2nd January 2027 Annex")
    summary = Page(
        "The base period for comparison, which for the current CPI is February 2019. "
        "As presented in Figure 1, the overall index increased from 158.30 in November 2026 "
        "to 159.09 in December 2026, resulting in a monthly inflation rate of 0.5 per cent. "
        "The year-on-year inflation stood at 7.5 per cent in December 2026 as shown in Figure 2.",
        regions={FOOTER: Page("1")},
    )
    index_labels = ["148.02", *(f"{number}.00" for number in range(149, 159)), "158.30", "159.09"]
    chart = Page("Figure 1: Overall CPI, December 2025 – December 2026", regions={
        FOOTER: Page("2"),
        CHART: Page("", words=[{"x0": 116 + index * 33, "text": text} for index, text in enumerate(index_labels)]),
    })
    rates = Page(
        "Table 1: One and Twelve-Month Percentage Changes in the Consumer Price Indices\nTotal 100.0000 0.5 7.5",
        regions={
            FOOTER: Page("3"),
            MONTHLY_COLUMN: Page("% Change on last month (December 2026 / November 2026)"),
            ANNUAL_COLUMN: Page("% Change on same month of the previous year (December 2026 / December 2025)"),
        },
    )
    pages = [cover, Page("Contents"), summary, chart, rates]
    monkeypatch.setattr(pdfplumber, "open", lambda _: nullcontext(SimpleNamespace(pages=pages)))
    monkeypatch.setattr(response_receipts, "now_iso", lambda: "2027-01-02T12:00:00+00:00")
    return b"%PDF-1.7\ncontrolled monthly CPI layout\n%%EOF\n", pages


def test_catalogue_deduplicates_links_and_ignores_calendar_date_labels():
    catalogue = _page(monthly.CATALOGUE_URL,
                      _card("November 2026", monthly.canonical_post(date(2026, 11, 1)))
                      + _card("December 2026", POST) * 2
                      + "<time>31-Dec-2026</time><p>Consumer Price Index (December, 2026)</p>")
    assert monthly._latest_month(catalogue, date(2027, 1, 2)) == MONTH
    assert monthly._publication_link(_post(PDF, PDF), MONTH) == PDF


@pytest.mark.parametrize("competing", [
    "https://example.invalid/reports/consumer-price-indices-and-inflation-rates-december-2026/",
    POST + "?edition=2",
    monthly.canonical_post(date(2026, 11, 1)),
])
def test_latest_named_month_refuses_distinct_or_noncanonical_candidates(competing):
    html = _page(monthly.CATALOGUE_URL, _card("December 2026", POST) + _card("December 2026", competing))
    with pytest.raises(monthly.KnbsMonthlyRefused, match="future, ambiguous or not canonical"):
        monthly._latest_month(html, date(2027, 1, 2))


def test_future_catalogue_candidate_and_wrong_post_month_refuse():
    html = _page(monthly.CATALOGUE_URL, _card("December 2026", POST))
    with pytest.raises(monthly.KnbsMonthlyRefused, match="future"):
        monthly._latest_month(html, date(2026, 11, 30))
    with pytest.raises(monthly.KnbsMonthlyRefused, match="heading"):
        monthly._publication_link(_post(PDF).replace(b"December 2026</h1>", b"November 2026</h1>"), MONTH)


@pytest.mark.parametrize("link", [
    PDF.replace("www.knbs.or.ke", "example.invalid"),
    PDF.replace("December-2026.pdf", "November-2026.pdf"),
    PDF + "?download=1",
])
def test_official_post_refuses_wrong_pdf_origin_month_or_target(link):
    with pytest.raises(monthly.KnbsMonthlyRefused, match="selected report month"):
        monthly._publication_link(_post(link), MONTH)


@pytest.mark.parametrize(("fault", "message"), [
    ("rebased", "February 2019 base"),
    ("geometry", "page geometry"),
    ("wrong_narrative_month", "narrative month"),
    ("wrong_table_witness_month", "reporting columns"),
    ("wrong_annual_chart_witness", "do not reconcile"),
])
def test_contextual_pdf_refusals(december, fault, message):
    body, pages = december
    if fault == "rebased":
        pages[2].text = pages[2].text.replace("February 2019", "January 2026")
    elif fault == "geometry":
        pages[4].width = 595
    elif fault == "wrong_narrative_month":
        pages[2].text = pages[2].text.replace("November 2026", "October 2026")
    elif fault == "wrong_table_witness_month":
        pages[4].regions[ANNUAL_COLUMN].text = pages[4].regions[ANNUAL_COLUMN].text.replace(
            "December 2025", "November 2025",
        )
    else:
        pages[3].regions[CHART].words[0]["text"] = "150.02"
    with pytest.raises(monthly.KnbsMonthlyRefused, match=message):
        monthly._parse_report(body, MONTH)


def _assert_receipt(result, store, body, url, expected):
    digest = sha256(body).hexdigest()
    assert result.pdf_url == url
    assert tuple(record["value"] for record in result.records) == expected
    cells = [record["source_evidence"][0] for record in result.records]
    receipt = cells[0]["_response_receipt"]
    assert response_receipts.receipt_is_sealed(receipt)
    assert all(cell["_response_receipt"] is receipt and cell["receipt"] == {"digest": digest} for cell in cells)
    assert receipt["request"] == {"method": "GET", "url": url}
    assert receipt["request_url"] == receipt["response_url"] == url
    assert receipt["digest"] == receipt["storage_key"] == digest
    assert receipt["byte_size"] == len(body) and store.read(digest) == body
    assert [observation["locator"] for observation in receipt["observations"]] == [cell["locator"] for cell in cells]
    assert [cell["identity"]["dimensions"] for cell in cells] == [{}, {}, {"base_period": "2019-02"}]


def test_acquisition_keeps_reference_release_and_three_witness_months_separate(tmp_path, december):
    body, _ = december
    delayed_url = PDF.replace("/2026/12/", "/2027/01/")
    seen = []

    def serve(request):
        seen.append((request.method, str(request.url)))
        return httpx.Response(200, headers={"content-type": "application/pdf"}, content=body)

    store = LocalReceiptStore(tmp_path)
    with _client(tmp_path, serve, store=store) as client:
        result = monthly.acquire_report(client, MONTH, _post(delayed_url))
    assert seen == [("GET", delayed_url)]
    assert result.month == MONTH and result.release_date == date(2027, 1, 2)
    assert all(row["date"] == "2026-12-31" and row["release_date"] == "2027-01-02" for row in result.records)
    _assert_receipt(result, store, body, delayed_url, ("7.5", "0.5", "159.09"))


def test_redirect_and_unretained_bytes_refuse(tmp_path, december):
    body, _ = december

    def serve(request):
        return httpx.Response(200, headers={"content-type": "application/pdf"}, content=body)

    def redirect(request):
        if str(request.url) == PDF:
            return httpx.Response(302, headers={"location": "/different-edition.pdf"})
        return serve(request)

    def unavailable(_):
        raise OSError("owned fixture storage unavailable")

    with _client(tmp_path, redirect) as client:
        with pytest.raises(monthly.KnbsMonthlyRefused, match="HTTP identity"):
            monthly.acquire_report(client, MONTH, _post(PDF))
    with _client(tmp_path, serve, store=SimpleNamespace(put=unavailable)) as client:
        with pytest.raises(monthly.KnbsMonthlyRefused, match="original publisher bytes"):
            monthly.acquire_report(client, MONTH, _post(PDF))


def test_future_cover_refuses_even_when_current_month_is_eligible(tmp_path, december):
    body, pages = december
    pages[0].text = pages[0].text.replace("2nd January", "3rd January")

    def serve(request):
        assert str(request.url) == PDF
        return httpx.Response(200, headers={"content-type": "application/pdf"}, content=body)

    with _client(tmp_path, serve) as client:
        with pytest.raises(monthly.KnbsMonthlyRefused, match="publication day"):
            monthly.acquire_report(client, MONTH, _post(PDF))


def test_matching_bytes_do_not_admit_receipt_from_another_url(tmp_path, december, monkeypatch):
    body, _ = december
    store = LocalReceiptStore(tmp_path)
    other_url = PDF.replace("December-2026.pdf", "November-2026.pdf")
    other_response = httpx.Response(200, request=httpx.Request("GET", other_url),
                                    headers={"content-type": "application/pdf"}, content=body)
    other_receipt = response_receipts.copy_receipt(
        response_receipts.capture_response(other_response, store, source_kind="pdf"),
        parser_version=monthly.PARSER,
    )
    monkeypatch.setattr(monthly, "receipt_for_response", lambda *_: other_receipt)

    def serve(request):
        assert str(request.url) == PDF
        return httpx.Response(200, headers={"content-type": "application/pdf"}, content=body)

    with _client(tmp_path, serve, store=store) as client:
        with pytest.raises(monthly.KnbsMonthlyRefused, match="receipt|origin"):
            monthly.acquire_report(client, MONTH, _post(PDF))


@pytest.mark.parametrize(("name", "month", "release", "values", "digest"), [
    ("october", date(2026, 10, 1), date(2026, 10, 30), ("7.3", "0.7", "157.60"),
     "907cd14ca170470d70c2f230e069bf4ab9c1f4518e0fd1b536aa52e42e78142d"),
    ("november", date(2026, 11, 1), date(2026, 11, 30), ("7.6", "0.4", "158.30"),
     "7ba7dd6c4dbdb6dc109591642e373edfed5107506f50d02096d243628585ae49"),
])
def test_exact_retained_knbs_pdf_acquires_real_rows_without_network(tmp_path, name, month, release, values, digest):
    location = os.environ.get("KNBS_MONTHLY_TEST_ARTIFACT_DIR")
    if not location:
        pytest.skip("Set KNBS_MONTHLY_TEST_ARTIFACT_DIR to the checked October/November source artifacts")
    root = Path(location)
    archive = (root / "archive.html").read_bytes()
    post = (root / f"{name}.html").read_bytes()
    body = (root / f"{name}.pdf").read_bytes()
    assert sha256(body).hexdigest() == digest
    assert monthly._latest_month(archive, date(2026, 12, 12)) == date(2026, 11, 1)
    url = monthly._publication_link(post, month)

    def serve(request):
        assert request.method == "GET" and str(request.url) == url
        return httpx.Response(200, headers={"content-type": "application/pdf"}, content=body)

    store = LocalReceiptStore(tmp_path)
    with _client(tmp_path, serve, store=store) as client:
        result = monthly.acquire_report(client, month, post)
    assert result.release_date == release
    assert result.month == month
    assert all(row["date"] == monthly.observation_day(month).isoformat() for row in result.records)
    _assert_receipt(result, store, body, url, values)


def test_flat_monthly_index_admits_independently_witnessed_zero(december):
    body, pages = december
    pages[2].text = pages[2].text.replace("increased", "remained unchanged").replace("159.09", "158.30")
    pages[2].text = pages[2].text.replace("0.5 per cent", "0.0 per cent").replace("7.5 per cent", "6.9 per cent")
    pages[3].regions[CHART].words[-1]["text"] = "158.30"
    pages[4].text = pages[4].text.replace("0.5 7.5", "0.0 6.9")
    _, measures = monthly._parse_report(body, MONTH)
    assert tuple(map(str, measures.values())) == ("6.9", "0.0", "158.30")
    pages[4].text = pages[4].text.replace("0.0 6.9", "0.1 6.9")
    with pytest.raises(monthly.KnbsMonthlyRefused, match="do not reconcile"):
        monthly._parse_report(body, MONTH)


def test_old_canonical_catalogue_warns_without_downloading_an_old_pdf(tmp_path, monkeypatch):
    from datetime import datetime

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2027, 3, 2, tzinfo=tz)

    monkeypatch.setattr(monthly, "datetime", Clock)

    def serve(request):
        assert str(request.url) == monthly.CATALOGUE_URL
        html = _page(monthly.CATALOGUE_URL, _card("December 2026", POST))
        return httpx.Response(200, headers={"content-type": "text/html"}, content=html)

    with _client(tmp_path, serve) as client:
        with pytest.raises(monthly.KnbsMonthlyRefused, match="60-day monthly freshness"):
            monthly.fetch_latest_report(client)
    assert list(tmp_path.iterdir()) == []
