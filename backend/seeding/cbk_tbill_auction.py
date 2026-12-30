"""Resolve the 91-day accepted-bid benchmark from CBK's signed results."""

import hashlib
import json
import re
import sys
from dataclasses import dataclass, field, replace
from datetime import date, datetime, timedelta
from decimal import Decimal
from io import BytesIO
from zoneinfo import ZoneInfo

import httpx

from .transport_budget import _wall_clock_budget

CBK_TBILL_RESULTS = "https://centralbank.go.ke/statistics/treasury-bills-results/"
AUCTION_PARSER = "cbk-tbill-auction-v1"
_CATALOGUE_ENDPOINT = "https://centralbank.go.ke/wp-admin/admin-ajax.php"
_PDF_PREFIX = "https://centralbank.go.ke/wp-content/uploads/statistics/"
_PAGE_SIZE = 6
MAX_AUCTION_PDF_BYTES = 512 * 1024
_RESULT_PDF = (
    re.escape(_PDF_PREFIX) + r'[0-9]+_RESULTS-([1-9][0-9]*)-091-[0-9]+-182-[0-9]+-364-DATED-'
    r'([0-9]{2}-[0-9]{2}-[0-9]{4})\.pdf'
)
_RESULT_LINK = re.compile(
    r'<a href="(' + _RESULT_PDF + r')"(?: class="button button-small")? download>Download</a>'
)
_REPORT_HEADING = re.compile(
    r"A\. RESULTS OF 91, 182 & 364 DAYS TREASURY BILLS ISSUES "
    r"([1-9][0-9]*)/091, [0-9]+/182 & [0-9]+/364 DATED ([0-9]{2}/[0-9]{2}/[0-9]{4})"
)


@dataclass(frozen=True)
class AuctionEdition:
    issue_date: date
    issue_number: str
    url: str


@dataclass(frozen=True)
class AuctionRate:
    edition: AuctionEdition
    signed_date: date
    accepted_bid_rate: Decimal
    market_weighted_rate: Decimal
    document_sha256: str
    receipt: dict | None = field(default=None, compare=False, repr=False)


