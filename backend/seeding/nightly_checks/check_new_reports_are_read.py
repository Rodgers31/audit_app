"""A new budget report doesn't stay unread, and somebody looks for one.

Each night a step of its own looks at the Controller of Budget's two lists and
reads what is new (``seeding/new_reports.py``). It never fails a night, so this
says when it isn't getting anywhere: a report has been out a week and we
couldn't get or read it, or the lists themselves couldn't be read for a week.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from seeding.nightly_checks import Gap
from services import budget_records
from services.report_rows import KINDS, looks, reports

NAME = "A new report of the Controller of Budget is read within a week."
A_WEEK = timedelta(days=7)
_SAID = {"asked_human": "it asked us to prove we are human", "turned_away": "it turned us away", "no_answer": "it didn't answer"}


def _utc(moment: datetime) -> datetime:
    return moment.replace(tzinfo=timezone.utc) if moment.tzinfo is None else moment.astimezone(timezone.utc)


def _day(moment: datetime) -> str:
    return f"{moment.day} {moment:%B %Y}"


def run(session, now: datetime | None = None) -> list[str]:
    now = now or datetime.now(timezone.utc)
    problems = []
    for row in session.execute(select(reports.c.kind, reports.c.year, reports.c.part, reports.c.seen_at).where(
            reports.c.state == "out").order_by(reports.c.seen_at)):
        since = _utc(row.seen_at)
        if now - since > A_WEEK:
            part = budget_records.PART_LABELS[row.part or None]
            problems.append(f"The Controller of Budget's {row.kind} report for {f'the {part} of ' if part else ''}{row.year} "
                            f"has been out since {_day(since)}, and we haven't read it.")
    looked = {row.kind: row for row in session.execute(select(looks))}
    for kind in KINDS:
        look = looked.get(kind)
        if look is None:
            problems.append(f"Nobody has ever looked for a newer {kind} report.")
            continue
        since = _utc(look.looked_at or look.tried_at)
        if now - since > A_WEEK:
            problems.append(f"The Controller of Budget's list of {kind} reports hasn't been read since {_day(since)}, "
                            "so nobody knows if there is a newer one.")
        elif look.came == "not_read":
            problems.append(f"The Controller of Budget's list of {kind} reports opened and we couldn't read it, "
                            "so nobody knows if there is a newer one.")
        elif look.came in _SAID:
            problems.append(Gap(f"The Controller of Budget's site did not serve us its {kind} reports ({_SAID[look.came]})."))
    return problems
