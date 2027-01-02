"""Has any source gone a week without being read?

A night when only outside sites failed ends as "done, with gaps". That is right
for a few nights and wrong for a month: the figures get old and somebody has to
write to the publisher or find where the page went. So the run turns red once a
source has not been read for seven days, whatever the reason.

A source is read when its nightly part finished and every publisher behind it
served us. The three required ones say so themselves, in ``refresh_completion``.
One read only on Sundays must miss twice: a single missed Sunday is a gap.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from seeding.freshness import is_curated_reference
from seeding.night_switches import switched_off
from seeding.publisher_outage import KEY
from seeding.refresh_completion import REQUIRED_DOMAINS
from seeding.source_plan import LEGACY_DOMAINS
from seeding.staleness import NON_PUBLISHER_DOMAINS

NAME = "Every source was read in the last seven days."

DAYS = 7
#: How far back to look for the last good read, for the date in the message.
_LOOK_BACK = 45


def was_read(meta: dict, status: str, domain: str) -> bool:
    if not status.startswith("completed"):
        return False
    if domain in REQUIRED_DOMAINS:
        completion = meta.get("refresh_completion")
        return isinstance(completion, dict) and completion.get("complete") is True
    return KEY not in meta and meta.get("source_mode") in ("live", "partial")


def unread_sources(jobs, today, off=()) -> list[str]:
    """``jobs``: (domain, started_at, status, metadata), in any order. ``off``: the ones the owner switched off."""
    runs: dict[str, list] = {domain: [] for domain in LEGACY_DOMAINS}
    for domain, started, status, meta in sorted(jobs, key=lambda job: job[1]):
        meta = meta if isinstance(meta, dict) else {}
        # Every start of the API records a load of its own files. Nobody was asked for anything.
        if domain not in NON_PUBLISHER_DOMAINS and not meta.get("bootstrap"):
            runs.setdefault(domain, []).append((started, getattr(status, "value", status), meta))
    problems = []
    for domain, history in sorted(runs.items()):
        if domain in off:
            continue
        if history and is_curated_reference(domain, history[-1][2].get("source_mode"),
                                            history[-1][2].get("source_fallback_reason")):
            continue
        read = [started for started, status, meta in history if was_read(meta, status, domain)]
        missed = sum(1 for started, _, _ in history if not read or started > read[-1])
        if not read:
            problems.append(f"{domain} has not been read in the last {_LOOK_BACK} days.")
        elif missed > 1 and (days := (today - read[-1].date()).days) >= DAYS:
            problems.append(f"{domain} was last read in full on {read[-1]:%d %B %Y}, {days} days ago. "
                            "The site still shows what it held then.")
    return problems


def run(session) -> list[str]:
    from models import IngestionJob

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    jobs = session.query(IngestionJob.domain, IngestionJob.started_at, IngestionJob.status, IngestionJob.meta).filter(
        IngestionJob.dry_run.is_(False), IngestionJob.started_at >= now - timedelta(days=_LOOK_BACK)).all()
    return unread_sources([tuple(job) for job in jobs], now.date(), switched_off(session))
