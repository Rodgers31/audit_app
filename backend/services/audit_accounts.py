"""The auditor's verdicts, and which account each finding belongs to.

Read from ``data/reference/audit_accounts/``, which
``scripts/build_audit_accounts.py`` makes from the reports themselves. The
files are small and never change while the server runs, so each is read once.
"""

from __future__ import annotations

import json
from bisect import bisect_right
from functools import lru_cache
from pathlib import Path
from typing import Dict, List, Optional

FOLDER = Path(__file__).resolve().parents[1] / "data" / "reference" / "audit_accounts"

#: What a page says for each verdict.
LABELS = {
    "clean": "Clean",
    "parts": "Problems in parts",
    "wrong": "Accounts are wrong",
    "unjudged": "Could not be judged",
}

#: The auditor's own word, for the fields that carried it before.
OPINION_WORDS = {
    "clean": "Unqualified",
    "parts": "Qualified",
    "wrong": "Adverse",
    "unjudged": "Disclaimer",
}


def _read(name: str) -> dict:
    return json.loads((FOLDER / name).read_text(encoding="utf-8"))


def county_key(value: object) -> str:
    """``"Murang'a County"``, ``"muranga-county"`` and ``"Muranga"`` are one."""
    words = str(value or "").lower().replace("’", "").replace("'", "")
    words = words.replace("/", " ").replace("-", " ").split()
    while words and words[-1] in ("county", "city"):
        words.pop()
    return "-".join(words)


@lru_cache(maxsize=1)
def county_years() -> List[dict]:
    """Every year held, newest first."""
    return _read("county-executives.json")["years"]


@lru_cache(maxsize=1)
def county_bases() -> Dict[str, str]:
    return _read("county-executives.json")["bases"]


def county_verdicts(county: object) -> List[dict]:
    """One county executive's verdicts, newest first."""
    key = county_key(county)
    newest = county_years()[0]["year"]
    out = []
    for year in county_years():
        row = year["counties"].get(key)
        if row:
            out.append({
                "year": year["year"], "verdict": row["verdict"], "page": row["page"],
                "basis": year["basis"], "report": year["report"],
                "newest": year["year"] == newest,
            })
    return out


def newest_county_verdict(county: object) -> Optional[dict]:
    """The verdict for the newest audited year, or None for an unknown county.

    Never an older one: a county missing from the newest list has no newest
    verdict, and last year's must not stand in for it.
    """
    return next((row for row in county_verdicts(county) if row["newest"]), None)


@lru_cache(maxsize=1)
def national_years() -> List[str]:
    names = sorted((p.stem for p in FOLDER.glob("national-*.json")), reverse=True)
    return [name.removeprefix("national-").replace("-", "/") for name in names]


@lru_cache(maxsize=8)
def national_report(year: str) -> Optional[dict]:
    if year not in national_years():
        return None
    return _read(f"national-{year.replace('/', '-')}.json")


@lru_cache(maxsize=1)
def groups() -> List[dict]:
    return _read("ministry_groups.json")["groups"]


@lru_cache(maxsize=1)
def group_source() -> dict:
    return _read("ministry_groups.json")["source"]


def group_of_vote(vote: object) -> Optional[str]:
    return next((g["slug"] for g in groups() if str(vote) in g["votes"]), None)


@lru_cache(maxsize=8)
def _by_paragraph(year: str) -> tuple:
    report = national_report(year) or {"accounts": []}
    accounts = sorted(
        (a for a in report["accounts"] if a.get("first_paragraph")),
        key=lambda a: a["first_paragraph"],
    )
    return [a["first_paragraph"] for a in accounts], accounts


def account_of_paragraph(year: str, paragraph: Optional[int]) -> Optional[dict]:
    """The national account a paragraph sits in. Numbers run through the book."""
    if paragraph is None:
        return None
    firsts, accounts = _by_paragraph(year)
    at = bisect_right(firsts, paragraph) - 1
    if at < 0 or paragraph > accounts[at]["last_paragraph"]:
        return None
    return accounts[at]


# --- the reports ----------------------------------------------------------


@lru_cache(maxsize=1)
def reports() -> List[dict]:
    """The eleven volumes, newest first. ``key`` starts every finding's key."""
    return [
        {**report, "key": report["sha256"][:12]}
        for report in _read("reports.json")["reports"]
    ]


@lru_cache(maxsize=256)
def report_for_url(url: Optional[str]) -> Optional[dict]:
    """The volume a stored address points to, matched by its file name."""
    name = str(url or "").split("#", 1)[0].split("?", 1)[0].rsplit("/", 1)[-1]
    return next((report for report in reports() if report["file"] == name), None)


def read_to_the_end(stats: Optional[dict], year: str) -> bool:
    """Was every numbered paragraph of this national report read?

    ``stats`` is what the reader stored with the document. The last paragraph
    printed comes from the reference file, so a reader that stops early can't
    agree with itself.
    """
    report = national_report(year) or {}
    last = report.get("last_paragraph")
    return bool(
        last
        and isinstance(stats, dict)
        and stats.get("last_paragraph") == last
        and stats.get("missing_paragraphs") == 0
    )
