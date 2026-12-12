"""Discover and qualify the scheduled KNBS monthly CPI report series."""

import calendar
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from hashlib import md5, sha256
from io import BytesIO
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from urllib.parse import urljoin
from zoneinfo import ZoneInfo

from bs4 import BeautifulSoup

from .knbs_november_inflation import (
    INDEX_BASE_PERIOD, INDEX_TYPE, INDEX_UNIT, KNBS_PUBLISHER, MOM_TYPE, REFERENCE_MONTH as MANUAL_MONTH, YOY_TYPE,
)
from .pdf_evidence import cell_evidence, receipt_for_response, seal_pdf_observations
from services.receipt_store import LocalReceiptStore
from services.response_receipts import receipt_is_sealed


PUBLISHER_TZ = ZoneInfo("Africa/Nairobi")
ROOT = "https://www.knbs.or.ke"
CATALOGUE_URL = "https://www.knbs.or.ke/reports_category/cpi-and-inflation-rates/"
PARSER = "knbs-cpi-monthly-v1"
DATASET = "knbs-monthly-cpi"
MAX_HTML_BYTES = 512 * 1024
MAX_PDF_BYTES = 4 * 1024 * 1024
MAX_EDITION_AGE_DAYS = 60
MEASURES = {
    YOY_TYPE: ("percent", "12-month CPI inflation"),
    MOM_TYPE: ("percent", "one-month CPI inflation"),
    INDEX_TYPE: (INDEX_UNIT, "overall consumer price index, February 2019 = 100"),
}
_TITLE = "Consumer Price Indices and Inflation Rates"
_TABLE = "Table 1: One and Twelve-Month Percentage Changes in the Consumer Price Indices"
_COVER = "THE KENYA CONSUMER PRICE INDEX AND INFLATION REPORT"
_BASE = "which for the current CPI is February 2019."
_RATE = r"-?[0-9]{1,3}\.[0-9]"
_INDEX = r"[0-9]{1,6}\.[0-9]{2}"
_MONTHS = ("January", "February", "March", "April", "May", "June",
           "July", "August", "September", "October", "November", "December")


class KnbsMonthlyRefused(ValueError):
    """An acquisition, edition, or monthly observation did not qualify."""


@dataclass(frozen=True)
class KnbsMonthlyRelease:
    month: date
    release_date: date
    post_url: str
    pdf_url: str
    md5: str
    records: tuple[dict, ...]
    body: bytes


def _period_text(day):
    return f"{_MONTHS[day.month - 1]} {day.year:04d}"


def _preceding(month):
    return date(month.year - 1, 12, 1) if month.month == 1 else month.replace(month=month.month - 1)


def canonical_post(month):
    return f"{ROOT}/reports/consumer-price-indices-and-inflation-rates-{_period_text(month).lower().replace(' ', '-')}/"


def official_pdf_url(url, month, release_date=None):
    tail = f"Kenya-Consumer-Price-Indices-and-Inflation-Rates-{_period_text(month).replace(' ', '-')}.pdf"
    valid = {f"{ROOT}/wp-content/uploads/{month:%Y/%m}/{tail}"}
    if release_date is not None:
        valid.add(f"{ROOT}/wp-content/uploads/{release_date:%Y/%m}/{tail}")
    return url in valid


def observation_day(month):
    return month.replace(day=calendar.monthrange(month.year, month.month)[1])


def monthly_identity(kind, month):
    return {"measure": kind, "entity_id": None, "geography": "KEN", "period": f"{month:%Y-%m}",
            "unit": MEASURES[kind][0], "basis": "actual",
            "dimensions": {"base_period": INDEX_BASE_PERIOD} if kind == INDEX_TYPE else {}}


def monthly_locator(kind, month):
    current = _period_text(month)
    if kind == INDEX_TYPE:
        return {"page": 4, "printed_page": 2, "figure": "Figure 1", "cell": f"{current} / Overall CPI"}
    earlier = month.replace(year=month.year - 1) if kind == YOY_TYPE else _preceding(month)
    return {"page": 5, "printed_page": 3, "table": "Table 1",
            "cell": f"Total / {current} vs {_period_text(earlier)}"}


