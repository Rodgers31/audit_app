"""An amount beside a finding is the one sum its own words dispute."""
from __future__ import annotations

from sqlalchemy import func

from services import audit_plain_words, audit_records

NAME = "Every amount beside an audit finding is a sum the auditor disputes."


def not_printed(row) -> bool:
    """A sum the finding doesn't print: a person's, or the one beside it.

    A person's is no longer shown then, so without this nobody would hear of it.
    """
    named = (audit_plain_words.plain_entry(row.key) or {}).get("amount")
    if named is not None and audit_plain_words.persons_amount(row.key, row.text) is None:
        return True
    return row.amount is not None and not audit_plain_words.prints_sum(row.text, row.amount)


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
             [r.key for r in rows if not_printed(r)]),
            ("have an amount above the county's whole yearly budget",
             [r.key for r in shown if budgets.get(r.entity_id) and r.amount > budgets[r.entity_id]]),
            ("have a stored amount that is not the sum in question",
             [r.key for r in rows if stored.get(r.id) != r.amount]),
        ):
            if keys:
                problems.append(f"{len(keys)} {scope} findings {problem}, starting with {keys[0]}.")
    return problems
