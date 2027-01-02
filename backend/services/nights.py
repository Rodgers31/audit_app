"""How each night's load went, from our own records and GitHub's public one.

``night`` is the UTC date the load was due. Our database says what came of each
source. GitHub says whether the run began, whether its checks passed and whether
it refreshed the pages. What neither can tell is ``None``, never a guess.
"""
from __future__ import annotations

import logging
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Iterable, Optional

from sqlalchemy.orm import Session

from models import IngestionJob
from seeding.run_records import off_at, read_switches, whole_loads
from seeding.source_plan import LEGACY_DOMAINS
from services.github_runs import GitHubRuns, Snapshot, github_runs
from services.night_reasons import judge, reason

logger = logging.getLogger(__name__)

#: Every source the night reads, from the code that plans the night.
NIGHT_SOURCES = tuple(LEGACY_DOMAINS)
#: When GitHub is asked to start the load, in UTC, by weekday (Monday is 0).
#: A test compares this with .github/workflows/ingestion-schedule.yml.
STARTS_AT = {**{day: time(2, 0) for day in range(6)}, 6: time(3, 0)}
#: Earlier records don't say which of them the night wrote, so those nights can't be told.
FIRST_NIGHT = date(2026, 11, 1)
#: GitHub is usually a few minutes late. After this, a silent night didn't start.
LATE_AFTER = timedelta(minutes=30)
#: A load on time has ended by then, and a source on its own never takes this long.
OVER_AFTER = timedelta(hours=3)
QUIET_AFTER = timedelta(minutes=20)


def due_at(night: date) -> datetime:
    return datetime.combine(night, STARTS_AT[night.weekday()], timezone.utc)


def last_due(now: datetime) -> date:
    night = now.astimezone(timezone.utc).date()
    return night if due_at(night) <= now else night - timedelta(days=1)


def _utc(value: Optional[datetime]) -> Optional[datetime]:
    """Job times are stored as UTC with no zone written."""
    if value is None:
        return None
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def _iso(value: Optional[datetime]) -> Optional[str]:
    return value.isoformat(timespec="seconds").replace("+00:00", "Z") if value else None


def _status(job: Any) -> str:
    return str(getattr(job.status, "value", job.status)).lower()


def switch_changes(db: Session) -> list[dict]:
    """Every time the owner switched a source's nightly reading off or on, oldest first. Empty if it can't be read.

    The night reads every source when it can't read this list either.
    """
    try:
        with db.begin_nested():
            return read_switches(db)
    except Exception as error:
        logger.warning("The night switches could not be read: %s", type(error).__name__)
        return []


def _is_night_record(job: Any, off: frozenset[str] = frozenset()) -> bool:
    """Did the nightly load write this?

    Every restart of the server also records a ``national_budget``, without a
    plan: one of those sits inside the night that never started. A source read
    by hand has a plan that names only itself. The night's plan names every
    source but the ones in ``off``, which the owner switched off.
    """
    meta = job.meta if isinstance(job.meta, dict) else {}
    if meta.get("manual_trigger"):
        return False
    plan = meta.get("execution_plan")
    if isinstance(plan, dict):
        planned = plan.get("planned_domains")
        return not isinstance(planned, list) or len(planned) > 1 and set(NIGHT_SOURCES) - off <= set(planned)
    return meta.get("dropped_by_global_budget") is True


def without_whole_loads(db: Session, jobs: list[Any], since: datetime, until: datetime) -> list[Any]:
    """Leave out what a load started by hand read. Its records look just like a night's."""
    try:
        with db.begin_nested():
            loads = whole_loads(db, since, until)
    except Exception as error:  # a database from before those loads
        logger.warning("The runs could not be read: %s", type(error).__name__)
        return jobs
    return [job for job in jobs if not any(start <= _utc(job.started_at) <= end for start, end in loads)]


def _jobs(db: Session, since: datetime, until: datetime) -> list[Any]:
    return without_whole_loads(db, all_jobs(db, since, until), since, until)


def all_jobs(db: Session, since: datetime, until: datetime) -> list[Any]:
    plain = lambda moment: moment.replace(tzinfo=None)  # noqa: E731 - as stored
    return (
        db.query(IngestionJob.id, IngestionJob.domain, IngestionJob.status, IngestionJob.started_at,
                 IngestionJob.finished_at, IngestionJob.errors, IngestionJob.meta)
        .filter(IngestionJob.domain.in_(NIGHT_SOURCES), IngestionJob.dry_run.is_(False),
                IngestionJob.started_at >= plain(since), IngestionJob.started_at < plain(until))
        .order_by(IngestionJob.started_at, IngestionJob.id)
        .all()
    )


def _switched_off(name: str) -> dict:
    return {**_source(name, None, over=False), "state": "switched_off", "reason": reason("switched_off")}


def _source(name: str, job: Any, *, over: bool) -> dict:
    answer = {"source": name, "state": None, "started_at": None, "finished_at": None,
              "minutes": None, "reason": None, "job_id": None}
    if job is None:
        # Nobody wrote why, so the night's own reason is all there is to say.
        return {**answer, "state": "not_started" if over else None}
    started, finished = _utc(job.started_at), _utc(job.finished_at)
    answer |= {"job_id": job.id, "started_at": _iso(started), "finished_at": _iso(finished)}
    if _status(job) in {"pending", "running"}:
        return {**answer, "state": "failed", "reason": reason("unknown")} if over else answer
    minutes = (finished - started).total_seconds() / 60 if started and finished else None
    state, why = judge(name, status=_status(job), errors=job.errors, meta=job.meta, minutes=minutes)
    if state == "not_started":  # the record is a note that it never began
        return {**answer, "state": state, "started_at": None, "finished_at": None, "reason": why}
    return {**answer, "state": state, "reason": why, "minutes": None if minutes is None else round(minutes, 1)}