def _fetch(client, url, media_type, max_bytes, store=None):
    try:
        response = client.get(url, cache=False, max_seconds=25, max_bytes=max_bytes,
                              allowed_hosts={"www.knbs.or.ke"}, receipt_store=store, allow_redirects=False)
    except ValueError as exc:
        if str(exc) == "Official redirect refused":
            raise KnbsMonthlyRefused("KNBS monthly source HTTP identity failed") from None
        raise
    if (
        response.status_code != 200 or response.request.method != "GET"
        or str(response.request.url) != url or str(response.url) != url or response.history
        or response.headers.get("content-type", "").partition(";")[0].strip().lower() != media_type
        or not 0 < len(response.content) <= max_bytes
    ):
        raise KnbsMonthlyRefused("KNBS monthly source HTTP identity, media or byte bound failed")
    return response


def _page(body, url):
    document = BeautifulSoup(body, "html.parser")
    canonical = [link.get("href") for link in document.find_all("link", rel="canonical")]
    if canonical != [url]:
        raise KnbsMonthlyRefused("KNBS monthly HTML canonical source differs")
    return document


def _latest_month(body, today):
    page = _page(body, CATALOGUE_URL)
    label = re.compile(rf"{_TITLE}\s*[-–—]\s*({'|'.join(_MONTHS)}) ([0-9]{{4}})")
    candidates = {}
    for link in page.select("a[href]"):
        match = label.fullmatch(" ".join(link.get_text(" ", strip=True).split()))
        if match is None:
            continue
        year = int(match[2])
        if not 2000 <= year <= today.year + 1:
            raise KnbsMonthlyRefused("KNBS catalogue year is unsupported")
        month = date(year, _MONTHS.index(match[1]) + 1, 1)
        href = urljoin(CATALOGUE_URL, link["href"])
        candidates.setdefault(month, set()).add(href)
    if not candidates:
        raise KnbsMonthlyRefused("KNBS catalogue lacks a supported monthly release")
    latest = max(candidates)
    if latest > today.replace(day=1) or candidates[latest] != {canonical_post(latest)}:
        raise KnbsMonthlyRefused("KNBS latest catalogue edition is future, ambiguous or not canonical")
    return latest


def _publication_link(body, month):
    post = canonical_post(month)
    page = _page(body, post)
    headings = [node.get_text(" ", strip=True) for node in page.select("h1")]
    if len(headings) != 1 or re.fullmatch(rf"{_TITLE}\s*[-–—]\s*{_period_text(month)}", headings[0]) is None:
        raise KnbsMonthlyRefused("KNBS report heading does not match the catalogue month")
    links = {urljoin(post, link["href"]) for link in page.select("a[href]")
             if link.get_text(" ", strip=True) == "Download PDF"}
    if len(links) != 1:
        raise KnbsMonthlyRefused("KNBS report lacks exactly one selected PDF")
    pdf_url, = links
    # A delayed edition can upload in the following month. Its actual cover
    # must establish that upload allowance before its evidence is admitted.
    following = date(month.year + 1, 1, 1) if month.month == 12 else month.replace(month=month.month + 1)
    if not official_pdf_url(pdf_url, month, following):
        raise KnbsMonthlyRefused("KNBS PDF link differs from the selected report month")
    return pdf_url


def _text(page):
    return " ".join((page.extract_text() or "").split())


def _table_rates(page, month, prior, prior_year):
    rows = (page.extract_text() or "").splitlines()
    left = _text(page.crop((414, 75, 495, 152)))
    right = _text(page.crop((495, 75, 588, 152)))
    current = _period_text(month)
    if (
        not rows or rows[0] != _TABLE
        or re.fullmatch(rf"% Change on (?:% )?last month \(?{current}\s*/\s*{prior}\)?", left) is None
        or re.fullmatch(rf"% Change on same month of the previous year \(?{current}\s*/\s*{prior_year}\)?", right) is None
        or _text(page.crop((0, 745, 612, 792))) != "3"
    ):
        raise KnbsMonthlyRefused("KNBS Table 1 headings, reporting columns or printed page differ")
    totals = [line for line in rows if line.startswith("Total ")]
    match = re.fullmatch(rf"Total 100\.0000 ({_RATE}) ({_RATE})", totals[0]) if len(totals) == 1 else None
    if match is None:
        raise KnbsMonthlyRefused("KNBS Table 1 lacks a unique national Total row")
    return tuple(map(Decimal, match.groups()))


