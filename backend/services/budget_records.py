"""The Controller of Budget's figures, as the reports print them.

Each report is one record, read whole out of the published PDF and checked
against the report's own total rows. A release carries some of them as files in
``data/reference/controller_of_budget``. One the owner put on the site stands in
a private table (``services/report_rows.py``) and takes the place of the file for
the same months. Nothing mixes the two: a figure cannot be older or newer than
the report it names.

What readers get is kept in memory. It is read again when a report goes up or is
put back, and when the server starts. Without the database they keep the last
good copy, or else the files.

Rules the routes keep:

* money is whole Kenya shillings in ``*_kes`` fields; shares are per cent in
  ``*_pct`` fields;
* a missing figure is ``None`` and its reason is in ``absent`` beside it;
* three months are never offered as a year: a part-year record is returned only
  when the caller names the part, and carries no pass or fail.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
from functools import lru_cache
from pathlib import Path
from typing import Callable, Dict, List, Optional

from cache.invalidation import register_local_cache

logger = logging.getLogger(__name__)

FOLDER = Path(__file__).resolve().parents[1] / "data" / "reference" / "controller_of_budget"

LEVELS = ("county", "national")
PART_LABELS = {None: None, "first-3-months": "first 3 months", "first-6-months": "first 6 months",
               "first-9-months": "first 9 months"}
#: How much of the year each holds. A year adds up from 1 July.
MONTHS = {"first-3-months": 3, "first-6-months": 6, "first-9-months": 9, None: 12}

#: AuditGava's own line. No law or report sets it, and the pages must say so.
SPENDING_MARK = 70

COUNTY_NAMES = {
    "elgeyo-marakwet": "Elgeyo Marakwet", "homa-bay": "Homa Bay", "muranga": "Murang’a",
    "taita-taveta": "Taita Taveta", "tana-river": "Tana River", "tharaka-nithi": "Tharaka Nithi",
    "trans-nzoia": "Trans Nzoia", "uasin-gishu": "Uasin Gishu", "west-pokot": "West Pokot",
}
AGE_BANDS = ("under_1_year", "from_1_to_2_years", "from_2_to_3_years", "over_3_years")
NOT_LOADED = "The report has this in each county’s own section. We have not loaded it yet."


class UnknownRecord(LookupError):
    """No report covers what was asked for."""


@lru_cache(maxsize=None)
def load(key: str) -> dict:
    """One file of the release. What readers see is ``reports``."""
    return json.loads((FOLDER / f"{key}.json").read_text(encoding="utf-8"))


# ── What readers see now ────────────────────────────────────────────────────

def covers(report: dict) -> tuple:
    """The year it began, and how many months it holds, so the newest is the largest."""
    return int(report["year"][:4]), MONTHS[report["part"]]


def released(level: str) -> List[dict]:
    """The reports this release carries as files."""
    return [load(path.stem) for path in sorted(FOLDER.glob(f"{level}_*.json"))]


def _in_order(records: List[dict]) -> List[dict]:
    """Full years first, and the newest first among them. Then the parts of a year."""
    return sorted(records, key=lambda r: (r["part"] is not None, *(-n for n in covers(r))))


def together(up: List[dict], hidden: set) -> Dict[str, List[dict]]:
    """One record for each kind, year and part: the one that is up, and else the release's file."""
    found = {}
    for level in LEVELS:
        mine = {covers(r): r for r in released(level) if (level, r["sha256"]) not in hidden}
        mine.update({covers(r): r for r in up if r["level"] == level})
        found[level] = _in_order(list(mine.values()))
    return found


def _session():
    from database import request_session

    return request_session()