def _earliest(items: Iterable[Any], since: datetime, until: datetime) -> Any:
    inside = [item for item in items if since <= item.created_at < until]
    return min(inside, key=lambda item: item.created_at, default=None)


def describe(night: date, jobs: list[Any], github: Snapshot, now: datetime, switched: Iterable[dict] = ()) -> dict:
    """One night, from the job rows of its day, what GitHub last said, and which sources the owner had switched off."""
    due, until = due_at(night), due_at(night + timedelta(days=1))
    run = _earliest(github.runs, due, until)
    start = _earliest(github.starts, due, until)

    switched = list(switched)
    first: dict[str, Any] = {}
    for job in jobs:
        # The night reads the switches as it begins, a few minutes after it was due.
        if _is_night_record(job, off_at(switched, due) | off_at(switched, _utc(job.started_at))):
            first.setdefault(job.domain, job)
    # A source being read now has no plan on its record yet. Only believe it
    # while the night can still be going and something else says it began.
    newest = max((_utc(job.finished_at or job.started_at) for job in first.values()), default=due)
    # An answer from before this night, or a list that doesn't reach back to it, says nothing about it.
    readable = bool(github.covers_from and github.covers_from <= due <= github.asked_at)
    if readable and not github.readable:
        # The last call failed. What had ended by the last good answer is still true; the rest may have moved on.
        readable = run.finished if run else github.asked_at >= (newest if first else due + LATE_AFTER)
    going_on = (now < due + OVER_AFTER or now < newest + QUIET_AFTER
                or bool(readable and run and not run.finished))
    if going_on and (first or run):
        for job in jobs:
            if _status(job) == "running":
                first.setdefault(job.domain, job)

    began = bool(first or run)
    # One that was read all the same says what came of it, whatever the switch said.
    off = off_at(switched, min((_utc(job.started_at) for job in first.values()), default=due)) - set(first)
    over = (not going_on or bool(run and run.finished and readable) or len(first) >= len(NIGHT_SOURCES) - len(off)
            and all(_status(job) != "running" for job in first.values()))
    if not began:
        over = now >= due + LATE_AFTER
    sources = [_switched_off(name) if name in off else _source(name, first.get(name), over=over) for name in NIGHT_SOURCES]
    sources.sort(key=lambda row: (row["started_at"] is None, row["started_at"] or "", row["source"]))
    loaded = sum(row["state"] == "loaded" for row in sources)
    total = sum(row["state"] != "switched_off" for row in sources)

    why = None
    if not began:
        state = "not_started" if over else "due"
        # GitHub's answer has to be newer than the last moment it could have started.
        readable = readable and (not over or github.asked_at >= due + LATE_AFTER)
        if over and readable:
            why = reason("github_billing_lock" if start and start.billing_lock
                         else "unknown" if start and start.succeeded else "github_no_start")
    elif not over:
        state = "running"
    elif loaded == total:
        state = "loaded"
    elif loaded:
        state = "partly"
    else:
        state = "failed"
        why = reason("unknown") if readable else None

    starts = [row["started_at"] for row in sources if row["started_at"]]
    ends = [row["finished_at"] for row in sources if row["finished_at"]]
    if not began:
        checks = {"state": "not_run", "total": None} if over and readable else None
        refreshed = False if over and readable else None
    else:
        checks = {"state": run.checks, "total": run.checks_total} if readable and run and run.checks else None
        refreshed = run.pages_refreshed if readable and run else None
    record = run or start
    return {
        "night": night.isoformat(), "due_at": _iso(due), "state": state,
        "started_at": min(starts, default=None),
        "finished_at": max(ends, default=None) if over else None,
        # The checks and the refresh come after the last source, and only GitHub knows when they ended.
        "run_finished_at": _iso(run.ended_at) if readable and run else None,
        "sources_total": total, "sources_loaded": loaded,  # without the ones switched off
        "checks": checks, "pages_refreshed": refreshed, "reason": why,
        "record_url": record.url if record else None,
        "github": "ok" if readable else "unreadable",
        "github_asked_at": _iso(github.asked_at),
        "sources": sources,
    }


def read_nights(db: Session, count: int, *, now: Optional[datetime] = None,
                github: GitHubRuns = github_runs) -> dict:
    """The newest ``count`` nights that were due, newest first."""
    now = now or datetime.now(timezone.utc)
    github.refresh_soon()
    newest = last_due(now)
    nights = [newest - timedelta(days=back) for back in range(count)]
    jobs = _jobs(db, due_at(nights[-1]), due_at(newest + timedelta(days=1)))
    known, switched = github.snapshot(), switch_changes(db)
    return {
        "nights": [describe(night, [job for job in jobs if due_at(night) <= _utc(job.started_at)
                                    < due_at(night + timedelta(days=1))], known, now, switched) for night in nights],
        "next_due_at": _iso(due_at(newest + timedelta(days=1))),
        "github": "ok" if known.readable else "unreadable",
        "github_asked_at": _iso(known.asked_at),
    }


def read_night(db: Session, night: date, *, now: Optional[datetime] = None,
               github: GitHubRuns = github_runs) -> Optional[dict]:
    """One night, or nothing when it is not due yet or is too old to tell."""
    now = now or datetime.now(timezone.utc)
    if not FIRST_NIGHT <= night <= last_due(now):
        return None
    github.refresh_soon()
    jobs = _jobs(db, due_at(night), due_at(night + timedelta(days=1)))
    return describe(night, jobs, github.snapshot(), now, switch_changes(db))
