"""What a new report would change for readers: the totals, every county, and what to look at first.

Everything here is worked out from two records, the new one and the one readers
see now, so the admin never shows a figure that a page wouldn't.
"""
from __future__ import annotations

import re
from typing import Any, Callable, Dict, List, Optional

from services.budget_records import MONTHS, covers, pct

#: Each figure of a county: the table and the column it stands in.
COUNTY_FIGURES = {
    "given": ("budget", "budget"), "spent": ("budget", "spent"), "own_income": ("own_income", "raised"),
    "unpaid_bills": ("unpaid_bills", "total"), "stopped_projects": ("stalled", "projects"),
}
#: These add up from 1 July, so a later part of the same year can't hold less.
ADDS_UP = ("spent", "own_income")
#: A change this big is worth a look: at least double, or at most half.
TIMES = 2


def jumped(old: Optional[int], new: Optional[int]) -> Optional[str]:
    """``None`` on either side is not a change: a figure left out is told elsewhere."""
    if old is None or new is None or old == new or old < 0 or new < 0:
        return None
    if new >= TIMES * old:
        return "doubled"
    return "halved" if new * TIMES <= old else None


def compared_with(new: dict, seen_by_readers: List[dict]) -> Optional[dict]:
    """What the new report is held against: the same months, or else what it would stand in front of.

    A full year is held against the last full year. A part of a year is held
    against the part of the same year it takes the place of, and a first part
    against nothing, because three months and a year can't be compared.
    """
    same = [r for r in seen_by_readers if covers(r) == covers(new)]
    if same:
        return same[0]
    if new["part"] is None:
        return max((r for r in seen_by_readers if r["part"] is None and covers(r) < covers(new)), key=covers, default=None)
    return max((r for r in seen_by_readers if r["year"] == new["year"] and covers(r) < covers(new)), key=covers, default=None)


def _how(new: dict, old: dict) -> str:
    """How the two stand to each other, which decides what is odd between them."""
    if covers(new) == covers(old):
        return "same_months"
    return "same_year" if new["year"] == old["year"] else "years_apart"


def _why(what: str, old: Optional[int], new: Optional[int], how: str) -> Optional[str]:
    if how == "same_year" and what in ADDS_UP:
        return "went_down" if old is not None and new is not None and new < old else None
    found = jumped(old, new)
    # Two files for the same months should say the same, so every figure that doesn't is worth a look.
    return "differs" if found is None and how == "same_months" and None not in (old, new) and old != new else found


def _size(change: dict) -> float:
    """How many times more or less, for putting the biggest first."""
    low, high = sorted((change["old"], change["new"]))
    return high / low if low else float("inf")


# ── Counties ────────────────────────────────────────────────────────────────

def county_cell(report: dict, slug: str, what: str) -> dict:
    """One figure of one county, with its page, or why there is none."""
    table, column = COUNTY_FIGURES[what]
    found = report["tables"].get(table)
    if found is None:
        return {"value": None, "page": None, "absent": "not_in_report"}
    row = found["rows"][slug]
    return {"value": row.get(column), "page": row["page"], "absent": None if row.get(column) is not None else "left_out"}


def _total(report: Optional[dict], what: str) -> dict:
    if report is None:
        return {"value": None, "absent": "not_on_site"}
    table, column = COUNTY_FIGURES[what]
    found = report["tables"].get(table)
    if found is None:
        return {"value": None, "absent": "not_in_report"}
    value = found["printed_total"].get(column)
    return {"value": value, "absent": None if value is not None else "left_out"}


def _line(what: str, unit: str, old: dict, new: dict) -> dict:
    return {"what": what, "unit": unit, "old": old["value"], "new": new["value"],
            "old_absent": old["absent"], "new_absent": new["absent"]}


def _rate(given: dict, spent: dict) -> dict:
    return {"value": pct(spent["value"], given["value"]), "absent": given["absent"] or spent["absent"]}


def county_totals(new: dict, old: Optional[dict]) -> List[dict]:
    then, now = ({what: _total(report, what) for what in COUNTY_FIGURES} for report in (old, new))
    lines = [_line(what, "projects" if what == "stopped_projects" else "KES", then[what], now[what]) for what in COUNTY_FIGURES]
    lines.insert(2, _line("spent_of_100", "of_100", _rate(then["given"], then["spent"]), _rate(now["given"], now["spent"])))
    return lines


def county_look_first(new: dict, old: Optional[dict]) -> List[dict]:
    if old is None:
        return []
    found = []
    for slug in sorted(new["tables"]["budget"]["rows"]):
        for what in ("given", "spent", "own_income", "unpaid_bills"):
            was, now = county_cell(old, slug, what), county_cell(new, slug, what)
            if (why := _why(what, was["value"], now["value"], _how(new, old))) is not None:
                found.append({"county": slug, "office": None, "what": what, "why": why, "old": was["value"], "new": now["value"],
                              "page": now["page"]})
    return sorted(found, key=lambda change: (-_size(change), change["county"]))


# ── Ministries ──────────────────────────────────────────────────────────────

def office_key(name: str) -> str:
    """One office's name however it is printed: "Technology & Digital Economy" and "Technology and Digital Economy"."""
    return " ".join(re.sub(r"[^a-z]+", " ", name.lower().replace("&", " and ")).split())


