"""Debt and budget records for the pages: figures read in the reports, each with its page.

These routes need no database, so an outage or a blocked publisher never blanks
them: each source carries the day it was last read.
"""
from fastapi import APIRouter, HTTPException

from services import fiscal_records

router = APIRouter(tags=["Debt and budget records"])


@router.get("/api/v1/debt/records")
def debt_records():
    return fiscal_records.debt_overview()


@router.get("/api/v1/debt/records/lenders")
def debt_records_lenders():
    return fiscal_records.debt_lenders()


@router.get("/api/v1/debt/records/payments")
def debt_records_payments():
    return fiscal_records.debt_payments()


@router.get("/api/v1/debt/records/bonds")
def debt_records_bonds():
    return fiscal_records.bond_repayments()


@router.get("/api/v1/debt/records/history")
def debt_records_history():
    return fiscal_records.debt_history()


@router.get("/api/v1/fiscal/years")
def fiscal_years():
    return fiscal_records.fiscal_years()


@router.get("/api/v1/fiscal/years/{year}")
def fiscal_year(year: str):
    body = fiscal_records.fiscal_year(year)
    if body is None:
        raise HTTPException(status_code=404, detail="We have no record for that year.")
    return body
