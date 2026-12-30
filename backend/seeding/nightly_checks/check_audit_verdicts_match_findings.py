"""The auditor's verdict lists agree with the findings read from the chapters.

The lists and the chapters are read separately, so one can check the other: an
account with problems in parts has findings given as the basis for that
verdict, and a clean one has none.
"""
from __future__ import annotations

from collections import defaultdict

from services import audit_accounts, audit_records

NAME = "The auditor's verdict lists agree with the findings in each chapter."

WORD = {"parts": "qualified", "wrong": "adverse", "unjudged": "disclaimer"}

#: Where the report disagrees with itself. Its list is what we show.
REPORT_DISAGREES = {
    "2024/25": {
        "1071-33": "in the list of problems in parts, but its chapter gives no basis for that",
        "1083-5": "in the clean list, but its chapter gives a basis for a qualified opinion",
        "1109-6": "in the clean list, but its chapter gives a basis for a qualified opinion",
    }
}


def _national(session) -> list[str]:
    from models import Audit

    year = audit_accounts.national_years()[0]
    report = audit_accounts.national_report(year)
    problems = []
    found = audit_records._verdict_counts(a["verdict"] for a in report["accounts"])
    if {k: found[k] for k in report["counts"]} != report["counts"]:
        problems.append(f"The {year} national accounts don't add up to the auditor's own lists.")
    rows = audit_records._rows(session, scope="national", year=year)
    if not rows or audit_records._unfinished(session, rows):
        return problems  # the reading check says so already
    headings = dict(
        session.query(Audit.id, Audit.provenance[0]["heading"].as_string())
        .filter(Audit.source_document_id.in_({row.document_id for row in rows}))
    )
    basis = defaultdict(set)
    for row in rows:
        heading = (headings.get(row.id) or "").lower()
        if row.account and heading.startswith("basis for"):
            basis[row.account["id"]].update(w for w in WORD.values() if w in heading)
    wrong = [
        account["name"] for account in report["accounts"]
        if basis[account["id"]] != ({WORD[account["verdict"]]} if account["verdict"] in WORD else set())
        and account["id"] not in REPORT_DISAGREES.get(year, {})
    ]
    if wrong:
        problems.append(
            f"{len(wrong)} national accounts have a {year} verdict their own chapter doesn't"
            f" support, starting with {wrong[0][:100]}."
        )
    return problems


def _counties(session) -> list[str]:
    places = audit_records._places(audit_records._county_names(session))
    rows = audit_records._rows(session, scope="county", entity_ids=list(places), office="executive")
    serious = {(row.year, places[row.entity_id][0]) for row in rows if row.level == "serious"}
    problems = []
    for held in audit_accounts.county_years():
        wrong = sorted(
            county for county, row in held["counties"].items()
            if (row["verdict"] in ("wrong", "unjudged")) != ((held["year"], county) in serious)
        )
        if wrong:
            problems.append(
                f"{held['year']}: the verdict and the findings disagree for {len(wrong)}"
                f" county executives, starting with {', '.join(wrong[:3])}."
            )
    return problems


def run(session) -> list[str]:
    return _national(session) + _counties(session)
