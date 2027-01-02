"""The private table of reports we read, one row each, and what readers' pages take from it.

``body`` has the shape of the files in ``data/reference/controller_of_budget``,
so whatever reads a file can read a row. The explicit migration owns the table.
It stays out of the app's own list of tables, so everything keeps working on a
database that doesn't have it yet.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import (
    JSON, BigInteger, Boolean, CheckConstraint, Column, DateTime, Index, Integer, String, Table, Text, select, text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Session

from seeding.run_records import metadata

KINDS = ("county", "national")
STATES = ("out", "ready", "unreadable", "up", "replaced")
#: "" is a full year. The others add up from 1 July, so a later one holds the earlier.
PARTS = ("first-3-months", "first-6-months", "first-9-months", "")

reports = Table(
    "admin_new_reports",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("kind", String(8), nullable=False),
    Column("year", String(7), nullable=False),        # "2025/26"
    Column("part", String(16), nullable=False),       # one of PARTS
    Column("state", String(10), nullable=False),
    Column("url", Text(), nullable=False),            # the report's own, on its publisher's site
    Column("title", Text(), nullable=False),
    Column("published_on", String(10)),               # a day, or only a month when that is all they say
    Column("sha256", String(64)),
    Column("bytes", BigInteger),
    Column("reader", String(16)),                     # a fingerprint of the code that read it
    Column("body", JSON(none_as_null=True)),          # as written: JSONB would change the order readers get
    Column("checks", JSONB(none_as_null=True)),
    Column("notes", JSONB(none_as_null=True)),        # the owner's, beside one figure each
    Column("confirmed", JSONB(none_as_null=True)),    # the owner's word on what stands in one sentence only
    Column("added_by_owner", Boolean, nullable=False),
    Column("from_release", Boolean, nullable=False),  # a copy of the file a release carried, kept to put back
    Column("theirs_seen_at", DateTime(timezone=True)),  # an added one: the publisher's own file is the same
    Column("differs_from", String(36)),               # theirs: it isn't the same as this one, which the owner added
    Column("seen_at", DateTime(timezone=True), nullable=False),  # first found on their list, or added
    Column("read_at", DateTime(timezone=True)),
    Column("put_up_at", DateTime(timezone=True)),
    Column("put_up_by", String(64)),
    Column("put_up_seen", String(64)),                # so the same press twice is one press
    Column("took_the_place_of", String(36)),
    Column("put_back_at", DateTime(timezone=True)),
    Column("pages_refreshed_at", DateTime(timezone=True)),
    Column("changes", Integer, nullable=False),       # counts up with every change of this row
    CheckConstraint("kind IN ('county', 'national')", name="admin_new_reports_kind"),
    CheckConstraint("part IN ('first-3-months', 'first-6-months', 'first-9-months', '')", name="admin_new_reports_part"),
    CheckConstraint("state IN ('out', 'ready', 'unreadable', 'up', 'replaced')", name="admin_new_reports_state"),
    CheckConstraint("(state = 'out') = (sha256 IS NULL)", name="admin_new_reports_file"),
    CheckConstraint("(state = 'out') = (read_at IS NULL)", name="admin_new_reports_read"),
    CheckConstraint("state NOT IN ('ready', 'up', 'replaced') OR body IS NOT NULL", name="admin_new_reports_body"),
    CheckConstraint("state <> 'up' OR (put_up_at IS NOT NULL AND put_up_by IS NOT NULL AND put_back_at IS NULL)",
                    name="admin_new_reports_up"),
)
#: Readers see one report for the same months, never two.
Index("uq_admin_new_reports_up", reports.c.kind, reports.c.year, reports.c.part, unique=True,
      postgresql_where=text("state = 'up'"), sqlite_where=text("state = 'up'"))
#: One row for one file, apart from the copies kept of a release's own.
Index("uq_admin_new_reports_file", reports.c.sha256, unique=True,
      postgresql_where=text("NOT from_release"), sqlite_where=text("NOT from_release"))

#: When we last looked at each of the publisher's lists, and what came of it.
looks = Table(
    "admin_new_report_looks",
    metadata,
    Column("kind", String(8), primary_key=True),
    Column("tried_at", DateTime(timezone=True), nullable=False),  # the last time it could be read, or the first try since
    Column("looked_at", DateTime(timezone=True)),     # the last time the list could be read
    Column("came", String(16), nullable=False),       # "looked", "asked_human", "turned_away", "no_answer", "not_read", "not_yet"
    Column("known", JSONB, nullable=False),           # {address: {"as", "sha256"}}: which file their site gave us there
    CheckConstraint("kind IN ('county', 'national')", name="admin_new_report_looks_kind"),
)
TABLES = (reports, looks)

_TIMES = tuple(column.name for column in reports.c if isinstance(column.type, DateTime))


def row_of(found: Any) -> Optional[dict]:
    """A row with its times in UTC, whatever database it came from."""
    if found is None:
        return None
    row = dict(found._mapping)
    for name in _TIMES:
        if isinstance(moment := row.get(name), datetime):
            row[name] = moment.replace(tzinfo=timezone.utc) if moment.tzinfo is None else moment.astimezone(timezone.utc)
    return row


# ── What readers' pages take from a row ──────────────────────────────────────

#: The figure a note stands beside, by the name the admin uses and by the one in a report's record.
NOTE_FIELDS = {"given": "budget", "spent": "spent", "own_income": "own_income", "unpaid_bills": "unpaid_bills",
               "stopped_projects": "stalled"}
NOT_CONFIRMED = "The report says this in one place only, and we couldn’t check it, so we don’t show it."


def served(row: dict) -> dict:
    """The record readers see: the report as read, the owner's notes, and only what the owner said is right."""
    body, notes = dict(row["body"]), row["notes"] or []
    if row["from_release"]:
        return body
    if row["kind"] == "county":
        mine = [{"county": n["county"], "field": NOTE_FIELDS[n["what"]], "page": n["page"], "note": n["words"]} for n in notes]
        body["notes"] = [*body.get("notes", ()), *mine]
        return body
    said = {note["office"]: note for note in notes}
    if said:
        body["sectors"] = [{**sector, "offices": [
            {**office, "note": said[office["name"]]["words"], "note_page": said[office["name"]]["page"]}
            if office["name"] in said else office for office in sector["offices"]]} for sector in body["sectors"]]
    for what in ("budget_stages", "unpaid_bills"):
        if body.get(what) is not None and (row["confirmed"] or {}).get(what) != "right":
            body[what] = None
            body[f"{what}_absent_reason"] = NOT_CONFIRMED
    return body


def mark(db: Session) -> tuple:
    """Changes whenever what readers get may have changed. Small, so it can be asked often."""
    return tuple(db.execute(select(reports.c.id, reports.c.changes).where(
        (reports.c.state == "up") | reports.c.put_back_at.isnot(None)).order_by(reports.c.id)).tuples())


def what_readers_get(db: Session) -> dict:
    """The reports that are up, and the files a release may carry that the owner has put back."""
    columns = [c for c in reports.c if c.name != "checks"]
    up = [row_of(row) for row in db.execute(select(*columns).where(reports.c.state == "up"))]
    back = db.execute(select(reports.c.kind, reports.c.sha256).where(
        reports.c.state.in_(("ready", "replaced")), reports.c.put_back_at.isnot(None)))
    return {"up": [served(row) for row in up], "hidden": {(kind, sha) for kind, sha in back}}