class _Shown:
    """What readers get, kept in memory and changed all at once."""

    LOOK_AGAIN = 300   # only if a press never reached this process
    TRY_AGAIN = 60     # while the database doesn't answer

    def __init__(self, session: Callable = _session):
        self.session = session
        self._lock = threading.Lock()
        self._told = 0          # counts every time we were told that something changed
        self._kept: Optional[dict] = None
        self._mark = None       # what the table said then
        self._as_of_told = -1
        self._next_look = 0.0

    def changed(self) -> int:
        """Something went up or was put back. Nobody gets the old answer after this, as long as the database answers."""
        self._told += 1
        return 1

    def now(self) -> dict:
        kept, told = self._kept, self._told
        if kept is not None and self._as_of_told == told and time.monotonic() < self._next_look:
            return kept
        # After a change everybody waits for the new answer. For a mere look, the others go on with what we have.
        if not self._lock.acquire(blocking=kept is None or self._as_of_told != told):
            return kept
        try:
            if self._kept is None or self._as_of_told != self._told or time.monotonic() >= self._next_look:
                self._look()
            return self._kept
        finally:
            self._lock.release()

    def _look(self) -> None:
        told = self._told  # a press while we read means reading once more
        try:
            mark, found = self._read()
        except Exception as error:
            if self._kept is None:
                self._kept = together([], set())
            logger.warning("The reports the owner put up could not be read (%s). Readers get %s.", type(error).__name__,
                           "the last good copy" if self._mark is not None else "the files of this release")
            self._as_of_told, self._next_look = told, time.monotonic() + self.TRY_AGAIN
            return
        if found is not None:
            self._kept = together(found["up"], found["hidden"])
        self._mark, self._as_of_told, self._next_look = mark, told, time.monotonic() + self.LOOK_AGAIN

    def _read(self) -> tuple:
        from services import report_rows

        with self.session() as db:
            mark = report_rows.mark(db)
            return mark, None if mark == self._mark and self._kept is not None else report_rows.what_readers_get(db)


_shown = _Shown()


def changed() -> int:
    """A report went up or was put back: nobody gets the old answer after this."""
    return _shown.changed()


register_local_cache("budget_records", changed)


def reports(level: str) -> List[dict]:
    """Every report of this kind a reader can ask for, the newest full year first."""
    return _shown.now()[level]


def newest_full_year(level: str) -> dict:
    return next(r for r in reports(level) if r["part"] is None)


def _offered(level: str) -> List[dict]:
    """For each year the full one, or the newest part of it. An older part still answers by its own address."""
    offered, years = [], set()
    for report in reports(level):
        if report["year"] not in years:
            years.add(report["year"])
            offered.append(report)
    return offered


def county_name(slug: str) -> str:
    return COUNTY_NAMES.get(slug) or slug.replace("-", " ").title()


def year_key(year: str) -> str:
    """``2025-26``, ``2025/26`` and ``FY2025/26`` all name the same year."""
    match = re.fullmatch(r"(?:FY\s*)?(\d{4})[-/](\d{2})", (year or "").strip(), re.I)
    return f"{match[1]}/{match[2]}" if match else ""


def county_slug(value: str) -> str:
    slug = re.sub(r"[^a-z]+", "-", (value or "").lower().replace("’", "").replace("'", "")).strip("-")
    slug = re.sub(r"-(city-)?county$", "", slug)
    return {"nairobi-city": "nairobi"}.get(slug, slug)


def find(level: str, year: str, part: Optional[str]) -> dict:
    wanted = year_key(year)
    for report in reports(level):
        if report["year"] == wanted and report["part"] == (part or None):
            return report
    raise UnknownRecord(f"no report for {year!r}" + (f", part {part!r}" if part else ""))


def pct(part: Optional[int], whole: Optional[int]) -> Optional[float]:
    return None if part is None or not whole else round(part / whole * 100, 1)


def _minus(whole: Optional[int], part: Optional[int]) -> Optional[int]:
    return None if whole is None or part is None else whole - part


def period(report: dict) -> dict:
    part = report["part"]
    return {
        "year": report["year"].replace("/", "-"),
        "part": part,
        "label": report["year"] + (f", {PART_LABELS[part]}" if part else ""),
        "covers_from": report["covers_from"],
        "covers_to": report["covers_to"],
        "is_full_year": part is None,
    }


def source(report: dict, page: int, table: Optional[str] = None, as_of: Optional[str] = None) -> dict:
    return {
        "publisher": report["publisher"], "title": report["title"], "table": table, "page": page,
        "url": report["url"], "link": f"{report['url']}#page={page}",
        "published_on": report["published"], "as_of": as_of or report.get("covers_to"),
        "sha256": report["sha256"],
    }


_MONTHS_IN_WORDS = {3: "Three", 6: "Six", 9: "Nine"}


