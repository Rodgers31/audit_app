"""The private tables behind "Run it now", "Put them back" and "Read it every night".

Used by the server, which asks for a run, and by GitHub's load, which does it.
The explicit migration owns them. They stay out of the app's own list of tables,
so everything else keeps working on a database that doesn't have them yet.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Iterable, Optional

from sqlalchemy import (
    BigInteger, Boolean, CheckConstraint, Column, DateTime, ForeignKey, Index, Integer, MetaData, String, Table, func, insert,
    select, text, update,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

KINDS = ("try", "load", "put_back")
#: The night's own load, started earlier. It reads every source that is switched on, and has no try.
WHOLE_LOAD = "all"
#: Not a source: reading one new report of the Controller of Budget, or looking for them. Nothing readers see changes.
NEW_REPORTS = "new_reports"
#: The whole load keeps this much clear of the night, so nothing it reads can fall in one.
WHOLE_LOAD_TAKES = timedelta(minutes=90)
STATES = ("asked", "started", "finished", "failed", "not_started")

metadata = MetaData(schema="auditgava_private")
runs = Table(
    "admin_source_runs",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("source", String(40), nullable=False),
    Column("kind", String(8), nullable=False),
    Column("of_run", String(36)),             # the try that a load follows, or the load that is put back
    Column("file_sha256", String(64)),        # a handed-in file, read in place of the download
    Column("asked_by", String(64), nullable=False),
    Column("asked_at", DateTime(timezone=True), nullable=False),
    Column("release_sha", String(40), nullable=False),
    Column("github_run_id", BigInteger),
    Column("state", String(12), nullable=False),
    Column("started_at", DateTime(timezone=True)),
    Column("finished_at", DateTime(timezone=True)),
    Column("over_at", DateTime(timezone=True)),  # GitHub is done with it, so another may start
    Column("reason", JSONB(none_as_null=True)),
    Column("job_id", Integer),
    Column("changes_sha256", String(64)),
    Column("result", JSONB(none_as_null=True)),
    Column("kept", JSONB(none_as_null=True)),  # fingerprints of what it left, so it can be put back
    Column("pages_refreshed", Boolean),
    CheckConstraint("kind IN ('try', 'load', 'put_back')", name="admin_source_runs_kind"),
    CheckConstraint("state IN ('asked', 'started', 'finished', 'failed', 'not_started')", name="admin_source_runs_state"),
    CheckConstraint("kind = 'try' OR of_run IS NOT NULL OR (kind = 'load' AND source = 'all')", name="admin_source_runs_follows_another"),
    CheckConstraint("state <> 'not_started' OR over_at IS NOT NULL", name="admin_source_runs_given_up"),
)
# GitHub does one load at a time and keeps one waiting. A second run of ours could
# push a waiting night out of that place, so only one may be open, whatever its source.
Index("uq_admin_source_runs_open", text("(over_at IS NULL)"), unique=True, _table=runs,
      postgresql_where=text("over_at IS NULL"), sqlite_where=text("over_at IS NULL"))
Index("ix_admin_source_runs_source", runs.c.source, runs.c.asked_at)

#: Each row a load touched, as it was and as it became. See ``old_figures``.
rows = Table(
    "admin_source_run_rows",
    metadata,
    Column("run_id", String(36), ForeignKey(runs.c.id), primary_key=True),
    Column("table_name", String(63), primary_key=True),
    Column("row_id", BigInteger, primary_key=True, autoincrement=False),
    Column("was", JSONB(none_as_null=True)),
    Column("became", JSONB(none_as_null=True)),
)
runs_table, row_table = runs.fullname, rows.fullname

#: Every change is a new row, so it can be told which sources were off on any night.
switches = Table(
    "admin_source_switches",
    metadata,
    Column("id", BigInteger().with_variant(Integer, "sqlite"), primary_key=True, autoincrement=True),
    Column("source", String(40), nullable=False),
    Column("read_nightly", Boolean, nullable=False),
    Column("changed_by", String(64), nullable=False),
    Column("changed_at", DateTime(timezone=True), nullable=False),
)
Index("ix_admin_source_switches_source", switches.c.source, switches.c.id)

_TIMES = ("asked_at", "started_at", "finished_at", "over_at", "changed_at")


def utc(moment: Optional[datetime]) -> Optional[datetime]:
    if moment is None:
        return None
    return moment.replace(tzinfo=timezone.utc) if moment.tzinfo is None else moment.astimezone(timezone.utc)


def _row(found: Any) -> Optional[dict]:
    if found is None:
        return None
    return {key: utc(value) if key in _TIMES else value for key, value in found._mapping.items()}


# ── Runs ─────────────────────────────────────────────────────────────────────

def add_run(db: Session, **values: Any) -> bool:
    """Keep the run before GitHub is asked for it. ``False`` when another one is still open."""
    try:
        db.execute(insert(runs).values(state="asked", **values))
        db.commit()
    except IntegrityError:
        db.rollback()
        return False
    return True


def read_run(db: Session, run_id: str) -> Optional[dict]:
    return _row(db.execute(select(runs).where(runs.c.id == run_id)).first())


def open_run(db: Session) -> Optional[dict]:
    """The one that isn't over, whatever its source."""
    return _row(db.execute(select(runs).where(runs.c.over_at.is_(None))).first())


