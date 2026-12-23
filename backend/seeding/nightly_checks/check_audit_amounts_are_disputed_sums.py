"""An amount beside a finding is the one sum its own words dispute."""
from __future__ import annotations

from sqlalchemy import func

from services import audit_records

NAME = "Every amount beside an audit finding is a sum the auditor disputes."


def printed(amount, text: str) -> bool:
    """Is this sum in the auditor's words, in figures or as "19.1 billion"?"""
    text = " ".join(text.split()).replace(", ", ",")
    if f"{int(amount):,}" in text or str(int(amount)) in text:
        return True
    return any(f"{float(amount) / size:g} {word}" in text.lower()
               for size, word in ((1e9, "billion"), (1e6, "million")))


def run(session) -> list[str]:
    from models import Audit, BudgetLine

    places = audit_records._places(audit_records._county_names(session))
    budgets = dict(
        session.query(BudgetLine.entity_id, func.max(BudgetLine.allocated_amount))
        .filter(BudgetLine.entity_id.in_(list(places)), BudgetLine.category == "Total Budget")
        .group_by(BudgetLine.entity_id)
    )
    problems = []
    for scope in ("national", "county"):
        rows = audit_records._rows(session, scope=scope, entity_ids=list(places))
        audit_records._load_words(session, rows, county=scope == "county")
        stored = dict(session.query(Audit.id, Audit.amount).filter(Audit.amount.isnot(None)))
        shown = [row for row in rows if row.amount is not None]
        for problem, keys in (
            ("have an amount that isn't in the auditor's words",
             [r.key for r in shown if not printed(r.amount, r.text)]),
            ("have an amount above the county's whole yearly budget",
             [r.key for r in shown if budgets.get(r.entity_id) and r.amount > budgets[r.entity_id]]),
            ("have a stored amount that is not the sum in question",
             [r.key for r in rows if stored.get(r.id) != r.amount]),
        ):
            if keys:
                problems.append(f"{len(keys)} {scope} findings {problem}, starting with {keys[0]}.")
    return problems