def spending_mark(report: dict) -> dict:
    full = report["part"] is None
    return {
        "value": SPENDING_MARK, "set_by": "AuditGava", "is_legal_target": False, "applies": full,
        "why_not": None if full else
        f"{_MONTHS_IN_WORDS[MONTHS[report['part']]]} months are not a year, so no county passes or fails here.",
    }


# ── Counties ────────────────────────────────────────────────────────────────

class _Row:
    """One county's cells in one table, with the reasons for the empty ones."""

    def __init__(self, report: dict, table: str, slug: Optional[str]):
        self.table = report["tables"].get(table)
        self.report = report
        self.cells = {}
        if self.table:
            self.cells = self.table["printed_total"] if slug is None else self.table["rows"][slug]

    def __getitem__(self, column: str):
        return self.cells.get(column)

    def reason(self, column: str, default: Optional[str] = None) -> Optional[str]:
        if self.cells.get(column) is not None:
            return None
        return (self.cells.get("absent") or {}).get(column) or default or "The report leaves this blank."

    def source(self, as_of: Optional[str] = None) -> Optional[dict]:
        if not self.table:
            return None
        page = self.cells.get("page") or self.table["pages"][-1]
        return source(self.report, page, self.table["table"], as_of)


def _spending(report: dict, slug: Optional[str]) -> dict:
    budget, kinds = _Row(report, "budget", slug), _Row(report, "spending", slug)
    given, spent = budget["budget"], budget["spent"]
    entry = {
        "given_kes": given, "spent_kes": spent, "not_spent_kes": _minus(given, spent),
        "spent_pct": pct(spent, given), "spent_pct_printed": budget["rate"],
        "building": {
            "given_kes": budget["development_budget"], "spent_kes": budget["development_spent"],
            "spent_pct": pct(budget["development_spent"], budget["development_budget"]),
            "share_of_budget_pct": pct(budget["development_budget"], given),
        },
        "salaries_and_running_costs": {
            "given_kes": budget["recurrent_budget"], "spent_kes": budget["recurrent_spent"],
            "spent_pct": pct(budget["recurrent_spent"], budget["recurrent_budget"]),
        },
        "salaries_kes": kinds["salaries"], "running_costs_kes": kinds["running_costs"],
        "source": budget.source(), "kinds_source": kinds.source(),
    }
    return entry


def _own_income(report: dict, slug: Optional[str]) -> dict:
    row = _Row(report, "own_income", slug)
    return {
        "aim_kes": row["target"], "raised_kes": row["raised"], "raised_pct": pct(row["raised"], row["target"]),
        "fees_and_taxes": {"aim_kes": row["target_ordinary"], "raised_kes": row["raised_ordinary"]},
        "hospital_fees": {"aim_kes": row["target_hospital"], "raised_kes": row["raised_hospital"]},
        "counts_bills_sent": True,
        "source": row.source(),
    }


def _ages(report: dict, slug: Optional[str], table: str) -> Optional[dict]:
    row = _Row(report, table, slug)
    if not row.table:
        return None
    ages = {f"{band}_kes": row[band] for band in AGE_BANDS}
    blank = all(value is None for value in ages.values())
    return {
        **ages, "total_kes": row["total"],
        "absent_reason": row.reason("total") if row["total"] is None else (
            "The report gives this county’s total, with no ages." if blank else None),
        "source": row.source(),
    }


def _bills(report: dict, slug: Optional[str], given: Optional[int]) -> dict:
    row = _Row(report, "unpaid_bills", slug)
    as_of = report["covers_to"]
    entry = {
        "as_of": as_of, "total_kes": row["total"], "executive_kes": row["executive"],
        "assembly_kes": row["assembly"],
        # A share of a year's budget: with three months, still the year's budget.
        "share_of_budget_pct": pct(row["total"], given),
        "absent_reason": row.reason("total"),
        "assembly_absent_reason": row.reason("assembly"),
        "source": row.source(as_of),
    }
    return entry