def _index_window(page, current, prior_year):
    if not _text(page).startswith(f"Figure 1: Overall CPI, {prior_year} – {current}") or _text(
        page.crop((0, 745, 612, 792))
    ) != "2":
        raise KnbsMonthlyRefused("KNBS Figure 1 month range or printed page differs")
    # Some adjacent October labels touch at the default word tolerance.
    # Tight glyph grouping recovers the values independently along the plot.
    points = sorted((word["x0"], Decimal(word["text"]))
                    for word in page.crop((110, 76, 586, 322)).extract_words(x_tolerance=1)
                    if re.fullmatch(_INDEX, word["text"]))
    if len(points) != 13 or any(not 25 <= b[0] - a[0] <= 40 for a, b in zip(points, points[1:])):
        raise KnbsMonthlyRefused("KNBS Figure 1 lacks thirteen distinct monthly positions")
    return points[0][1], points[-2][1], points[-1][1]


def _rounded_rate_agrees(rate, current, earlier):
    # The index labels are rounded to hundredths, the reported rate to tenths.
    # Compare the displayed precision intervals, including negative changes.
    half_index = Decimal("0.005")
    half_rate = Decimal("0.05")
    if min(current, earlier) <= half_index:
        return False
    lowest = ((current - half_index) / (earlier + half_index) - 1) * 100
    highest = ((current + half_index) / (earlier - half_index) - 1) * 100
    return rate - half_rate <= highest and rate + half_rate >= lowest


def _parse_report(body, month):
    import pdfplumber

    if not body.startswith(b"%PDF-") or not body.rstrip().endswith(b"%%EOF"):
        raise KnbsMonthlyRefused("KNBS monthly report is not a complete PDF")
    current, prior, prior_year = map(_period_text, (month, _preceding(month), month.replace(year=month.year - 1)))
    try:
        with pdfplumber.open(BytesIO(body)) as report:
            if not 5 <= len(report.pages) <= 24:
                raise KnbsMonthlyRefused("KNBS monthly report pagination is unsupported")
            cover, _, summary, chart, table = report.pages[:5]
            if any((round(page.width), round(page.height)) != (612, 792) for page in (summary, chart, table)):
                raise KnbsMonthlyRefused("KNBS monthly report page geometry differs")
            published = re.match(rf"^{_COVER} Released on: ([0-9]{{1,2}})(?:st|nd|rd|th) "
                                 rf"({'|'.join(_MONTHS)}) ([0-9]{{4}}) ", _text(cover))
            if published is None:
                raise KnbsMonthlyRefused("KNBS monthly cover lacks a supported actual release day")
            released = date(int(published[3]), _MONTHS.index(published[2]) + 1, int(published[1]))
            narrative = _text(summary)
            mentions = re.findall(
                rf"As presented in Figure 1, the overall index (increased|decreased|declined|remained unchanged) from "
                rf"({_INDEX}) in {prior} to ({_INDEX}) in {current}, resulting in a monthly inflation rate "
                rf"of ({_RATE}) per cent\. The year- ?on-year inflation stood at ({_RATE}) per cent in "
                rf"{current} as shown in Figure 2\.", narrative,
            )
            if len(mentions) != 1 or _BASE not in narrative or _text(summary.crop((0, 745, 612, 792))) != "1":
                raise KnbsMonthlyRefused("KNBS narrative month, page or February 2019 base differs")
            direction, *values = mentions[0]
            prior_level, level, mom, yoy = map(Decimal, values)
            expected_direction = 1 if direction == "increased" else 0 if direction == "remained unchanged" else -1
            # Equal rounded labels can accompany a slight move at native precision.
            prior_year_chart, prior_chart, current_chart = _index_window(chart, current, prior_year)
            if (
                (prior_chart, current_chart) != (prior_level, level)
                or (expected_direction == 0 and (level != prior_level or mom != 0))
                or (expected_direction != 0 and (level - prior_level) * expected_direction < 0)
                or _table_rates(table, month, prior, prior_year) != (mom, yoy)
                or not _rounded_rate_agrees(mom, level, prior_level)
                or not _rounded_rate_agrees(yoy, level, prior_year_chart)
            ):
                raise KnbsMonthlyRefused("KNBS Figure 1, Table 1 and narrative do not reconcile")
    except KnbsMonthlyRefused:
        raise
    except Exception:
        raise KnbsMonthlyRefused("KNBS monthly PDF could not be qualified") from None
    return released, {YOY_TYPE: yoy, MOM_TYPE: mom, INDEX_TYPE: level}