def last_run(db: Session, source: str) -> Optional[dict]:
    """The newest one of this source that is over."""
    return _row(db.execute(select(runs).where(runs.c.source == source, runs.c.over_at.isnot(None))
                           .order_by(runs.c.asked_at.desc(), runs.c.id).limit(1)).first())


def whole_loads(db: Session, since: datetime, until: datetime) -> list[tuple[datetime, datetime]]:
    """From when to when each whole load read. What it read is never the night's.

    Nothing else reads meanwhile: GitHub does one load at a time. One that was
    killed has no end of its own, and never reached the next night.
    """
    found = db.execute(select(runs.c.asked_at, runs.c.finished_at).where(
        runs.c.source == WHOLE_LOAD, runs.c.state != "not_started",
        runs.c.asked_at > since - WHOLE_LOAD_TAKES, runs.c.asked_at < until))
    return [(utc(asked), min(utc(finished) or utc(asked) + WHOLE_LOAD_TAKES, utc(asked) + WHOLE_LOAD_TAKES))
            for asked, finished in found]


def last_change(db: Session, source: str) -> Optional[dict]:
    """The newest load of this source that was saved, or that was put back."""
    return _row(db.execute(select(runs).where(runs.c.source == source, runs.c.kind != "try", runs.c.state == "finished")
                           .order_by(runs.c.asked_at.desc(), (runs.c.kind == "put_back").desc()).limit(1)).first())


def change_run(db: Session, run_id: str, *, only_from: Iterable[str] = STATES, when: Iterable[Any] = (),
               **values: Any) -> bool:
    """Change it only while it is in one of these states, so the server and the load never undo each other."""
    changed = db.execute(update(runs).where(runs.c.id == run_id, runs.c.state.in_(tuple(only_from)), *when)
                         .values(**values))
    db.commit()
    return changed.rowcount == 1


def admit_run(db: Session, run_id: str, *, source: str, dry_run: bool, release_sha: str, github_run_id: int,
              now: datetime, within: timedelta) -> bool:
    """GitHub's own check that the server asked for exactly this, and hasn't given it up since."""
    return change_run(db, run_id, only_from=("asked", "started"), state="started", github_run_id=github_run_id,
                      started_at=func.coalesce(runs.c.started_at, now), when=(
                          runs.c.source == source, (runs.c.kind == "try") == dry_run,
                          runs.c.release_sha == release_sha, runs.c.over_at.is_(None), runs.c.asked_at > now - within,
                          (runs.c.github_run_id.is_(None)) | (runs.c.github_run_id == github_run_id)))


# ── Which sources the night reads ────────────────────────────────────────────

def add_switch(db: Session, source: str, on: bool, *, by: str, at: datetime, save: bool = True) -> None:
    db.execute(insert(switches).values(source=source, read_nightly=on, changed_by=by, changed_at=at))
    if save:
        db.commit()


def read_switches(db: Session) -> list[dict]:
    """Every change, oldest first."""
    return [_row(row) for row in db.execute(select(switches).order_by(switches.c.id))]


def off_at(changes: Iterable[dict], moment: datetime) -> frozenset[str]:
    """The sources that were switched off at that moment."""
    newest = {change["source"]: change["read_nightly"] for change in changes if change["changed_at"] <= moment}
    return frozenset(source for source, on in newest.items() if not on)
