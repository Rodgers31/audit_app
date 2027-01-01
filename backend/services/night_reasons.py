"""Why a source, or a whole night, did not load, in one plain sentence.

The list is closed. A stored error can hold an address, a login or a stack
trace, so none of its words leave the server: it is matched against the shapes
the load writes (``seeding/cli.py``, ``publisher_outage.py``, the domain
writers), and anything else is "we don't know why".
"""
from __future__ import annotations

import re
from typing import Any, Iterable, Optional

from seeding.publisher_outage import KEY as NO_ANSWER_KEY, TOO_SLOW

REASONS = {
    "publisher_too_slow": "Their site was too slow.",
    "publisher_asked_human": "Their site asked us to prove we are human, so we left.",
    "publisher_turned_away": "Their site turned us away.",
    "publisher_down": "Their site was down.",
    "download_unfinished": "Their report didn’t finish downloading.",
    "no_report_listed": "We found no report on their page.",
    "figures_not_matched": "The new figures didn’t match a checked report, so we kept the old ones.",
    "time_used_up": "The earlier sources used up the time.",
    "took_too_long": "It took too long.",
    "github_billing_lock": "GitHub has locked the account over a billing problem.",
    "github_no_start": "GitHub didn’t start it.",
    "switched_off": "You switched it off.",
    "unknown": "It failed, and we don’t know why.",
}

#: These read the Controller of Budget's county report, so the sentence names it.
COUNTY_REPORT_SOURCES = frozenset(("counties_budget", "pending_bills", "stalled_projects"))

# Written by seeding/cli.py.
_OWN_LIMIT = re.compile(r"domain exceeded (\d+)s budget; aborted by the CLI")
_RUN_LIMIT = re.compile(r"stopped: global seed budget exhausted")
_NEVER_BEGAN = re.compile(r"not run: global seed budget of \d+s was exhausted after \d+s")
_WAITED = re.compile(r"stopped: \d+s of (\d+)s went on waiting for outside sites")

# The first match wins, so the surest shapes come first.
_TEXT_RULES = tuple((code, re.compile(pattern, re.I)) for code, pattern in (
    ("figures_not_matched",
     r"reconciliation review required|needs a verified publisher revision"
     r"|would change a source-backed document"),
    ("publisher_asked_human", r"another page came in place of the publisher's"),
    ("download_unfinished", r"refused \(download_incomplete\)|PdfDownloadIncomplete|pdf_download_incomplete"),
    ("publisher_down",
     r"\b(?:HTTP|Server error '?|Error)\s*5\d\d\b|\b5\d\d (?:Service Unavailable|Bad Gateway|Gateway Time-?out)"
     r"|ConnectError|ConnectTimeout|Connection refused|Name or service not known"),
    ("publisher_turned_away", r"\b(?:Client error '|HTTP )(?:401|403|429)\b"),
    ("publisher_too_slow", r"read operation timed out|ReadTimeout|body recovery deadline exhausted"),
    ("no_report_listed",
     r"no full-year county CBIRR link found|no county BIRR download link matched|listing_has_no_editions"
     r"|No county budgets were read \(parser_returned_nothing: no detail\)"
     r"|listing returned \d+ bytes but linked no|no_annual_report_listed"),
))


def reason(code: str, *, source: Optional[str] = None, stopped_after: Optional[float] = None,
           ending: str = "") -> dict:
    """One reason as the pages show it. ``stopped_after`` is in minutes."""
    text = REASONS[code]
    if code == "no_report_listed" and source in COUNTY_REPORT_SOURCES:
        text = "We found no county report on their page."
    if stopped_after is not None and round(stopped_after) >= 1:
        minutes = round(stopped_after)
        text += f" We stopped after {minutes} minute{'' if minutes == 1 else 's'}."
    return {"code": code, "text": text + ending}


def _errors(value: Any) -> list[str]:
    return [error for error in value if isinstance(error, str)] if isinstance(value, list) else []


def _kinds(meta: dict) -> list[str]:
    notes = meta.get(NO_ANSWER_KEY)
    if not isinstance(notes, list):
        return []
    return [note["kind"] for note in notes if isinstance(note, dict) and isinstance(note.get("kind"), str)]


def _from_kind(kind: str) -> str:
    if kind == TOO_SLOW or kind in {"ReadTimeout", "WriteTimeout", "PoolTimeout", "TimeoutException"}:
        return "publisher_too_slow"
    if kind == "TurnedAway":
        return "publisher_asked_human"
    if kind in {"HTTP 401", "HTTP 403", "HTTP 429"}:
        return "publisher_turned_away"
    if kind == "PdfDownloadIncomplete":
        return "download_unfinished"
    if re.fullmatch(r"HTTP 5\d\d", kind) or kind in {"ConnectError", "ConnectTimeout", "NetworkError",
                                                     "ReadError", "RemoteProtocolError"}:
        return "publisher_down"
    return "unknown"


def _from_texts(texts: Iterable[str]) -> str:
    texts = list(texts)
    for code, pattern in _TEXT_RULES:
        if any(pattern.search(text) for text in texts):
            return code
    return "unknown"


def judge(source: str, *, status: str, errors: Any, meta: Any, minutes: Optional[float]) -> tuple[str, Optional[dict]]:
    """What came of one finished read: its state, and the reason when it did not load.

    "Completed" is not enough to say loaded: the yearly budget totals finished
    on 28 and 29 December with their publisher noted as silent.
    """
    meta = meta if isinstance(meta, dict) else {}
    errors = _errors(errors)
    kinds = _kinds(meta)
    first = errors[0] if errors else ""

    if meta.get("dropped_by_global_budget") is True or _NEVER_BEGAN.fullmatch(first):
        return "not_started", reason("time_used_up", ending=" This one never began.")
    if _RUN_LIMIT.fullmatch(first) or _ran_out_with_the_night(first, minutes):
        return "cut_off", reason("time_used_up", ending=" This one was cut off.")
    if kinds:
        stopped = minutes if kinds == [TOO_SLOW] and _WAITED.fullmatch(first) else None
        return "no_answer", reason(_from_kind(kinds[-1]), source=source, stopped_after=stopped)
    if NO_ANSWER_KEY in meta:  # a note we can't read still says the site did not answer
        return "no_answer", reason("unknown")
    if status == "completed":
        return "loaded", None
    if limit := _OWN_LIMIT.fullmatch(first):
        # Nothing here shows the site was slow: the load marks that as TooSlow.
        return "failed", reason("took_too_long", stopped_after=int(limit[1]) / 60)
    detail = meta.get("source_detail")
    return "failed", reason(_from_texts([*errors, *([detail] if isinstance(detail, str) else [])]), source=source)


def _ran_out_with_the_night(error: str, minutes: Optional[float]) -> bool:
    """Was it the whole night's clock that stopped this read, not its own?

    The load writes the same words for both, with the time on the clock that
    ran out. When that is far more than this read took, it was the night's.
    """
    waited = _WAITED.fullmatch(error)
    return bool(waited) and minutes is not None and int(waited[1]) > minutes * 60 * 1.2 + 30
