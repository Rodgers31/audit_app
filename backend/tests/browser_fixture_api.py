"""Loopback-only browser test API: real app, isolated SQLite, synthetic records.

Never connects to a deployment database and never starts ingestion/schedulers.
Control routes live only in this executable test harness, not the application.
"""

import os
import secrets
import sys
import tempfile
from pathlib import Path
from typing import Literal

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
PERSISTENT_DB = os.environ.get("AUDIT_BROWSER_FIXTURE_DB")
ROOT = Path(PERSISTENT_DB).parent if PERSISTENT_DB else Path(tempfile.mkdtemp(prefix="auditgava-browser-"))
ROOT.mkdir(parents=True, exist_ok=True)
os.environ.update(
    DATABASE_URL=f"sqlite:///{PERSISTENT_DB or ROOT / 'data.sqlite'}",
    REDIS_URL="",
    ENVIRONMENT="test",
    REVALIDATE_SECRET="browser-test-only-secret",
    RENDER_GIT_COMMIT="a" * 40,
    CACHE_GENERATION_FILE=str(ROOT / "generation"),
    CORS_ORIGINS=os.environ.get("LOCAL_DEV_CORS_ORIGINS", "http://127.0.0.1:3125,http://localhost:3125"),
    DISABLE_RATE_LIMIT="true",
)

import request_database

# The production request pool protects a shared service. This SQLite fixture
# also serves Next's parallel build-time reads, so reserve local-only capacity.
request_database.POOL_SIZE = 32

import database
from dev_fixtures import block_external_http, seed_local_fixture
from models import BudgetLine, SourceDocument

seed_local_fixture(database)

# The ephemeral acceptance fixture exercises the Explorer's published-zero
# contract. Keep the reusable local-preview database on its strict base fixture.
if not PERSISTENT_DB:
    with database.SessionLocal() as db:
        county_budget_report = db.get(SourceDocument, 1)
        county_budget_report.publisher = "Controller of Budget"
        county_budget_report.url = "https://cob.go.ke/synthetic-browser-acceptance.pdf"
        county_budget_report.content_type = "application/pdf"
        db.commit()

import main
from contextlib import asynccontextmanager


@asynccontextmanager
async def _no_lifespan(app):
    yield


main.app.router.lifespan_context = _no_lifespan
main.app.router.on_startup.clear()
main.app.router.on_shutdown.clear()
block_external_http()

county_source_available = True
debt_fixture_state = "unavailable"
debt_fixture_amounts = {"initial": 12_000_000_000_000, "updated": 13_000_000_000_000, "zero": 0}


@main.app.middleware("http")
async def public_data_fixture(request, call_next):
    if request.url.path == "/api/v1/counties" and not county_source_available:
        from fastapi.responses import JSONResponse

        return JSONResponse({"reason": "browser_fixture_absence"}, status_code=503)
    # Default to absence so browser-only observations can use their own data.
    if request.url.path == "/api/v1/debt/headline":
        from fastapi.responses import JSONResponse

        if debt_fixture_state == "unavailable":
            return JSONResponse({"status": "error", "observation": None}, status_code=503)
        amount = debt_fixture_amounts.get(debt_fixture_state)
        if amount is None:
            return JSONResponse({"status": "no_data", "observation": None})
        september = debt_fixture_state == "updated"
        total = 13_532_780_000_000 if september else 13_097_471_100_000
        return JSONResponse({"status": "success", "observation": {
            "as_of": "2026-09-30" if september else "2026-06-30",
            "total_debt_kes": 0 if debt_fixture_state == "zero" else total,
            "domestic_debt_kes": None,
            "external_debt_kes": None,
            "scope": "gross_public_and_publicly_guaranteed_debt",
            "source": {
                "publisher": "The National Treasury" if september else "Central Bank of Kenya",
                "title": "Synthetic browser acceptance observation",
                "url": "https://www.treasury.go.ke/synthetic-browser-headline.pdf" if september
                else "https://www.centralbank.go.ke/synthetic-browser-headline.pdf",
                "page": 1 if september else 56,
            },
            "precision_kes": 10_000_000 if september else 100_000,
        }})
    if request.url.path == "/api/v1/debt/national":
        from fastapi.responses import JSONResponse

        amount = debt_fixture_amounts.get(debt_fixture_state)
        if amount is not None:
            return JSONResponse({"status": "success", "data": {"total_outstanding": amount}})
        if debt_fixture_state == "no-data":
            return JSONResponse({
                "status": "no_data",
                "reason": "not_yet_seeded",
                "data": {"total_debt": None, "total_outstanding": None},
            })
        return JSONResponse(
            {"status": "unavailable", "reason": "browser_fixture_absence"},
            status_code=503,
        )
    return await call_next(request)


@main.app.post("/__fixture/debt/{state}")
def change_debt(state: Literal["unavailable", "no-data", "initial", "updated", "zero"]):
    global debt_fixture_state
    debt_fixture_state = state
    return {"state": state}


@main.app.post("/__fixture/counties/{state}")
def change_county_source(state: Literal["available", "unavailable"]):
    global county_source_available
    county_source_available = state == "available"
    return {"state": state}


@main.app.post("/__fixture/budget/{amount}")
def change_budget(amount: int):
    if amount not in {100000000000, 125000000000}:
        from fastapi import HTTPException

        raise HTTPException(
            400, "Only the two synthetic acceptance amounts are permitted"
        )
    with database.SessionLocal() as db:
        db.get(BudgetLine, 2).allocated_amount = amount
        db.commit()
    return {"amount": amount, "cache_cleared": False}


if __name__ == "__main__":
    import uvicorn
    from routers import cache_invalidation

    # The browser fixture owns one worker on every platform. The separate
    # Linux loopback acceptance covers discovery of the real process census.
    worker = f"{os.getpid()}:1"
    instance = secrets.token_hex(32)

    def fixture_census():
        return {
            "scope": "container", "instance": instance, "supervisor": worker,
            "workers": [worker], "worker": worker,
        }

    cache_invalidation.serving_census = fixture_census

    uvicorn.run(main.app, host="127.0.0.1", port=int(os.environ.get("AUDIT_BROWSER_FIXTURE_PORT", "8125")))