def _all_ages(report: dict, slug: Optional[str], total: Optional[int]) -> dict:
    """Ages of the whole county's bills, and what the ages do not cover."""
    executive = _ages(report, slug, "bill_ages_executive")
    assembly = _ages(report, slug, "bill_ages_assembly")
    both = _ages(report, slug, "bill_ages_both")
    parts = [p for p in (executive, assembly, both) if p]
    known = [p for p in parts if any(p[f"{band}_kes"] is not None for band in AGE_BANDS)]
    summed = {
        f"{band}_kes": sum(p[f"{band}_kes"] or 0 for p in known) if known else None for band in AGE_BANDS
    }
    aged = sum(summed.values()) if known else None
    return {
        **summed, "aged_kes": aged,
        "no_age_given_kes": None if total is None or aged is None else max(0, total - aged),
        "absent_reason": None if known else (parts[0]["absent_reason"] if parts else "Not in this report."),
        "executive": executive, "assembly": assembly, "executive_and_assembly_together": both,
    }


def _money_in(report: dict, slug: Optional[str], given: Optional[int]) -> dict:
    row = _Row(report, "money_in", slug)
    names = ("from_national_kes", "raised_here_kes", "grants_kes", "left_from_last_year_kes", "other_kes",
             "total_kes", "never_came_kes")
    if not row.table:
        return {**dict.fromkeys(names), "absent_reason": NOT_LOADED, "source": None}
    got = row["received"]
    total = got["total"]
    here = sum(got[part] or 0 for part in ("own_ordinary", "own_hospital", "own_aia"))
    return {
        "from_national_kes": got["share"], "raised_here_kes": here, "grants_kes": got["grants"],
        "left_from_last_year_kes": got["balance"], "other_kes": got["other"], "total_kes": total,
        # Income that ran ahead of the plan is not money that "never came".
        "never_came_kes": None if total is None or given is None else max(0, given - total),
        "absent_reason": None, "source": row.source(),
    }


def _stalled(report: dict, slug: Optional[str]) -> dict:
    row = _Row(report, "stalled", slug)
    if not row.table:
        return {"projects": None, "cost_kes": None, "paid_kes": None,
                "absent_reason": "This report has no table of stopped projects.", "source": None}
    return {
        "projects": row["projects"], "cost_kes": row["value"], "paid_kes": row["paid"],
        "absent_reason": row.reason("projects") if row["value"] is None else None,
        "projects_absent_reason": row.reason("projects"),
        "reported_by": "the counties themselves", "source": row.source(),
    }


def _people(slug: Optional[str], given: Optional[int]) -> dict:
    census = load("census_2019")
    people = census["printed_total"] if slug is None else census["counties"][slug]
    return {
        "people": people, "people_counted_in": census["year"],
        "budget_per_person_kes": None if given is None else round(given / people),
        "source": source(census, census["page"], census["table"], as_of="2019-08-24"),
    }


def _notes(report: dict, slug: str) -> List[dict]:
    return [
        {"about": n["field"], "text": n["note"], "source": source(report, n["page"])}
        for n in report.get("notes", ()) if n["county"] == slug
    ] + _ages_above_total(report, slug)


def _ages_above_total(report: dict, slug: str) -> List[dict]:
    """A county whose bills by age add up to more than its bills, as printed."""
    total = _bills(report, slug, None)["total_kes"]
    ages = _all_ages(report, slug, total)
    aged = ages["aged_kes"]
    if total is None or aged is None or aged - total < 1_000_000:
        return []
    table = next(ages[k] for k in ("executive", "executive_and_assembly_together") if ages[k])
    return [{
        "about": "unpaid_bills_by_age", "source": table["source"],
        "text": f"The report’s ages for this county add up to KES {(aged - total) / 1e6:,.1f}M more than its unpaid bills.",
    }]


def _county(report: dict, slug: Optional[str]) -> dict:
    spending = _spending(report, slug)
    given = spending["given_kes"]
    bills = _bills(report, slug, given)
    return {
        "spending": spending, "own_income": _own_income(report, slug), "unpaid_bills": bills,
        "money_in": _money_in(report, slug, given), "stopped_projects": _stalled(report, slug),
        "people": _people(slug, given if report["part"] is None else None),
        "unpaid_bills_by_age": _all_ages(report, slug, bills["total_kes"]),
    }


def _slugs(report: dict) -> List[str]:
    return sorted(report["tables"]["budget"]["rows"])


