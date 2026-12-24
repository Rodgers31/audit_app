"""No published finding is only a heading, a clean statement or last year's list."""
from __future__ import annotations

from types import SimpleNamespace

from seeding.extractors.oag_blue_book import is_prior_year_note, is_reporting_statement
from services import audit_records

NAME = "Every published audit finding says what went wrong."

CLEAN = ("there were no material issues", "there were not material issues", "there were no issues noted")

#: Published before this check. It goes when the 2020/21 volume is next read.
KNOWN = {"oag:34b11075b485:p11:10"}


def why_not(row, *, national: bool) -> str | None:
    text = audit_records._flat(row.text)
    if not text or text == audit_records._flat(row.title):
        return "only a heading"
    if any(words in text[:200] for words in CLEAN):
        return "says there was no problem"
    if national:
        finding = SimpleNamespace(title=row.title or "", finding_text=row.text)
        if is_prior_year_note(finding):
            return "a list of last year's issues"
        if is_reporting_statement(finding):
            return "a standard sentence about the audit"
    return None


def run(session) -> list[str]:
    places = audit_records._places(audit_records._county_names(session))
    problems = []
    for scope in ("national", "county"):
        rows = audit_records._rows(session, scope=scope, entity_ids=list(places))
        audit_records._load_words(session, rows, county=scope == "county")
        kinds: dict[str, list[str]] = {}
        for row in rows:
            why = why_not(row, national=scope == "national")
            if why and row.key not in KNOWN:
                kinds.setdefault(why, []).append(row.key)
        problems += [
            f"{len(keys)} {scope} findings are not findings ({why}), starting with {keys[0]}."
            for why, keys in sorted(kinds.items())
        ]
    return problems
