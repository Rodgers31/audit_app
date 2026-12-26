"""Acquire and parse the reviewed November 2026 KNBS CPI publication."""

from decimal import Decimal
from hashlib import sha256
from io import BytesIO
import re

import pdfplumber

from .pdf_evidence import cell_evidence, receipt_for_response, receipt_is_sealed, seal_pdf_observations


NOVEMBER_URL = (
    "https://www.knbs.or.ke/wp-content/uploads/2026/11/"
    "Kenya-Consumer-Price-Indices-and-Inflation-Rates-November-2026.pdf"
)
NOVEMBER_SHA256 = "7ba7dd6c4dbdb6dc109591642e373edfed5107506f50d02096d243628585ae49"
NOVEMBER_BYTES = 1_186_570
REFERENCE_MONTH = "2026-11"
OBSERVATION_DATE = "2026-11-30"
RELEASE_DATE = "2026-11-30"
KNBS_PUBLISHER = "Kenya National Bureau of Statistics"
PARSER_VERSION = "knbs-cpi-november-2026-v1"

YOY_TYPE = "inflation_rate_12m"
MOM_TYPE = "inflation_rate_mom"
INDEX_TYPE = "cpi"
INDEX_BASE_PERIOD = "2019-02"
INDEX_UNIT = "index_2019_02_100"
YOY_LOCATOR = {"page": 5, "printed_page": 3, "table": "Table 1",
               "cell": "Total / November 2026 vs November 2025"}
MOM_LOCATOR = {"page": 5, "printed_page": 3, "table": "Table 1",
               "cell": "Total / November 2026 vs October 2026"}
INDEX_LOCATOR = {"page": 4, "printed_page": 2, "figure": "Figure 1",
                 "cell": "November 2026 / Overall CPI"}

_TABLE_TITLE = "Table 1: One and Twelve-Month Percentage Changes in the Consumer Price Indices"
_FIGURE_TITLE = "Figure 1: Overall CPI, November 2025 – November 2026"
_BASE_TEXT = "which for the current CPI is February 2019."
_RATE = r"-?[0-9]{1,3}\.[0-9]"
_LEVEL = r"[0-9]{1,6}\.[0-9]{2}"
_TOTAL_ROW = re.compile(rf"Total 100\.0000 ({_RATE}) ({_RATE})")
_NARRATIVE_VALUES = re.compile(
    rf"As presented in Figure 1, the overall index increased from ({_LEVEL}) in October 2026 to "
    rf"({_LEVEL}) in November 2026, resulting in a monthly inflation rate of ({_RATE}) per cent\. "
    rf"The year- ?on-year inflation stood at ({_RATE}) per cent in November 2026 as shown in Figure 2\."
)


class NovemberReleaseRefused(ValueError):
    """The response does not establish the reviewed November observation set."""


def _text(page):
    return " ".join((page.extract_text() or "").split())


def _published_rates(page):
    lines = (page.extract_text() or "").splitlines()
    if (
        not lines or lines[0] != _TABLE_TITLE
        or _text(page.crop((414, 75, 495, 152))) != "% Change on last month (November 2026 / October 2026)"
        or _text(page.crop((495, 75, 588, 152))) != "% Change on same month of the previous year November 2026 /November 2025)"
        or _text(page.crop((0, 745, 612, 792))) != "3"
    ):
        raise NovemberReleaseRefused("Table 1 November comparison columns or printed page differ")
    totals = [line for line in lines if line.startswith("Total ")]
    match = _TOTAL_ROW.fullmatch(totals[0]) if len(totals) == 1 else None
    if not match:
        raise NovemberReleaseRefused("Table 1 lacks one national Total row in the reviewed layout")
    return tuple(map(Decimal, match.groups()))


def _published_index(page):
    if not _text(page).startswith(_FIGURE_TITLE) or _text(page.crop((0, 745, 612, 792))) != "2":
        raise NovemberReleaseRefused("Figure 1 November month range or printed page differs")
    # The plot excludes its left scale and Figure 2 below. Read the thirteen
    # labels from left to right across the reviewed November-to-November chart.
    labels = sorted((word["x0"], Decimal(word["text"]))
                    for word in page.crop((110, 76, 586, 322)).extract_words()
                    if re.fullmatch(_LEVEL, word["text"]))
    if len(labels) != 13 or len({x for x, _ in labels}) != len(labels):
        raise NovemberReleaseRefused("Figure 1 lacks thirteen distinct monthly CPI labels")
    return labels[-2][1], labels[-1][1]