def _differences(report: dict) -> List[dict]:
    """Where the report's own rows and total row disagree. We show both."""
    found = []
    for table in report["tables"].values():
        for column, gap in table["rows_differ_from_printed_total"].items():
            found.append({"table": table["table"], "column": column, "rows_minus_total": gap})
    return found


def counties(year: str, part: Optional[str] = None) -> dict:
    """Every county in one report, with the 47-county totals it prints."""
    report = find("county", year, part)
    rows = [{"id": slug, "name": county_name(slug), **_county(report, slug), "notes": _notes(report, slug)}
            for slug in _slugs(report)]
    mark = spending_mark(report)
    below = [r["id"] for r in rows if (r["spending"]["spent_pct"] or 0) < SPENDING_MARK]
    mark["counties_below"] = below if mark["applies"] else None
    return {
        "period": period(report), "all_counties": _county(report, None), "counties": rows,
        "spending_mark": mark, "report_disagrees_with_itself": _differences(report),
    }


def county(slug: str, year: str, part: Optional[str] = None) -> dict:
    """One county, with the parts of the report that are only about it."""
    report = find("county", year, part)
    slug = county_slug(slug)
    if slug not in report["tables"]["budget"]["rows"]:
        raise UnknownRecord(f"no county {slug!r}")
    owed = _Row(report, "owed_to_county", slug)
    streams = (report.get("income_streams") or {}).get(slug)
    reviewed = report.get("quoted", {}).get(slug)
    return {
        "period": period(report), "id": slug, "name": county_name(slug), **_county(report, slug),
        "spending_mark": spending_mark(report),
        "income_streams": _streams(report, streams),
        "owed_to_county": {
            "total_kes": owed["closing"] if owed.table else None,
            "absent_reason": owed.reason("closing") if owed.table else NOT_LOADED,
            "as_of": report["covers_to"], "source": owed.source(),
            **_owed_lines(report, reviewed),
        },
        "read_by_hand": _by_hand(report, reviewed),
        "notes": _notes(report, slug),
    }


def _streams(report: dict, streams: Optional[dict]) -> dict:
    if streams is None:
        return {"groups": [], "absent_reason": NOT_LOADED}
    groups = []
    for key, group in streams.items():
        groups.append({
            "key": key, "name": group.get("name"), "aim_kes": group.get("target"),
            "received_kes": group.get("received"), "absent_reason": group["absent_reason"],
            "streams": [
                {"name": s["label"], "printed_name": s["name"], "aim_kes": s["target"],
                 "received_kes": s["received"], "received_pct": pct(s["received"], s["target"]),
                 "source": source(report, s["page"])}
                for s in group["streams"]
            ],
            "source": source(report, group["page"]),
        })
    return {"groups": groups, "absent_reason": None}


def _owed_lines(report: dict, reviewed: Optional[dict]) -> dict:
    block = (reviewed or {}).get("owed_to_county_lines")
    if not block:
        return {"lines": [], "lines_absent_reason": NOT_LOADED, "everything_else_kes": None, "lines_source": None}
    lines = [{"name": x["name"], "printed_name": x["printed_name"], "amount_kes": x["amount"]}
             for x in block["lines"]]
    return {
        "lines": lines, "lines_absent_reason": None,
        "everything_else_kes": block["total"] - sum(x["amount_kes"] for x in lines),
        "lines_source": source(report, block["page"], as_of=block["as_of"]),
    }