def _unique_keys(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("CBK auction catalogue contains a duplicate JSON key")
    return result


def latest_auction_edition(body: bytes) -> AuctionEdition:
    payload = json.loads(body, object_pairs_hook=_unique_keys)
    if type(payload) is not dict or set(payload) != {"draw", "recordsTotal", "recordsFiltered", "data"}:
        raise ValueError("CBK auction catalogue envelope differs")
    total, filtered, rows = payload["recordsTotal"], payload["recordsFiltered"], payload["data"]
    if (type(payload["draw"]) is not int or payload["draw"] != 1
            or type(total) is not int or total < 1 or type(filtered) is not int or filtered != total
            or type(rows) is not list or len(rows) != min(total, _PAGE_SIZE)):
        raise ValueError("CBK auction catalogue page is incomplete")

    editions = []
    for row in rows:
        if type(row) is not list or len(row) != 5 or any(type(cell) is not str for cell in row):
            raise ValueError("CBK auction catalogue columns differ")
        issue_text, link, issue_number, *_ = row
        match = _RESULT_LINK.fullmatch(link.strip())
        issue_date = datetime.strptime(issue_text, "%d/%m/%Y").date()
        if not match or match.group(2, 3) != (issue_number, issue_date.strftime("%d-%m-%Y")):
            raise ValueError("CBK auction link does not bind to the listed 91-day issue")
        editions.append(AuctionEdition(issue_date, issue_number, match[1]))
    if any(newer.issue_date <= older.issue_date for newer, older in zip(editions, editions[1:])):
        raise ValueError("CBK auction catalogue is not in unique descending issue-date order")
    return editions[0]


def _row(table, column, label):
    matches = [r for r in table if len(r) > column and r[column] == label]
    if len(matches) != 1:
        raise ValueError(f"CBK auction requires one row labelled {label!r}")
    return matches[0]


def _rate(text, *, percent_sign=True):
    pattern = r"[0-9]{1,2}\.[0-9]{4}%" if percent_sign else r"[0-9]{1,2}\.[0-9]{4}"
    if not re.fullmatch(pattern, text):
        raise ValueError("CBK auction rate differs from the published percentage format")
    value = Decimal(text.removesuffix("%"))
    if value <= 0:
        raise ValueError("CBK auction rate is not positive")
    return value


def parse_auction_rate(edition: AuctionEdition, body: bytes, today: date) -> AuctionRate:
    """Read the signed date and reconcile the accepted rate in two PDF cells."""
    import pdfplumber
    from pdfminer.pdfexceptions import PDFException
    from pdfplumber.utils.exceptions import PdfminerException

    if not body.startswith(b"%PDF-") or len(body) > MAX_AUCTION_PDF_BYTES:
        raise ValueError("CBK auction result is not a bounded PDF")
    try:
        with pdfplumber.open(BytesIO(body)) as pdf:
            if not 1 <= len(pdf.pages) <= 4:
                raise ValueError("CBK auction result page count differs")
            first = pdf.pages[0]
            lines = (first.extract_text() or "").splitlines()
            tables = [[[" ".join((cell or "").split()) for cell in row] for row in table]
                      for table in first.extract_tables()]
    except (PDFException, PdfminerException) as exc:
        raise ValueError("CBK auction result PDF cannot be read") from exc

    heading = _REPORT_HEADING.fullmatch(lines[0]) if lines else None
    if not heading or heading.group(1, 2) != (edition.issue_number, edition.issue_date.strftime("%d/%m/%Y")):
        raise ValueError("CBK auction PDF does not match the listed issue number and date")
    signed = [following for line, following in zip(lines, lines[1:]) if line == "Director, Financial Markets"]
    if len(signed) != 1:
        raise ValueError("CBK auction signature date is missing or ambiguous")
    signed_date = datetime.strptime(signed[0], "%B %d, %Y").date()
    issuance_lag = edition.issue_date - signed_date
    if (not today - timedelta(days=14) <= signed_date <= today
            or not timedelta(0) <= issuance_lag <= timedelta(days=7)):
        raise ValueError("CBK auction signature or issue date is out of bounds")

    if (len(tables) < 2 or not tables[0] or not tables[1]
            or tables[0][0] != ["", "Tenor", "91 DAYS", "182 DAYS", "364 DAYS", "TOTAL"]
            or tables[1][0] != ["", "This Auction", "Last Auction", "Variance"]):
        raise ValueError("CBK auction or comparative table columns differ")
    accepted = _row(tables[0], 1, "Weighted Average Interest Rate of accepted bids")
    market = _row(tables[0], 1, "Market Weighted Average Interest Rate")
    comparison = _row(tables[1], 0, "91 - day")
    if len(accepted) != 6 or len(market) != 6 or len(comparison) != 4:
        raise ValueError("CBK auction rate cells are incomplete")
    result = _rate(accepted[2])
    if result != _rate(comparison[1], percent_sign=False):
        raise ValueError("CBK auction accepted-bid and comparative rates disagree")
    return AuctionRate(edition, signed_date, result, _rate(market[2]), hashlib.sha256(body).hexdigest())


def retained_auction_rate(source: dict) -> AuctionRate | None:
    """Recognize the evidence fields written by the native auction parser."""
    try:
        url = source['url']
        match = re.fullmatch(_RESULT_PDF, url)
        signed = date.fromisoformat(source['signed_date'])
        issued = date.fromisoformat(source['issue_date'])
        digest = source['document_sha256']
        if (not match or match.group(2) != issued.strftime('%d-%m-%Y')
                or source['issue_number'] != match.group(1) + '/091'
                or not timedelta(0) <= issued - signed <= timedelta(days=7)
                or source['publisher'] != 'Central Bank of Kenya'
                or source['date_basis'] != 'auction_results_signed_date'
                or source['publisher_date'] != signed.isoformat()
                or source.get('as_of') not in (None, signed.isoformat())
                or type(source['page']) is not int or source['page'] != 1
                or not re.fullmatch(r'[0-9a-f]{64}', digest)):
            return None
        accepted = _rate(source['accepted_bid_rate_pct'], percent_sign=False)
        market = _rate(source['market_weighted_rate_pct'], percent_sign=False)
        return AuctionRate(AuctionEdition(issued, match.group(1), url), signed, accepted, market, digest)
    except (KeyError, TypeError, ValueError):
        return None


def auction_manifest(auction):
    return [{"measure": "accepted_bid_rate", "tenor": "91-day", "page": 1, "unit": "percent",
             "issue": auction.edition.issue_number, "issue_date": auction.edition.issue_date.isoformat(),
             "signed_date": auction.signed_date.isoformat(), "accepted": str(auction.accepted_bid_rate),
             "market": str(auction.market_weighted_rate)}]


def _read(client, method, url, media_type, limit, **kwargs) -> httpx.Response:
    with client.stream(method, url, headers={"Accept": media_type, "Accept-Encoding": "identity"}, **kwargs) as response:
        response.raise_for_status()
        actual = response.headers.get("content-type", "").partition(";")[0].strip().lower()
        if (response.status_code != 200 or actual != media_type
                or response.headers.get("content-encoding", "identity").lower() != "identity"):
            raise ValueError("CBK auction source requires an unencoded HTTP 200 response of the expected type")
        body = bytearray()
        for chunk in response.iter_bytes(chunk_size=16 * 1024):
            body.extend(chunk)
            if len(body) > limit:
                raise ValueError("CBK auction source response exceeds byte bound")
        return httpx.Response(response.status_code, content=bytes(body),
                              headers=response.headers, request=response.request)


def fetch_cbk_auction_rate(timeout: int = 12, *, receipt_store=None) -> AuctionRate:
    """Use only the official public result catalogue and its newest result file."""
    form = {"action": "statistics_datatable", "post_id": "23480", "draw": 1,
            "start": 0, "length": _PAGE_SIZE}
    with _wall_clock_budget(timeout), httpx.Client(timeout=timeout, trust_env=False, follow_redirects=False) as client:
        catalogue = _read(client, "POST", _CATALOGUE_ENDPOINT, "application/json", 64 * 1024, data=form)
        edition = latest_auction_edition(catalogue.content)
        response = _read(client, "GET", edition.url, "application/pdf", MAX_AUCTION_PDF_BYTES)
        auction = parse_auction_rate(edition, response.content, datetime.now(ZoneInfo("Africa/Nairobi")).date())
    if receipt_store is None:
        return auction
    from services.response_receipts import capture_response, copy_receipt, seal_receipt

    captured = capture_response(response, receipt_store, source_kind="pdf")
    receipt = seal_receipt(copy_receipt(captured, parser_version=AUCTION_PARSER), auction_manifest(auction))
    return replace(auction, receipt=receipt)


def _probe() -> int:
    try:
        url, value = sys.argv[1:]
        seconds = int(value)
        if url != CBK_TBILL_RESULTS or not 1 <= seconds <= 60:
            raise ValueError("Unknown CBK auction probe")
        fetch_cbk_auction_rate(seconds)
    except httpx.HTTPStatusError as exc:
        print(f"{exc.response.status_code:03d} 0")
    except httpx.TimeoutException:
        print("000 28")
    except httpx.TransportError:
        print("000 1")
    except (ValueError, RecursionError):
        print("422 0")
    else:
        print("200 0")
    return 0


if __name__ == "__main__":
    raise SystemExit(_probe())
