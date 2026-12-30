"""Every audit report was read from its first numbered paragraph to its last."""
from __future__ import annotations

from services import audit_accounts, audit_records

NAME = "Every audit report we publish was read to its end."


def run(session) -> list[str]:
    from models import SourceDocument

    problems = []
    year = audit_accounts.national_years()[0]
    last = audit_accounts.national_report(year)["last_paragraph"]
    documents = [
        meta for url, meta in session.query(SourceDocument.url, SourceDocument.meta)
        if (report := audit_accounts.report_for_url(url))
        and report["scope"] == "national" and report["year"] == year
    ]
    if not documents:
        problems.append(f"The {year} national audit report is not in the database.")
    for meta in documents:
        stats = (meta if isinstance(meta, dict) else {}).get("extraction_stats") or {}
        if not audit_accounts.read_to_the_end(stats, year):
            problems.append(
                f"The {year} national audit report was read to paragraph"
                f" {stats.get('last_paragraph') or 'unknown'} of {last}, with"
                f" {stats.get('missing_paragraphs', 'an unknown number of')} left out."
                " The site shows no national findings until it is read to the end."
            )

    # A county volume has a chapter for each of the 47 counties.
    places = audit_records._places(audit_records._county_names(session))
    held = {
        (row.year, places[row.entity_id][0], office)
        for office in ("executive", "assembly")
        for row in audit_records._rows(session, scope="county", entity_ids=list(places), office=office)
    }
    for county_year in audit_accounts.county_years():
        for office in ("executive", "assembly"):
            missing = sorted(c for c in county_year["counties"]
                             if (county_year["year"], c, office) not in held)
            if missing:
                problems.append(
                    f"The {county_year['year']} report on county {office} offices has no finding"
                    f" for {len(missing)} of 47 counties, starting with {', '.join(missing[:3])}."
                )
    return problems