def _by_hand(report: dict, reviewed: Optional[dict]) -> dict:
    """Figures that stand in a sentence, each with the sentence that prints it."""
    if not reviewed:
        return {"salaries": None, "overdraft": None, "other_spending": None, "travel": None,
                "absent_reason": NOT_LOADED}

    def told(block: dict) -> dict:
        return {"quotes": block["quotes"], "source": source(report, block["page"], as_of=block.get("as_of"))}

    pay, bank = reviewed["salaries"], reviewed["overdraft"]
    other, travel = reviewed["other_spending"], reviewed["travel"]
    return {
        "salaries": {
            "months_paid": pay["months_paid"], "months_in_year": pay["months_in_year"],
            "paid_from": pay["paid_from"], "paid_to": pay["paid_to"], "months_unpaid": pay["months_unpaid"],
            "owed_kes": pay["owed"], "as_of": pay["as_of"], **told(pay),
        },
        "overdraft": {"amount_kes": bank["amount"], "as_of": bank["as_of"], "lender": bank["lender"],
                      "used_for": bank["used_for"], **told(bank)},
        "other_spending": {"total_kes": other["total"], "not_explained_kes": other["not_explained"], **told(other)},
        "travel": {
            "inside_kenya_kes": travel["inside_kenya"], "abroad_kes": travel["abroad"],
            "trips": [{"people": t["people"], "place": t["place"], "amount_kes": t["amount"],
                       "purpose": t["purpose"], "printed_dates": t["printed_dates"], "note": t.get("note")}
                      for t in travel["largest_trips"]],
            **told(travel),
        },
        "absent_reason": None,
    }


# ── The money score ─────────────────────────────────────────────────────────

def money_score_inputs(report: dict, slug: str) -> Optional[dict]:
    """What a county's money score is worked out from, all out of one report.

    Its own income here is the money it really received. The pages show what the
    summary table says it raised, which for some counties counts bills nobody
    has paid yet. Both are in the report, and the score keeps to the first.
    """
    own = (report.get("money_score") or {}).get(slug)
    if own is None or slug not in report["tables"]["budget"]["rows"]:
        return None
    budget = report["tables"]["budget"]["rows"][slug]
    return {
        "figures": {
            "total_allocated": budget["budget"], "total_spent": budget["spent"],
            "pending_bills": report["tables"]["unpaid_bills"]["rows"][slug]["total"],
            "own_source_target": own["target"], "own_source_actual": own["received"],
        },
        "basis": own["basis"], "year": report["year"], "url": report["url"], "as_at": report["covers_to"],
    }


def county_score(name: str, asked: Optional[str], **stored) -> dict:
    """The figures behind a county's money score, out of the report readers see.

    ``stored`` is what our own table holds. The night fills that table before the
    owner has looked, so the newest year never comes from there. An older year
    somebody asks for does, as before, and a newer one than readers see has none.
    """
    report = newest_full_year("county")
    year = year_key(asked) if asked else report["year"]
    if year and year < report["year"]:
        return {"figures": stored, "sources": {}, "basis": None}
    inputs = money_score_inputs(report, county_slug(name)) if year == report["year"] else None
    if inputs is None:
        return {"figures": dict.fromkeys(stored), "sources": {}, "basis": None}
    label = f"FY{inputs['year']}"
    return {"figures": inputs["figures"], "basis": inputs["basis"], "sources": {
        "budget_absorption": (label, inputs["url"], None), "own_source_revenue": (label, inputs["url"], None),
        "pending_bills": (label, inputs["url"], inputs["as_at"])}}


# ── Ministries ──────────────────────────────────────────────────────────────

def _money(row: dict) -> dict:
    return {"given_kes": row["given"], "spent_kes": row["spent"], "spent_pct": pct(row["spent"], row["given"])}


def _part(report: dict, row: dict) -> dict:
    pages = row["pages"]
    return {
        "name": row["label"], **_money(row), "offices": row.get("offices") or ([row["part_of"]] if row.get("part_of") else []),
        "one_line_of_the_office": row.get("line"), "worked_out": row.get("worked_out"),
        "pages": pages, "source": source(report, pages[0]),
    }


def _promise(report: dict, row: dict) -> dict:
    part_year = report["part"] is not None
    return {
        "name": row["label"], "printed_name": row["indicator"], "unit": row["unit"],
        "promised": row["promised"], "delivered": row["delivered"], "delivered_printed": row["delivered_printed"],
        "delivered_absent_reason": row["delivered_absent_reason"],
        "delivered_pct": pct(row["delivered"], row["promised"]),
        # A count of children, or how far a project has got, does not build up
        # month by month, so a quarter of the promise means nothing for it.
        "builds_up_over_the_year": not row["at_one_moment"],
        "show_quarter_line": part_year and not row["at_one_moment"],
        "source": source(report, row["page"]),
    }