def offices_of(report: dict) -> Dict[str, dict]:
    """Each office by its name. A name printed twice can't be told apart, so it is nobody's."""
    found: Dict[str, Any] = {}
    for sector in report["sectors"]:
        for office in sector["offices"]:
            key = office_key(office["name"])
            found[key] = None if key in found else {**office, "group": sector["id"]}
    return {key: office for key, office in found.items() if office}


def national_totals(new: dict, old: Optional[dict]) -> List[dict]:
    def of(report: Optional[dict], side: str) -> dict:
        return {"value": None, "absent": "not_on_site"} if report is None else {"value": report["total"][side], "absent": None}

    def bills(report: Optional[dict], absent: str) -> dict:
        found = (report or {}).get("unpaid_bills")
        return {"value": found["total"], "absent": None} if found else {"value": None, "absent": absent}

    was, now = ({side: of(report, side) for side in ("given", "spent")} for report in (old, new))
    return [_line("given", "KES", was["given"], now["given"]), _line("spent", "KES", was["spent"], now["spent"]),
            _line("spent_of_100", "of_100", _rate(was["given"], was["spent"]), _rate(now["given"], now["spent"])),
            _line("unpaid_bills", "KES", bills(old, "not_on_site"), bills(new, "not_found"))]


def national_look_first(new: dict, old: Optional[dict]) -> List[dict]:
    """One line for each office: the money it was given, or else the money it spent."""
    if old is None:
        return []
    then, found = offices_of(old), []
    for key, office in offices_of(new).items():
        if (was := then.get(key)) is None:
            continue
        for what in ("given", "spent"):
            if (why := _why(what, was[what], office[what], _how(new, old))) is not None:
                found.append({"county": None, "office": office["name"], "what": what, "why": why, "old": was[what],
                              "new": office[what], "page": office["page"]})
                break
    return sorted(found, key=lambda change: (-_size(change), change["office"]))


def offices_new_or_gone(new: dict, old: Optional[dict]) -> dict:
    """Offices we can't be sure are the same as one in the other report."""
    if old is None:
        return {"new": [], "gone": []}
    now, then = offices_of(new), offices_of(old)
    return {"new": sorted(now[key]["name"] for key in now.keys() - then.keys()),
            "gone": sorted(then[key]["name"] for key in then.keys() - now.keys())}


def promises(new: dict) -> Optional[dict]:
    """Which of the promises readers saw last time were found again, word for word. The reader carries them over."""
    kept = new.get("promises_kept")
    if kept is None:
        return None
    which = [{"group": one["group"], "name": one["label"], "stays": one["stays"]} for one in kept]
    return {"stay": sum(one["stays"] for one in which), "of": len(which), "which": which}


# ── Either kind ─────────────────────────────────────────────────────────────

def totals(new: dict, old: Optional[dict]) -> List[dict]:
    return (county_totals if new["level"] == "county" else national_totals)(new, old)


def look_first(new: dict, old: Optional[dict]) -> List[dict]:
    return (county_look_first if new["level"] == "county" else national_look_first)(new, old)


def _figures(report: dict) -> Dict[str, Any]:
    """Every figure of a record by where it stands, without pages and words."""
    found: Dict[str, Any] = {}

    def walk(value: Any, path: str) -> None:
        if isinstance(value, dict):
            for key, inner in value.items():
                if key not in ("page", "pages", "absent", "absent_reason", "rows_differ_from_printed_total"):
                    walk(inner, f"{path}/{key}")
        elif isinstance(value, (int, float)) and not isinstance(value, bool) or value is None:
            found[path] = value

    if report["level"] == "county":
        walk({name: {"rows": table["rows"], "total": table["printed_total"]} for name, table in report["tables"].items()}, "")
    else:
        walk(report["total"], "total")
        for sector in report["sectors"]:
            walk({side: sector[side] for side in ("given", "spent", "development", "recurrent")}, sector["id"])
            walk({office_key(o["name"]): {"given": o["given"], "spent": o["spent"]} for o in sector["offices"]}, sector["id"])
    return found


def how_many_differ(one: dict, other: dict) -> int:
    """Two readings of a report for the same months: how many figures aren't the same."""
    first, second = _figures(one), _figures(other)
    return sum(first.get(key) != second.get(key) for key in first.keys() | second.keys())


def every_county(new: dict, old: Optional[dict], score: Callable[[Optional[dict], str], dict]) -> List[dict]:
    """Each county, each figure old beside new. ``score`` works out a county's money score from a record."""
    lines = []
    for slug in sorted(new["tables"]["budget"]["rows"]):
        line: Dict[str, Any] = {}
        for what in COUNTY_FIGURES:
            was = county_cell(old, slug, what) if old else {"value": None, "absent": "not_on_site"}
            now = county_cell(new, slug, what)
            line[what] = {"old": was["value"], "new": now["value"], "old_absent": was["absent"], "new_absent": now["absent"],
                          "page": now["page"]}
        was, now = score(old, slug), score(new, slug)
        line["money_score"] = {"old": was["value"], "new": now["value"], "old_absent": was["absent"],
                               "new_absent": now["absent"], "page": None}
        lines.append({"county": slug, "figures": line})
    return lines


__all__ = ["COUNTY_FIGURES", "MONTHS", "compared_with", "county_cell", "every_county", "how_many_differ", "jumped",
           "look_first", "office_key", "offices_new_or_gone", "offices_of", "promises", "totals"]
