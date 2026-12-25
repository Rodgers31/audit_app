"""Tell a publisher that did not answer from a source we could not read.

On 25 December 2026 the Controller of Budget's site timed out. One part of the
nightly out of fifteen wrote nothing and kept its earlier rows, and because of
it no page was refreshed with what the other fourteen had read.

A publisher being down says nothing about the rows we hold, so it must not hold
back the rest. A report we could not parse, a write the database refused or a
page that had changed shape may mean our own reading is wrong, and those still
stop the refresh. The two are told apart by the exception, never by its text.

A fetcher names each silent publisher with :func:`note`. Whoever records the
error it led to names that error too, there or with
``freshness.explain_no_answer``. ``cli.py`` puts the notes on the job row under
:data:`KEY`, and the gates ask :func:`kept_through_outage`. A note nobody tied
to an error, or an error nobody tied to a note, answers False.
"""
from __future__ import annotations

import re
from typing import Any, Optional

KEY = "publisher_no_answer"
_KIND = re.compile(r"HTTP 5[0-9]{2}|[A-Z][A-Za-z]{2,39}")
_SILENT_MODES = ("refused", "fixture")


def no_answer(exc: Optional[BaseException]) -> Optional[str]:
    """What kind of silence ``exc`` was, or None when the publisher answered.

    An unfinished download counts: it is raised only when the transfer dropped
    or ran out of time. A 4xx does not. The publisher answered, and said no.
    """
    import httpx

    from .http_client import PdfDownloadIncomplete

    seen: set[int] = set()
    while exc is not None and id(exc) not in seen:
        seen.add(id(exc))
        if isinstance(exc, httpx.HTTPStatusError):
            code = exc.response.status_code
            return f"HTTP {code}" if 500 <= code <= 599 else None
        if isinstance(exc, (PdfDownloadIncomplete, httpx.TimeoutException, httpx.NetworkError,
                            httpx.RemoteProtocolError)):
            return type(exc).__name__
        exc = exc.__cause__
    return None


def note(domain: str, *failures: BaseException, error: Optional[str] = None) -> bool:
    """Record that ``error`` is only ``domain``'s publisher not answering.

    Give every failure behind the one error: a single answer among them, even a
    refusal, and nothing is recorded. Leave ``error`` out where the words are
    somebody else's, and they must then call ``freshness.explain_no_answer``.
    """
    from . import freshness

    kinds = [no_answer(exc) for exc in failures]
    if not kinds or None in kinds:
        return False
    freshness.record_no_answer(domain, kind=kinds[-1], error=error)
    return True


def _count(value: Any) -> bool:
    return type(value) is int and value >= 0


def only_no_answer(job: Any) -> bool:
    """Is every error on this job a publisher that did not answer?"""
    meta = getattr(job, "meta", None)
    notes = meta.get(KEY) if type(meta) is dict else None
    if type(notes) is not list or not 1 <= len(notes) <= 20:
        return False
    for row in notes:
        if (type(row) is not dict or set(row) != {"kind", "error"} or type(row["error"]) is not str
                or type(row["kind"]) is not str or _KIND.fullmatch(row["kind"]) is None):
            return False
    return [row["error"] for row in notes] == getattr(job, "errors", None)


def _pending_bills_kept(meta: dict, mode: Any, counts: tuple) -> bool:
    """Each half was read in full, or its publisher was silent and it wrote nothing."""
    parts = meta.get("refresh_components")
    if type(parts) is not dict:
        return False
    read = total = 0
    for key in ("national", "counties"):
        part = parts.get(key)
        if type(part) is not dict or not _count(part.get("records")) or part.get("accepted_records") != part["records"]:
            return False
        if part.get("complete") is not (part["records"] > 0):
            return False
        read += part["records"] > 0
        total += part["records"]
    processed, created, updated = counts
    return (processed == total == created + updated
            and mode == ("partial" if read else "refused")
            and len(meta[KEY]) == 2 - read)


def kept_through_outage(job: Any) -> bool:
    """Did this domain only lose a publisher, and leave its earlier rows alone?

    Fails closed. The audits and the fiscal summary answer False: they record
    their own gaps in more detail, and ``current_run`` reads those.
    """
    if not only_no_answer(job) or job.domain in ("audits", "fiscal_summary"):
        return False
    counts = (job.items_processed, job.items_created, job.items_updated)
    if getattr(job.status, "value", job.status) != "completed_with_errors" or not all(map(_count, counts)):
        return False
    mode = job.meta.get("source_mode")
    if job.domain == "pending_bills":
        return _pending_bills_kept(job.meta, mode, counts)
    if mode == "partial":
        # One source answered and its rows were accepted. The silent one kept its own.
        return counts[0] > 0
    return mode in _SILENT_MODES and counts[1] == counts[2] == 0


__all__ = ["KEY", "kept_through_outage", "no_answer", "note", "only_no_answer"]