def _parse_values(body):
    if (len(body) != NOVEMBER_BYTES or sha256(body).hexdigest() != NOVEMBER_SHA256
            or not body.startswith(b"%PDF-") or not body.rstrip().endswith(b"%%EOF")):
        raise NovemberReleaseRefused("KNBS November PDF differs from the exact reviewed edition")
    try:
        with pdfplumber.open(BytesIO(body)) as report:
            if len(report.pages) != 14 or not _text(report.pages[0]).startswith(
                "THE KENYA CONSUMER PRICE INDEX AND INFLATION REPORT Released on: 30th November 2026 "
            ):
                raise NovemberReleaseRefused("KNBS release date, cover, or page count differs")
            narrative = _text(report.pages[2])
            mentions = _NARRATIVE_VALUES.findall(narrative)
            if _BASE_TEXT not in narrative or len(mentions) != 1:
                raise NovemberReleaseRefused("KNBS CPI reference base or narrative comparison differs")
            previous, current, monthly, yearly = map(Decimal, mentions[0])
            if (current <= 0 or _published_index(report.pages[3]) != (previous, current)
                    or _published_rates(report.pages[4]) != (monthly, yearly)):
                raise NovemberReleaseRefused("KNBS narrative, Figure 1 and Table 1 do not agree")
    except NovemberReleaseRefused:
        raise
    except Exception:
        raise NovemberReleaseRefused("Reviewed KNBS November PDF could not be read") from None
    return yearly, monthly, current


def acquire_november_release(client):
    """Emit three typed native records bound to one checked publisher acquisition."""
    response = client.get(NOVEMBER_URL, max_seconds=30, max_bytes=NOVEMBER_BYTES, allowed_hosts={"www.knbs.or.ke"})
    content_type = response.headers.get("content-type", "").partition(";")[0].strip().lower()
    if (response.status_code != 200 or response.request.method != "GET"
            or str(response.url) != NOVEMBER_URL or content_type != "application/pdf"):
        raise NovemberReleaseRefused("KNBS November PDF HTTP source or media type differs")
    values = _parse_values(response.content)
    receipt = receipt_for_response(client, response, PARSER_VERSION)
    if (receipt.get("request") != {"method": "GET", "url": NOVEMBER_URL}
            or receipt.get("request_url") != NOVEMBER_URL or receipt.get("response_url") != NOVEMBER_URL
            or receipt.get("status") != 200 or receipt.get("digest") != NOVEMBER_SHA256
            or receipt.get("byte_size") != NOVEMBER_BYTES or receipt.get("storage_key") != NOVEMBER_SHA256
            or not receipt.get("acquired_at")
            or receipt.get("content_type", "").partition(";")[0].strip().lower() != "application/pdf"
            or receipt.get("byte_check", {}).get("status") != "matched"
            or receipt["byte_check"].get("sha256") != NOVEMBER_SHA256):
        raise NovemberReleaseRefused("Exact KNBS November HTTP acquisition is unverified or bytes were not retained")

    specs = (
        (YOY_TYPE, "percent", "12-month CPI inflation", YOY_LOCATOR, {}),
        (MOM_TYPE, "percent", "one-month CPI inflation", MOM_LOCATOR, {}),
        (INDEX_TYPE, INDEX_UNIT, "overall consumer price index, February 2019 = 100",
         INDEX_LOCATOR, {"base_period": INDEX_BASE_PERIOD}),
    )
    records = []
    for (kind, unit, measure, locator, dimensions), value in zip(specs, values, strict=True):
        identity = {"measure": kind, "entity_id": None, "geography": "KEN", "period": REFERENCE_MONTH,
                    "unit": unit, "basis": "actual", "dimensions": dimensions}
        evidence = cell_evidence(receipt=receipt, identity=identity, raw_value=value, value=value,
                                 raw_unit=unit, factor=1, locator=locator)
        evidence["receipt"] = {"digest": NOVEMBER_SHA256}
        records.append({"indicator_type": kind, "date": OBSERVATION_DATE, "value": str(value), "unit": unit,
                        "frequency": "monthly", "reference_month": REFERENCE_MONTH, "release_date": RELEASE_DATE,
                        "observation_basis": "actual", "publisher": KNBS_PUBLISHER, "source_label": KNBS_PUBLISHER,
                        "source_url": NOVEMBER_URL, "measure": measure, "source_evidence": [evidence], **dimensions})
    cells = [record["source_evidence"][0] for record in records]
    seal_pdf_observations(cells)
    acquisition = cells[0]["_response_receipt"]
    if not receipt_is_sealed(acquisition):
        raise NovemberReleaseRefused("KNBS November publisher manifest could not be sealed")
    # The complete document has one acquisition. A registrar can bind it to
    # one immutable extraction while each measure keeps its own locator.
    for cell in cells:
        cell["_response_receipt"] = acquisition
    return records