def _stages(report: dict) -> dict:
    """The budget as approved, and as changed since. Empty, with the reason, when nobody could confirm it."""
    stages = report["budget_stages"]
    if stages is None:
        return {"stages": [], "change_kes": None, "counts_old_loans_repaid": True, "rounded_by_the_report": True,
                "quotes": [], "source": None, "absent_reason": report["budget_stages_absent_reason"]}
    first, last = stages["stages"][0], stages["stages"][-1]
    return {
        "stages": [{"stage": s["stage"], "name": s["label"], "amount_kes": s["amount"]} for s in stages["stages"]],
        "change_kes": last["amount"] - first["amount"],
        "counts_old_loans_repaid": True, "rounded_by_the_report": True,
        "quotes": stages["quotes"], "source": source(report, stages["page"]),
    }


def _office(report: dict, office: dict) -> dict:
    found = {"name": office["name"], **_money(office), "note": office.get("note"),
             "source": source(report, office["page"], office["table"])}
    if office.get("note_page"):  # the owner's note, which may rest on another page than the figure
        found["note_source"] = source(report, office["note_page"])
    return found


def national(year: str, part: Optional[str] = None) -> dict:
    """What ministries were given and spent, by group and by office."""
    report = find("national", year, part)
    bills = report["unpaid_bills"]
    groups = []
    for sector in report["sectors"]:
        groups.append({
            "id": sector["id"], "name": sector["name"], **_money(sector),
            "building": _money(sector["development"]), "salaries_and_running_costs": _money(sector["recurrent"]),
            "parts": [_part(report, p) for p in sector["parts"]],
            "offices": [_office(report, o) for o in sector["offices"]],
            "offices_minus_group": {"given_kes": sector["offices_differ_by"]["given"],
                                    "spent_kes": sector["offices_differ_by"]["spent"]},
            "promises": [_promise(report, p) for p in sector["promises"]],
            "promises_absent_reason": None if sector["promises"] else
            "The report has these tables. We have not loaded them for this year.",
            "source": source(report, sector["page"]),
        })
    return {
        "period": period(report),
        "ministries": {**_money(report["total"]), "source": source(report, report["total"]["page"])},
        "groups": groups,
        "budget_stages": _stages(report),
        "unpaid_bills": {
            "total_kes": bills["total"], "ministries_kes": bills["ministries"],
            "state_companies_kes": bills["state_companies"], "year_before_kes": bills["year_before"],
            "as_of": bills["as_of"], "absent_reason": None,
            "source": source(report, bills["page"], as_of=bills["as_of"]),
        } if bills else {
            "total_kes": None, "ministries_kes": None, "state_companies_kes": None, "year_before_kes": None,
            "as_of": None, "absent_reason": report.get("unpaid_bills_absent_reason")
            or "The report has this table. We have not loaded it for this year.",
            "source": None,
        },
    }


# ── What there is ───────────────────────────────────────────────────────────

def periods() -> dict:
    """The years and parts of years each list can show, newest full year first."""

    def listed(level: str) -> List[dict]:
        return [{**period(report), "published_on": report["published"], "title": report["title"], "url": report["url"]}
                for report in _offered(level)]

    full_years = {r["year"] for r in reports("national") if r["part"] is None}
    earlier = [
        (report, before) for report in reports("national")
        if (before := (report["budget_stages"] or {}).get("year_before")) and before["year"] not in full_years
    ]
    return {
        "counties": listed("county"), "national": listed("national"),
        "default_county_year": newest_full_year("county")["year"].replace("/", "-"),
        "earlier_national_totals": [{
            "year": before["year"].replace("/", "-"), "amount_kes": before["amount"], "stage": None,
            "stage_absent_reason": f"The {report['year']} report gives one total for the year before and no stage.",
            "source": source(report, report["budget_stages"]["page"]),
        } for report, before in earlier],
    }


def report_urls() -> set:
    """Every Controller of Budget report whose figures this file serves."""
    return {report["url"] for level in LEVELS for report in reports(level)}


def latest_publication(level: Optional[str] = None) -> Optional[Dict[str, str]]:
    """The newest report read, by the publisher's own posting date."""
    found = [r for one in LEVELS if level in (None, one) for r in reports(one) if r["published"]]
    return max(found, key=lambda r: r["published"], default=None)
