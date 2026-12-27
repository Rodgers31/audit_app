"""Before the site says "Not published", has anyone looked in the report?

Two ways the words go wrong, and both have happened (#1324). The report prints
the figure and the site drops it, or the publisher has put out a newer report
that nobody has read. The report's tables are in
``data/reference/controller_of_budget``, so the first needs no download. A list
that can't be read is reported, because silence would look like having looked:
as a gap when the site did not serve us, and as a problem when its page opened
and named no report.
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import logging
import re

from seeding.cob_cbirr import HTML_HEADERS, LISTING_URL, REPORTS_LISTING_URL
from seeding.cob_discovery import _WPDM_RE
from seeding.nightly_checks import Gap
from seeding.publisher_outage import no_answer, own_page
from services import budget_records

logger = logging.getLogger("seeding.nightly_checks.not_published_is_true")

NAME = 'Where the site says "Not published", the report really doesn\'t print it.'

_NATIONAL_LISTS = (
    "https://cob.go.ke/reports/national-government-budget-implementation-review-reports/",
    "https://cob.go.ke/publications/national-government-budget-implementation-review-reports/",
)
_LISTS = {"county": (LISTING_URL, REPORTS_LISTING_URL), "national": _NATIONAL_LISTS}
#: On 26 December 2026 this site took up to 27 seconds to open a connection and
#: 33 to answer. The check waited 15, so it never got a list to read.
_WAIT_SECONDS = 60
_YEAR = re.compile(r"(?:fy|financial-year)-?(20\d\d)-(?:20)?(\d\d)(?!\d)")
_PARTS = ((3, ("first-quarter", "first-three-months")), (6, ("half", "six-months")), (9, ("nine-months",)))
_MONTHS = {3: "the first 3 months of ", 6: "the first half of ", 9: "the first 9 months of ", 12: ""}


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
    report = max((r for r in map(budget_records.load, budget_records.COUNTY_REPORTS) if r["part"] is None),
                 key=lambda r: r["covers_to"])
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


# ── The publisher has something newer ───────────────────────────────────────

def covers(slug: str):
    """``(2026, 3)`` for the first three months of 2026/27, from a report's address."""
    slug = slug.lower()
    match = _YEAR.search(slug)
    if not match or int(match[2]) != (int(match[1]) + 1) % 100:
        return None
    months = next((n for n, words in _PARTS if any(word in slug for word in words)), 12)
    if months == 12 and re.search(r"quarter|months", slug):
        return None
    return int(match[1]), months


def _in_use(level: str):
    keys = budget_records.COUNTY_REPORTS if level == "county" else budget_records.NATIONAL_REPORTS
    return max((int(r["year"][:4]), 12 if r["part"] is None else 3) for r in map(budget_records.load, keys))


def _read(url: str) -> str:
    import httpx

    response = httpx.get(url, headers=HTML_HEADERS, timeout=_WAIT_SECONDS, follow_redirects=True)
    response.raise_for_status()
    return own_page(response, "Controller of Budget", or_any="wpdmdl=")


def _listed(level: str, read) -> tuple[set, str | None]:
    """Every report on the publisher's list, from the first address that has any.

    With none, also the kind of silence, if the site served us at no address.
    """
    silence = []
    for url in _LISTS[level]:
        try:
            page = read(url)
        except Exception as exc:
            logger.warning("Couldn't read %s (%s)", url, type(exc).__name__)
            silence.append(no_answer(exc))
            continue
        silence.append(None)
        slugs = [m["url"].split("?")[0] for m in _WPDM_RE.finditer(page)]
        found = {covers(s) for s in slugs if "budget-implementation-review" in s and level in s} - {None}
        if found:
            return found, None
    return set(), silence[-1] if all(silence) else None


def newer_reports(read=_read) -> list[str]:
    with ThreadPoolExecutor(max_workers=2) as pool:
        lists = dict(zip(_LISTS, pool.map(lambda level: _listed(level, read), _LISTS)))
    problems = []
    for level, (found, silence) in lists.items():
        if silence:
            problems.append(Gap(f"The Controller of Budget's site did not serve us its list of {level} reports "
                                f"({silence}), so nobody has looked for a newer one."))
            continue
        if not found:
            problems.append(f"Couldn't read the Controller of Budget's list of {level} reports, "
                            "so nobody has looked for a newer one.")
            continue
        newest = max(found)
        if newest > _in_use(level):
            year, months = newest
            problems.append(f"The Controller of Budget has a newer {level} report, for {_MONTHS[months]}"
                            f"{year}/{(year + 1) % 100:02d}. Read it before saying a figure isn't published.")
    return problems


def run(session) -> list[str]:
    return dropped_figures(session) + newer_reports()
