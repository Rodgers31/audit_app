"""Controller of Budget figures by county and by ministry.

GET /api/v1/budget-records/periods
GET /api/v1/budget-records/counties?year=2025-26[&part=first-3-months]
GET /api/v1/budget-records/counties/{county}?year=2025-26[&part=first-3-months]
GET /api/v1/budget-records/national?year=2025-26[&part=first-3-months]

Read from reviewed copies of the reports, not from the database. See
``services/budget_records.py``.
"""

from typing import Literal, Optional

from fastapi import APIRouter, HTTPException, Query

from services import audit_accounts, budget_records, fiscal_records

router = APIRouter(prefix="/api/v1/budget-records", tags=["Budget records"])

Part = Optional[Literal["first-3-months", "first-6-months", "first-9-months"]]
YEAR = Query("2025-26", description="A financial year, such as 2025-26", max_length=12)
PART = Query(None, description="Leave out for a full year. Part of a year is never sent as a year.")


def _answer(read, *args):
    try:
        return read(*args)
    except budget_records.UnknownRecord as missing:
        raise HTTPException(status_code=404, detail=str(missing)) from missing


@router.get("/periods")
def get_periods():
    """Which years, and parts of years, can be asked for, and which the public pages show first."""
    held = budget_records.periods()

    def full(kind: str) -> Optional[str]:
        return max((report["year"] for report in held[kind] if report["is_full_year"]), default=None)

    return {**held, "years": {
        # The newest full year. Part of a year never comes first.
        "county_spending": full("counties"),
        "national_spending": full("national"),
        "plan": max(year["path"] for year in fiscal_records.fiscal_years()["years"]),
        "county_audit": max(year["year"] for year in audit_accounts.county_years()),
        "national_audit": max(audit_accounts.national_years()),
    }}


@router.get("/counties")
def get_counties(year: str = YEAR, part: Part = PART):
    """All 47 counties in one report, with the totals the report prints."""
    return _answer(budget_records.counties, year, part)


@router.get("/counties/{county}")
def get_county(county: str, year: str = YEAR, part: Part = PART):
    """One county, with its income streams and the ages of its unpaid bills."""
    return _answer(budget_records.county, county, year, part)


@router.get("/national")
def get_national(year: str = YEAR, part: Part = PART):
    """What ministry groups and their offices were given, spent and promised."""
    return _answer(budget_records.national, year, part)
