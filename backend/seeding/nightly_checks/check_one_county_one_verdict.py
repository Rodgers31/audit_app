"""A county has one verdict a year: its executive's, everywhere on the site.

The top of the page, the history table and the score read the same list. What
can still go wrong is the list itself: a county missing or misspelt, or new
findings published before the new list is held.
"""
from __future__ import annotations

from services import audit_accounts, audit_records

NAME = "Each county has one auditor's verdict for each year."


def run(session) -> list[str]:
    counties = audit_records._county_names(session)
    years = audit_accounts.county_years()
    problems = []
    if len(counties) != 47:
        problems.append(f"{len(counties)} of 47 counties match the auditor's list.")
    for key in sorted(years[0]["counties"]):
        held = [row["year"] for row in audit_accounts.county_verdicts(key)]
        if held != [year["year"] for year in years]:
            problems.append(f"{key} has verdicts for {len(set(held))} of {len(years)} years.")
        top = audit_accounts.newest_county_verdict(key)
        if top is None or top["verdict"] not in audit_accounts.LABELS:
            problems.append(f"{key} has no verdict for {years[0]['year']}.")
    rows = audit_records._rows(session, scope="county",
                               entity_ids=[i for place in counties.values() for i in place["ids"]])
    newest = max((row.year for row in rows), default=None)
    if newest and newest > years[0]["year"]:
        problems.append(
            f"Findings for {newest} are published, but the newest verdicts held are for"
            f" {years[0]['year']}. County grades would use the old verdict."
        )
    return problems
