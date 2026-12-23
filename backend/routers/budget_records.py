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

from services import budget_records

router = APIRouter(prefix="/api/v1/budget-records", tags=["Budget records"])

Part = Optional[Literal["first-3-months"]]
YEAR = Query("2025-26", description="A financial year, such as 2025-26", max_length=12)
PART = Query(None, description="Leave out for a full year. Three months are never sent as a year.")


def _answer(read, *args):
    try:
        return read(*args)
    except budget_records.UnknownRecord as missing:
        raise HTTPException(status_code=404, detail=str(missing)) from missing


@router.get("/periods")
def get_periods():
    """Which years, and parts of years, can be asked for."""
    return budget_records.periods()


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
