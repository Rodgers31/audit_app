"""The Controller of Budget's figures, as the reports print them.

Every figure here comes from ``data/reference/controller_of_budget/*.json``,
which ``scripts/build_cob_reference.py`` reads out of the published PDFs and
checks against each report's own total rows. No database is involved, so a
figure cannot be older or newer than the report it names.

Rules the routes keep:

* money is whole Kenya shillings in ``*_kes`` fields; shares are per cent in
  ``*_pct`` fields;
* a missing figure is ``None`` and its reason is in ``absent`` beside it;
* three months are never offered as a year: a part-year record is returned only
  when the caller names the part, and carries no pass or fail.
"""

from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Dict, List, Optional

FOLDER = Path(__file__).resolve().parents[1] / "data" / "reference" / "controller_of_budget"

COUNTY_REPORTS = ("county_2025_26", "county_2024_25", "county_2026_27_first_3_months")
NATIONAL_REPORTS = ("national_2025_26", "national_2024_25", "national_2026_27_first_3_months")
FIRST_THREE_MONTHS = "first-3-months"
PART_LABELS = {None: None, FIRST_THREE_MONTHS: "first 3 months"}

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
    return json.loads((FOLDER / f"{key}.json").read_text(encoding="utf-8"))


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


def find(keys, year: str, part: Optional[str]) -> dict:
    wanted = year_key(year)
    for key in keys:
        report = load(key)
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


def spending_mark(report: dict) -> dict:
    full = report["part"] is None
    return {
        "value": SPENDING_MARK, "set_by": "AuditGava", "is_legal_target": False, "applies": full,
        "why_not": None if full else "Three months are not a year, so no county passes or fails here.",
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
    report = find(COUNTY_REPORTS, year, part)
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
    report = find(COUNTY_REPORTS, year, part)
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


def national(year: str, part: Optional[str] = None) -> dict:
    """What ministries were given and spent, by group and by office."""
    report = find(NATIONAL_REPORTS, year, part)
    stages = report["budget_stages"]
    first, last = stages["stages"][0], stages["stages"][-1]
    bills = report["unpaid_bills"]
    groups = []
    for sector in report["sectors"]:
        groups.append({
            "id": sector["id"], "name": sector["name"], **_money(sector),
            "building": _money(sector["development"]), "salaries_and_running_costs": _money(sector["recurrent"]),
            "parts": [_part(report, p) for p in sector["parts"]],
            "offices": [
                {"name": o["name"], **_money(o), "note": o.get("note"), "source": source(report, o["page"], o["table"])}
                for o in sector["offices"]
            ],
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
        "budget_stages": {
            "stages": [{"stage": s["stage"], "name": s["label"], "amount_kes": s["amount"]} for s in stages["stages"]],
            "change_kes": last["amount"] - first["amount"],
            "counts_old_loans_repaid": True, "rounded_by_the_report": True,
            "quotes": stages["quotes"], "source": source(report, stages["page"]),
        },
        "unpaid_bills": {
            "total_kes": bills["total"], "ministries_kes": bills["ministries"],
            "state_companies_kes": bills["state_companies"], "year_before_kes": bills["year_before"],
            "as_of": bills["as_of"], "absent_reason": None,
            "source": source(report, bills["page"], as_of=bills["as_of"]),
        } if bills else {
            "total_kes": None, "ministries_kes": None, "state_companies_kes": None, "year_before_kes": None,
            "as_of": None, "absent_reason": "The report has this table. We have not loaded it for this year.",
            "source": None,
        },
    }


# ── What there is ───────────────────────────────────────────────────────────

def periods() -> dict:
    """The years and parts of years each list can show, newest full year first."""

    def listed(keys) -> List[dict]:
        entries = []
        for key in keys:
            report = load(key)
            entries.append({**period(report), "published_on": report["published"], "title": report["title"],
                            "url": report["url"]})
        return entries

    earlier = load("national_2024_25")
    before = earlier["budget_stages"]["year_before"]
    return {
        "counties": listed(COUNTY_REPORTS), "national": listed(NATIONAL_REPORTS),
        "default_county_year": load(COUNTY_REPORTS[0])["year"].replace("/", "-"),
        "earlier_national_totals": [{
            "year": before["year"].replace("/", "-"), "amount_kes": before["amount"], "stage": None,
            "stage_absent_reason": "The 2024/25 report gives one total for the year before and no stage.",
            "source": source(earlier, earlier["budget_stages"]["page"]),
        }],
    }


def report_urls() -> set:
    """Every Controller of Budget report whose figures this file serves."""
    return {load(k)["url"] for k in COUNTY_REPORTS + NATIONAL_REPORTS}


def latest_publication(level: Optional[str] = None) -> Optional[Dict[str, str]]:
    """The newest report read, by the publisher's own posting date."""
    reports = [load(k) for k in COUNTY_REPORTS + NATIONAL_REPORTS]
    reports = [r for r in reports if level in (None, r["level"])]
    return max(reports, key=lambda r: r["published"], default=None)
