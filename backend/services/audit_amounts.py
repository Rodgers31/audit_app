"""How many findings carry an amount. Never what the amounts come to.

The same money can sit in more than one finding, and most of the sums an
auditor writes down are background: a budget, a balance, a year's payments. A
total of them measures nothing, so the site does not publish one. It used to,
and showed Nairobi "flagged" for 4.6 times its yearly budget.
"""
import math
from typing import Literal, Optional

from pydantic import BaseModel

from sqlalchemy import String, case, cast, func, null

from models import Audit
from services.publication_gate import publishable_audit_criterion


#: Why every total is null. Pages print it as words, so it reads as a sentence.
NOT_ADDED_UP = "audit_amounts_are_not_added_up"

#: Why one finding has no amount.
NO_SUM_IN_QUESTION = "no_single_sum_in_question"


class AuditAmountCoverage(BaseModel):
    status: Literal["complete", "partial", "unavailable"]
    reason: Optional[str] = None
    total_findings: int
    findings_with_amount: int
    findings_without_amount: int
    findings_with_invalid_amount: int
    withheld_findings: int


def finite_audit_amount(column=Audit.amount):
    """Exclude PostgreSQL numeric NaN/infinities before SUM (NULL stays NULL)."""
    return case((~cast(column, String).in_(("NaN", "Infinity", "-Infinity")), column),
                else_=None)


def audit_amount_columns(criterion=None, *, scope_criterion=None):
    """Coverage in one query, optionally per SQL group.

    The first column was a subtotal. It is kept as NULL so that every caller
    still unpacks five values.

    Raw count distinguishes an empty scope from one with only withheld findings.
    Callers apply entity, period, and classification filters to the whole query.
    """
    if criterion is None:
        criterion = publishable_audit_criterion()
    amount = case((criterion, finite_audit_amount()))
    return (
        null(),
        func.count(case((criterion, Audit.id))),
        func.count(amount),
        func.count(case((criterion, Audit.amount))),
        (func.count(Audit.id).filter(scope_criterion) if scope_criterion is not None
         else func.count(Audit.id)),
    )


def audit_amount_result(row=None, *, reason=None):
    """``(None, coverage)``. The total is never published; the counts are.

    The first value stays so that a caller's shape does not change. It is null
    with a reason, whatever the rows hold.
    """
    _subtotal, published, finite, stored, raw = row or (None, 0, 0, 0, 0)
    if reason is None:
        reason = NOT_ADDED_UP
        if not published:
            reason = "no_publishable_findings" if raw else "no_findings"
    return None, {
        "status": "unavailable",
        "reason": reason,
        "total_findings": published,
        "findings_with_amount": finite,
        "findings_without_amount": published - stored,
        "findings_with_invalid_amount": stored - finite,
        "withheld_findings": raw - published,
    }


def finite_stored_audit_amount(value):
    """Return a finite ORM amount without losing precision before summation."""
    if value is None or isinstance(value, bool) or not math.isfinite(value):
        return None
    return value


def audit_amount_for_rows(audits, withheld=0):
    """Summarize the same in-memory published rows that the reader sees."""
    stored = [audit.amount for audit in audits if audit.amount is not None]
    finite = [value for value in map(finite_stored_audit_amount, stored) if value is not None]
    published = len(audits)
    return audit_amount_result((
        None,
        published,
        len(finite),
        len(stored),
        published + withheld,
    ))
