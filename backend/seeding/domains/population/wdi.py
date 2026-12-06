"""Read time- and receipt-bound World Bank annual population observations."""

from datetime import date, datetime, timezone
from urllib.parse import parse_qs, urlsplit

from seeding.observations import worldbank_observations
from services.response_receipts import receipt_is_sealed

WDI_BASE = "https://api.worldbank.org/v2/country/KEN/indicator"
TOTAL_INDICATOR = "SP.POP.TOTL"
WDI_INDICATORS = {
    TOTAL_INDICATOR: "total_population",
    "SP.POP.TOTL.MA.IN": "male_population",
    "SP.POP.TOTL.FE.IN": "female_population",
}
UNIT = "persons"
BASIS = "annual_population_estimate"


def _requested_years(url, indicator):
    parsed = urlsplit(url)
    query = parse_qs(parsed.query, strict_parsing=True)
    if (
        f"{parsed.scheme}://{parsed.netloc}{parsed.path}" != f"{WDI_BASE}/{indicator}"
        or parsed.fragment
        or query.get("format") != ["json"]
        or set(query) - {"date", "format", "per_page"}
        or len(query.get("date", [])) != 1
    ):
        raise ValueError("World Bank population request identity differs")
    years = query["date"][0].split(":")
    if len(years) not in (1, 2) or any(
        len(year) != 4 or not year.isascii() or not year.isdecimal() for year in years
    ):
        raise ValueError("Invalid World Bank population date range")
    first, last = int(years[0]), int(years[-1])
    if not 1900 <= first <= last <= 2100 or last - first > 50:
        raise ValueError("Invalid World Bank population date range")
    return first, last


def parse_wdi_population(response, client, indicator):
    """Admit only integral persons with the actual WDI publisher release marker."""
    field = WDI_INDICATORS[indicator]
    first, last = _requested_years(str(response.request.url), indicator)
    if _requested_years(str(response.url), indicator) != (first, last):
        raise ValueError("World Bank population source redirected to different years")
    data = response.json()
    if (
        not isinstance(data, list)
        or len(data) != 2
        or not isinstance(data[0], dict)
        or not isinstance(data[1], list)
    ):
        raise ValueError("Invalid World Bank population envelope")
    header, rows = data
    if type(header.get("sourceid")) not in (str, int) or header["sourceid"] not in (
        "2",
        2,
    ):
        raise ValueError("World Bank population response is not WDI dataset 2")
    release = header.get("lastupdated")
    if (
        not isinstance(release, str)
        or date.fromisoformat(release).isoformat() != release
    ):
        raise ValueError("World Bank population release date is missing or invalid")
    latest_year = min(last, int(release[:4]))
    years = set()
    for row in rows:
        if (
            not isinstance(row, dict)
            or not isinstance(row.get("country"), dict)
            or row["country"].get("id") != "KE"
            or not isinstance(row.get("indicator"), dict)
        ):
            raise ValueError("World Bank population country identity differs")
        year = row.get("date")
        if (
            type(year) is not str
            or len(year) != 4
            or not year.isascii()
            or not year.isdecimal()
        ):
            raise ValueError("Invalid World Bank population year")
        value = row.get("value")
        if (
            year in years
            or not first <= int(year) <= last
            or "value" not in row
            or row.get("unit") not in (None, "", UNIT)
        ):
            raise ValueError(
                "Duplicate or out-of-scope World Bank population observation"
            )
        years.add(year)
        if value is not None and (
            type(value) is not int
            or not 0 <= value < 2**31
            or int(year) > latest_year
            or row.get("obs_status") not in (None, "")
            or row.get("decimal") not in (None, 0)
            or isinstance(row.get("decimal"), bool)
        ):
            raise ValueError(
                "World Bank population is not a completed annual estimate in persons"
            )

    series = worldbank_observations(
        response,
        client,
        indicator=indicator,
        measure=field,
        unit=UNIT,
        raw_unit=UNIT,
        quantum="1",
        basis=BASIS,
        identity_dimensions={"dataset": "2", "release": release},
    )
    for evidence in series.evidence.values():
        receipt = evidence[0]["_response_receipt"]
        if (
            not receipt_is_sealed(receipt)
            or receipt["byte_check"].get("status") != "matched"
            or not receipt.get("acquired_at")
        ):
            raise ValueError("World Bank population original response was not retained")
        acquired = datetime.fromisoformat(receipt["acquired_at"])
        if date.fromisoformat(release) > acquired.astimezone(timezone.utc).date():
            raise ValueError("World Bank population release is newer than acquisition")
    return release, series
