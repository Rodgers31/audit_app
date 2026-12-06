"""Resolve the latest Statistical Bulletin from CBK's public catalogue widget."""

from datetime import date, timedelta
import json
import re
import sys

import httpx

from .discovery import find_pdf_links, parse_document_date
from .transport_budget import _wall_clock_budget

CBK_CATALOGUE_URL = "https://centralbank.go.ke/publications/releases/statistical-bulletin/"
CBK_LEGACY_CATALOGUE_URL = "https://www.centralbank.go.ke/releases/statistical-bulletin/"
CBK_DOCUMENT_PREFIX = "https://centralbank.go.ke/wp-content/uploads/documents/"
CBK_CATALOGUE_POST_URL = "https://centralbank.go.ke/wp-admin/admin-ajax.php"

# The published Statistical Bulletin widget requests all rows of this
# category in one call. The exact document bytes are acquired separately.
_CATALOGUE_FORM = {
    "action": "get_filtered_documents",
    "parent_id": "11498",
    "category_id": "0",
    "with_category_id": "0",
    "without_years": "0",
    "search": "",
    "page": "1",
    "per_page": "100",
}
_MAX_CATALOGUE_BYTES = 512 * 1024


def cbk_catalogue_uses_widget(url: str) -> bool:
    return url in (CBK_CATALOGUE_URL, CBK_LEGACY_CATALOGUE_URL)


def cbk_document_url(url: str) -> bool:
    return re.fullmatch(re.escape(CBK_DOCUMENT_PREFIX) + r"[A-Za-z0-9_-]+\.pdf", url) is not None


def latest_cbk_bulletin(body: bytes | bytearray, today: date) -> str:
    if len(body) > _MAX_CATALOGUE_BYTES:
        raise ValueError("CBK bulletin catalogue exceeds bound")
    envelope = json.loads(body)
    payload = envelope.get("data") if type(envelope) is dict and envelope.get("success") is True else None
    if not isinstance(payload, dict) or type(payload.get("rows")) is not str:
        raise ValueError("CBK bulletin catalogue response is incomplete")
    # Refuse a catalogue that grew beyond the single reviewed response page.
    # Partial listings cannot establish which edition is newest.
    if payload.get("pagination") != "" or not 1 <= payload["rows"].count("<tr") <= 100:
        raise ValueError("CBK bulletin catalogue page is incomplete")
    floor = today - timedelta(days=730)
    editions = {}
    for url, _ in find_pdf_links(payload["rows"], CBK_CATALOGUE_URL):
        if not cbk_document_url(url):
            continue
        period, strategy = parse_document_date(url.rsplit("/", 1)[-1])
        if period is not None and strategy == "month_year" and floor <= period <= today and period.month in (6, 12):
            editions.setdefault(period, set()).add(url)
    newest = editions[max(editions)] if editions else set()
    if len(newest) != 1:
        raise ValueError("No unambiguous recent CBK Statistical Bulletin")
    return next(iter(newest))


def discover_cbk_bulletin(timeout: int = 12) -> str:
    """Read the fixed publisher query without credentials or redirects."""
    with _wall_clock_budget(timeout), httpx.Client(timeout=timeout, trust_env=False) as client:
        with client.stream(
            "POST", CBK_CATALOGUE_POST_URL,
            headers={"Accept": "application/json", "User-Agent": "AuditGava source verification"},
            data=_CATALOGUE_FORM, follow_redirects=False,
        ) as response:
            response.raise_for_status()
            media_type = response.headers.get("content-type", "").split(";")[0].strip().lower()
            if response.status_code != 200 or media_type != "application/json":
                raise ValueError("CBK bulletin catalogue requires an HTTP 200 JSON response")
            body = bytearray()
            for chunk in response.iter_bytes(chunk_size=16 * 1024):
                body.extend(chunk)
                if len(body) > _MAX_CATALOGUE_BYTES:
                    raise ValueError("CBK bulletin catalogue exceeds bound")
    return latest_cbk_bulletin(body, date.today())


def _probe() -> int:
    """Print only the bounded diagnostic result for the nightly health shell."""
    try:
        url, seconds = sys.argv[1:]
        timeout = int(seconds)
        if url != CBK_CATALOGUE_URL or not 1 <= timeout <= 60:
            raise ValueError("Unknown health probe")
        discover_cbk_bulletin(timeout)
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
