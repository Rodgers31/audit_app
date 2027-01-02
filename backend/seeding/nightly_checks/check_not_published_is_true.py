"""Before the site says "Not published", has anyone looked in the report?

The report can print the figure and the site drop it, and that has happened
(#1324). The report's tables are in ``data/reference/controller_of_budget``, so
this needs no download. The other way the words go wrong is a newer report
nobody has read: ``check_new_reports_are_read.py``.
"""
from __future__ import annotations

from services import budget_records

NAME = 'Where the site says "Not published", the report really doesn\'t print it.'

# ── The report prints it and the site doesn't ───────────────────────────────

def _printed(report: dict, table: str, column: str) -> dict:
    """The counties that have a figure in this column, by slug."""
    return {slug: row[column] for slug, row in report["tables"][table]["rows"].items() if row.get(column) is not None}


def _shown(session, report: dict) -> dict:
    """What today's county pages can show, by measure, as sets of county slugs."""
    from models import DebtCategory, Entity, EntityType, Loan
    from services.entity_financials import entity_financial_series, summary_budget_source
    from services.publication_gate import select_county_pending_bills

    slugs = {entity.id: budget_records.county_slug(entity.canonical_name)
             for entity in session.query(Entity).filter(Entity.type == EntityType.COUNTY)}
    rates = {
        slugs[entity_id]
        for entity_id, summaries in entity_financial_series(session, list(slugs)).items()
        for summary in summaries
        if summary["execution_rate"] is not None and summary_budget_source(summary) == "cob_cbirr"
        and budget_records.year_key((summary["fiscal_period"] or {}).get("label")) == report["year"]
    }
    owed = {}
    for loan in session.query(Loan).filter(Loan.debt_category == DebtCategory.PENDING_BILLS,
                                           Loan.entity_id.in_(list(slugs))):
        owed.setdefault(slugs[loan.entity_id], []).append(loan)
    bills = {slug for slug, loans in owed.items()
             if select_county_pending_bills(loans, as_at=report["covers_to"])["amount"] is not None}
    return {"counties": set(slugs.values()), "rates": rates, "bills": bills}


def _names(slugs) -> str:
    names = [budget_records.county_name(slug) for slug in sorted(slugs)]
    return ", ".join(names) if len(names) < 5 else f"{', '.join(names[:3])} and {len(names) - 3} more"


def dropped_figures(session) -> list[str]:
    report = budget_records.newest_full_year("county")
    shown = _shown(session, report)
    if not shown["counties"]:
        return ["The database holds no counties, so nothing could be compared with the report."]
    problems = []
    for measure, words, table, column in (("rates", "spending rate", "budget", "spent"),
                                          ("bills", "unpaid bills", "unpaid_bills", "total")):
        missing = set(_printed(report, table, column)) - shown[measure]
        if missing:
            entry = report["tables"][table]
            problems.append(
                f"{report['year']} {words}: missing on the site for {len(missing)} "
                f"{'county' if len(missing) == 1 else 'counties'} ({_names(missing)}), but the report prints "
                f"{'it' if len(missing) == 1 else 'them'} in {entry['table']}, PDF page {entry['pages'][0]}.")
    return problems


def run(session) -> list[str]:
    return dropped_figures(session)
