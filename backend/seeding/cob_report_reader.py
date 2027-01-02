"""Read a Controller of Budget report whole: a PDF in, the record the site uses out, and what we checked.

Each table is found by its title, so nobody has to type a page number. What the
report leaves out stays empty, with the reason. Nothing is guessed: a report
with a table we can't find, a county or a total that isn't there, or a gap that
is too big comes back as unreadable, with the place to look.
"""
from __future__ import annotations

from typing import Dict, List, Optional

#: The biggest gaps between a table's rows and its own printed total in the six reports we held on 2 January 2027.
#: Money: Table 2.10 of the counties' report for 2024/25, bills two to three years old. Projects: Table 2.6 of 2025/26.
BIGGEST_GAP, BIGGEST_GAP_IN_PROJECTS = 3_277_460, 1
#: And between a ministry group and the offices under it: public administration, spent, in 2024/25.
BIGGEST_OFFICE_GAP = 2_785_706_740


# ── What we checked, as the owner reads it ───────────────────────────────────

def passed(code: str, **detail) -> dict:
    return {"code": code, "ok": True, "detail": detail, "page": None}


def failed(code: str, problem: str, *, page: Optional[int] = None, **detail) -> dict:
    return {"code": code, "ok": False, "detail": {"problem": problem, **detail}, "page": page}


def misses(tables: Dict[str, dict]) -> List[dict]:
    """Where a table's rows don't make the total printed under them."""
    return [{"table": table["table"], "figure": column, "by": gap, "unit": "projects" if column == "projects" else "KES",
             "page": table["pages"][-1]}
            for table in tables.values() for column, gap in table["rows_differ_from_printed_total"].items()]


def left_out(tables: Dict[str, dict]) -> List[dict]:
    """Each county and the tables it is missing from."""
    return [{"county": county, "what": name, "table": table["table"], "page": row["page"]}
            for name, table in tables.items() for county, row in table["rows"].items() if row.get("absent")]