def acquire_report(client, month, post_body, *, store=None):
    url = _publication_link(post_body, month)
    response = _fetch(client, url, "application/pdf", MAX_PDF_BYTES, store)
    released, values = _parse_report(response.content, month)
    receipt = receipt_for_response(client, response, PARSER)
    digest = sha256(response.content).hexdigest()
    if (
        not official_pdf_url(url, month, released) or released < month
        or receipt.get("request") != {"method": "GET", "url": url}
        or receipt.get("request_url") != url or receipt.get("response_url") != url
        or receipt.get("status") != 200 or receipt.get("source_kind") != "pdf"
        or str(receipt.get("content_type", "")).partition(";")[0].strip().lower() != "application/pdf"
        or receipt.get("digest") != digest or receipt.get("byte_size") != len(response.content)
        or receipt.get("storage_key") != digest or receipt.get("acquisition_kind") is not None
        or receipt.get("byte_check", {}).get("status") != "matched"
        or receipt["byte_check"].get("sha256") != digest
    ):
        raise KnbsMonthlyRefused("KNBS monthly original publisher bytes or release origin are unverified")
    try:
        acquired = datetime.fromisoformat(receipt["acquired_at"])
        if acquired.utcoffset() is None or released > acquired.astimezone(PUBLISHER_TZ).date():
            raise ValueError("Unordered publication")
    except (KeyError, ValueError, TypeError):
        raise KnbsMonthlyRefused("KNBS monthly publication day is not attested by acquisition") from None

    records, cells = [], []
    for kind, value in values.items():
        unit, label = MEASURES[kind]
        identity = monthly_identity(kind, month)
        cell = cell_evidence(receipt=receipt, identity=identity, raw_value=value, value=value,
                             raw_unit=unit, factor=1, locator=monthly_locator(kind, month))
        cell["receipt"] = {"digest": digest}
        cells.append(cell)
        records.append({
            "indicator_type": kind, "date": observation_day(month).isoformat(), "value": str(value), "unit": unit,
            "frequency": "monthly", "reference_month": f"{month:%Y-%m}", "release_date": released.isoformat(),
            "observation_basis": "actual", "publisher": KNBS_PUBLISHER, "source_label": KNBS_PUBLISHER,
            "knbs_monthly_edition": DATASET, "source_url": url, "measure": label,
            "source_evidence": [cell], **identity["dimensions"],
        })
    seal_pdf_observations(cells)
    sealed = cells[0]["_response_receipt"]
    if not receipt_is_sealed(sealed):
        raise KnbsMonthlyRefused("KNBS monthly manifest could not be sealed")
    for cell in cells:
        cell["_response_receipt"] = sealed
    return KnbsMonthlyRelease(month, released, canonical_post(month), url, md5(response.content).hexdigest(),
                              tuple(records), response.content)


def fetch_latest_report(client):
    # Discovery HTML and unapproved PDF candidates must never enter durable custody.
    with TemporaryDirectory(prefix="knbs-monthly-") as directory:
        store = LocalReceiptStore(Path(directory), max_bytes=MAX_PDF_BYTES)
        catalogue = _fetch(client, CATALOGUE_URL, "text/html", MAX_HTML_BYTES, store)
        today = datetime.now(PUBLISHER_TZ).date()
        month = _latest_month(catalogue.content, today)
        if (today - observation_day(month)).days > MAX_EDITION_AGE_DAYS:
            raise KnbsMonthlyRefused("KNBS catalogue has missed the existing 60-day monthly freshness window")
        if f"{month:%Y-%m}" <= MANUAL_MONTH:
            return None
        post = _fetch(client, canonical_post(month), "text/html", MAX_HTML_BYTES, store)
        return acquire_report(client, month, post.content, store=store)
