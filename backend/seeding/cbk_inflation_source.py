"""Read the public CBK Inflation Rates table without browser state."""

import calendar
import json
import re
import sys
from datetime import date

import httpx

from .transport_budget import _wall_clock_budget

CBK_INFLATION_PAGE = "https://centralbank.go.ke/statistics/inflation-rates/"
_TABLE_ENDPOINT = "https://centralbank.go.ke/wp-admin/admin-ajax.php"
INFLATION_TABLE_ID = "15329"
# The former HTML edition ran from January 2005 through August 2026.
_MIN_ROWS = 260
_ROW_LIMIT = 1000
_BYTE_LIMIT = 128 * 1024
_MONTHS = {month: i for i, month in enumerate(calendar.month_name) if month}


def _unique_object(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("Duplicate key in CBK inflation response")
    return obj


def inflation_source_rows(body: bytes) -> list[tuple[int, int, str, str]]:
    """Bind the complete DataTables response to the published four columns."""
    if len(body) > _BYTE_LIMIT:
        raise ValueError("CBK inflation response exceeds byte bound")
    envelope = json.loads(body, object_pairs_hook=_unique_object)
    if not isinstance(envelope, dict) or set(envelope) != {"draw", "recordsTotal", "recordsFiltered", "data"}:
        raise ValueError("Invalid CBK inflation table envelope")
    rows = envelope["data"]
    if (type(envelope["draw"]) is not int or envelope["draw"] != 1 or not isinstance(rows, list)
            or not _MIN_ROWS <= len(rows) <= _ROW_LIMIT
            or any(type(envelope[key]) is not int or envelope[key] != len(rows)
                   for key in ("recordsTotal", "recordsFiltered"))):
        raise ValueError("Incomplete CBK inflation table response")

    today = date.today()
    months = set()
    parsed = []
    for row in rows:
        if not isinstance(row, list) or len(row) != 4 or any(type(cell) is not str for cell in row):
            raise ValueError("Unexpected CBK inflation columns")
        year, month, annual, twelve = row
        if (not re.fullmatch(r"[0-9]{4}", year) or month not in _MONTHS
                or any(not re.fullmatch(r"-?[0-9]{1,3}(?:\.[0-9]{1,6})?", value)
                       for value in (annual, twelve))):
            raise ValueError("Invalid CBK inflation month or rate")
        year, month = int(year), _MONTHS[month]
        period = year * 12 + month
        if period in months or (year, month) > (today.year, today.month):
            raise ValueError("Duplicate or future CBK inflation period")
        months.add(period)
        parsed.append((year, month, annual, twelve))
    if min(months) != 2005 * 12 + 1 or max(months) - min(months) + 1 != len(months):
        raise ValueError("CBK inflation response does not cover its continuous monthly series")
    return parsed


def fetch_inflation_response(timeout: int = 12) -> httpx.Response:
    """Request all rows of the exact publicly wired table, without redirects."""
    form = {"action": "statistics_datatable", "post_id": INFLATION_TABLE_ID,
            "draw": 1, "start": 0, "length": _ROW_LIMIT}
    headers = {"Accept": "application/json", "Accept-Encoding": "identity",
               "User-Agent": "AuditGava source verification"}
    with _wall_clock_budget(timeout), httpx.Client(timeout=timeout, trust_env=False) as client:
        with client.stream("POST", _TABLE_ENDPOINT, data=form, headers=headers, follow_redirects=False) as response:
            response.raise_for_status()
            media_type = response.headers.get("content-type", "").partition(";")[0].strip().lower()
            encoding = response.headers.get("content-encoding", "identity").lower()
            if response.status_code != 200 or media_type != "application/json" or encoding != "identity":
                raise ValueError("CBK inflation requires an unencoded HTTP 200 JSON response")
            body = bytearray()
            for chunk in response.iter_raw(chunk_size=16 * 1024):
                body.extend(chunk)
                if len(body) > _BYTE_LIMIT:
                    raise ValueError("CBK inflation response exceeds byte bound")
            return httpx.Response(response.status_code, headers=response.headers,
                                  request=response.request, content=bytes(body))


def _probe() -> int:
    try:
        url, seconds = sys.argv[1:]
        timeout = int(seconds)
        if url != CBK_INFLATION_PAGE or not 1 <= timeout <= 60:
            raise ValueError("Unknown health probe")
        inflation_source_rows(fetch_inflation_response(timeout).content)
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
