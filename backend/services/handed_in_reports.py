"""Reports the owner hands in when a publisher's site keeps our computer out.

The file goes from the browser to a private store. This server only counts its
bytes, takes their fingerprint and looks at how they begin and end. It never
opens the report: a try on GitHub does that, with the night's own reader.
"""
from __future__ import annotations

import hashlib
import logging
import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from uuid import uuid4

from sqlalchemy import (
    BigInteger, Boolean, CheckConstraint, Column, DateTime, Index, String, Table, Text, insert, select, text, update,
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from seeding.cob_cbirr import REPORTS_LISTING_URL as COUNTY_PAGE, covers_part_of_a_year
from seeding.cob_report_scope import COB_PERIOD_DESCRIPTORS
from seeding.run_records import NEW_REPORTS, metadata, runs, utc
from services import handed_in_store
from services.handed_in_store import StoreFailed

logger = logging.getLogger(__name__)

#: The store that keeps every report we read, and each reader, takes no more than this.
MOST_BYTES = 64 * 1024 * 1024
#: The link to send a file ends after this. A slow file that began in time may still arrive.
SEND_WITHIN = timedelta(minutes=10)
ARRIVES_WITHIN = timedelta(minutes=30)
#: GitHub's load gets this long to fetch the file, counted from when the owner asked.
READ_WITHIN = timedelta(minutes=45)
PUBLISHER = "Controller of Budget"
NATIONAL_PAGE = "https://cob.go.ke/reports/national-government-budget-implementation-review-reports/"

files = Table(
    "admin_handed_in_reports",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("sha256", String(64), nullable=False),
    Column("bytes", BigInteger, nullable=False),
    Column("address", Text, nullable=False),      # the report's own, on its publisher's site
    Column("state", String(8), nullable=False),
    Column("reason", String(40)),                 # why it was refused
    Column("handed_in_by", String(64), nullable=False),
    Column("asked_at", DateTime(timezone=True), nullable=False),
    Column("here_at", DateTime(timezone=True)),
    Column("gone_by", String(64)),
    Column("gone_at", DateTime(timezone=True)),
    Column("cleared", Boolean, nullable=False),   # nothing of it is left in the store
    Column("read_link", Text),                    # lent to GitHub's load, and it ends by itself
    CheckConstraint("state IN ('asked', 'here', 'refused', 'late', 'gone')", name="admin_handed_in_reports_state"),
    CheckConstraint("(state = 'here') = (here_at IS NOT NULL AND gone_at IS NULL)", name="admin_handed_in_reports_here"),
    CheckConstraint("(state = 'gone') = (gone_at IS NOT NULL AND gone_by IS NOT NULL)", name="admin_handed_in_reports_gone"),
    CheckConstraint("(state = 'refused') = (reason IS NOT NULL)", name="admin_handed_in_reports_refused"),
    CheckConstraint("state NOT IN ('asked', 'here') OR NOT cleared", name="admin_handed_in_reports_cleared"),
    CheckConstraint("read_link IS NULL OR state = 'here'", name="admin_handed_in_reports_lent"),
)
Index("uq_admin_handed_in_reports_here", files.c.sha256, unique=True,
      postgresql_where=text("state = 'here'"), sqlite_where=text("state = 'here'"))

REASONS = {
    "no_store": "The private place for reports isn’t set up yet, so nothing can be added.",
    "no_table": "The database isn’t ready for reports yet, so nothing can be added.",
    "too_big": "That file is bigger than 64 MB, and we can’t read one that big.",
    "not_their_address": "That isn’t a report’s own address on the Controller of Budget’s site. It starts with https://cob.go.ke/download/ and ends with wpdmdl= and a number.",
    "not_known": "We can’t tell from that address which report it is.",
    "have_it": "We have this very file already, so there is nothing to add.",
    "finish_first": "The report you added first hasn’t been read yet. Wait for that, or throw it away.",
    "not_the_file": "That isn’t the file we’re waiting for. It has the right address, but not the same pages.",
    "not_their_copy": "It isn’t the file we read from that address before. Their report has changed, or this copy has, and we can’t tell which. Nothing was added.",
    "not_here_yet": "The file hasn’t arrived yet.",
    "too_late": "It didn’t arrive in time. Add it again.",
    "changed_on_the_way": "What arrived isn’t the file you chose. Add it again.",
    "not_a_pdf": "That isn’t a PDF. Nothing was added.",
    "file_broken": "That PDF is broken or not all there. Save it from their site again, then add it here.",
    "store_silent": "We can’t reach the private place for reports right now. Try again in a minute.",
    "being_read": "It is being read right now. Wait until that ends.",
    "keeps_figures": "It has been put on the site, so we keep it as the record of where those figures came from.",
    "already_gone": "It was thrown away already.",
    # What GitHub's load can say of it.
    "wrong_report": "This isn’t the report its address says it is. The cover names another one.",
    "older_report": "We already hold a newer report than this one.",
    "tables_differ": "The tables in this report don’t add up to their own totals, so we didn’t take it.",
    "file_not_read": "We couldn’t read this file in place of their site.",
    "file_not_understood": "We couldn’t find the figures in this report.",
}


class Refused(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


# ── Which report an address is, and who can read it ──────────────────────────

@dataclass(frozen=True)
class Report:
    address: str
    kind: str   # "county" or "national"
    year: str   # "2025/26"
    part: str   # "" for the full year, or "Q1", "H1", "9M"


_ADDRESS = re.compile(r"https://(?:www\.)?cob\.go\.ke/download/(?P<slug>[a-z0-9-]{1,300})/?\?(?P<query>[\w=&.%-]{1,400})", re.I)
_KINDS = {"county": "county governments budget implementation review report",
          "national": "national government budget implementation review report"}
_YEAR = re.compile(r"\b(?:fy|financial year)\s*(20\d\d)\s*[/ -]\s*(20\d\d|\d\d)\b", re.I)


def said(words: str) -> tuple[Optional[str], Optional[str], Optional[str]]:
    """Which report these words name: kind, year and part. ``None`` for what they don't say."""
    words = " ".join(words.split())
    kind = next((kind for kind, name in _KINDS.items() if name in words.lower()), None)
    found = _YEAR.search(words)
    year = f"{found[1]}/{found[2][-2:]}" if found and int(found[2][-2:]) == (int(found[1]) + 1) % 100 else None
    part = next((part for name, part, _ in COB_PERIOD_DESCRIPTORS if name in words.upper()), None)
    return kind, year, part if part is not None else None if covers_part_of_a_year(words) else ""


def report_at(address: str) -> Report:
    """Only the publisher's own site, and only an address its readers know."""
    found = _ADDRESS.fullmatch(address.strip())
    number = re.search(r"(?:^|&)wpdmdl=([1-9]\d{0,8})(?:&|$)", found["query"]) if found else None
    if number is None:
        raise Refused("not_their_address")
    slug = found["slug"].lower()
    kind, year, part = said(slug.replace("-", " "))
    if kind is None or year is None or part is None:
        raise Refused("not_known")
    return Report(f"https://cob.go.ke/download/{slug}/?wpdmdl={number[1]}", kind, year, part)


#: The same parts by the names readers' pages use.
PARTS = {"": None, "Q1": "first-3-months", "H1": "first-6-months", "9M": "first-9-months"}


@dataclass(frozen=True)
class Use:
    """One source that reads this kind of report. ``full_year`` is ``None`` when it takes either."""

    source: str
    kind: str
    full_year: Optional[bool]
    #: False while its figures only count when our own computer downloaded the report.
    ready: bool


#: The one place that says which sources take a file. "ready" follows the rules the readers have today.
USES = (
    Use("stalled_projects", "county", None, True),
    Use("counties_budget", "county", True, False),
    Use("pending_bills", "county", True, False),
    Use("national_budget", "national", False, True),
    Use("national_budget", "national", True, False),
)


def uses_of(report: Report) -> list[Use]:
    return [use for use in USES if use.kind == report.kind and use.full_year in (None, report.part == "")]


@dataclass(frozen=True)
class Wanted:
    """A report a script of its own waits for. It knows exactly which file it takes."""

    sha256: str
    bytes: int
    address: str
    year: str
    part: str


#: For the fix in pull request 1305: the same fingerprints its script expects.
WANTED = (
    Wanted("a99fff8ec4cbd9a024c4d79267a3f9b0f4e69f8d1ef38c61979af0c6e4b29a19", 15_791_559,
           "https://cob.go.ke/download/national-government-budget-implementation-review-report-fy-2024-2025/?wpdmdl=16252",
           "2024/25", ""),
    Wanted("7361a3bc5d3fbabc0abc175dc5a6a898eb1a54b318482b5fa984b7abb2b550e4", 13_503_733,
           "https://cob.go.ke/download/national-government-budget-implementation-review-report-first-three-months-fy-2025-2026/?wpdmdl=16327",
           "2025/26", "Q1"),
)


def wanted(sha256: str) -> Optional[Wanted]:
    return next((one for one in WANTED if one.sha256 == sha256), None)


# ── What we keep about each file ─────────────────────────────────────────────

def _row(found: Any) -> Optional[dict]:
    if found is None:
        return None
    return {key: utc(value) if key.endswith("_at") else value for key, value in found._mapping.items()}


def read_file(db: Session, file_id: str) -> Optional[dict]:
    return _row(db.execute(select(files).where(files.c.id == file_id)).first())


def here(db: Session, sha256: str) -> Optional[dict]:
    return _row(db.execute(select(files).where(files.c.sha256 == sha256, files.c.state == "here")).first())


def _change(db: Session, file_id: str, *, only_from: str, **values: Any) -> bool:
    """Raises ``IntegrityError`` when the same file is here already."""
    try:
        changed = db.execute(update(files).where(files.c.id == file_id, files.c.state == only_from).values(**values))
        db.commit()
    except IntegrityError:
        db.rollback()
        raise
    return changed.rowcount == 1


def key_of(file: dict) -> str:
    return f"handed-in/{file['sha256']}/{file['id']}.pdf"


def runs_of(db: Session, sha256: str) -> list[dict]:
    """Every run that read this file, newest first."""
    found = db.execute(select(runs.c.id, runs.c.source, runs.c.kind, runs.c.state, runs.c.over_at, runs.c.kept, runs.c.of_run)
                       .where(runs.c.file_sha256 == sha256).order_by(runs.c.asked_at.desc()))
    return [dict(row._mapping) for row in found]


def _loaded(history: list[dict]) -> set[str]:
    """The sources it was loaded for. What a load keeps is saved with its figures, also when nobody heard how it ended."""
    return {run["source"] for run in history if run["kind"] == "load" and (run["state"] == "finished" or run["kept"])}


def _put_back(db: Session, run: dict) -> bool:
    """Were the figures of this load put back since? Then the site is where it was before it."""
    return run["kind"] == "load" and db.scalar(select(runs.c.id).where(
        runs.c.kind == "put_back", runs.c.of_run == run["id"], runs.c.state == "finished").limit(1)) is not None


def describe(db: Session, file: dict) -> dict:
    """A file as the page reads it. Who handed it in stays in the history."""
    history = runs_of(db, file["sha256"]) if file["state"] == "here" else []
    report, loaded = report_at(file["address"]), _loaded(history)
    return {
        "id": file["id"], "sha256": file["sha256"], "bytes": file["bytes"], "address": file["address"],
        "state": file["state"], "reason": reason(file["reason"]) if file["reason"] else None,
        "asked_at": _iso(file["asked_at"]), "kind": report.kind, "year": report.year, "part": report.part,
        "wanted": wanted(file["sha256"]) is not None,
        "uses": [] if wanted(file["sha256"]) else
                [{"source": use.source, "ready": use.ready, "loaded": use.source in loaded} for use in uses_of(report)],
        # What the page goes on from. After its figures were put back, it starts again with a check.
        "run": {"id": history[0]["id"], "source": history[0]["source"]} if history and not _put_back(db, history[0]) else None,
    }


def _iso(moment: Optional[datetime]) -> Optional[str]:
    return moment.isoformat(timespec="seconds").replace("+00:00", "Z") if moment else None


def reason(code: str) -> dict:
    return {"code": code, "text": REASONS[code]}


def listed(db: Session, me: Optional[str] = None) -> list[dict]:
    """Every file that is here, and the ones this admin is still sending, newest first."""
    rows = [_row(row) for row in db.execute(select(files).where(
        (files.c.state == "here") | (files.c.state == "asked") & (files.c.handed_in_by == me))
                                            .order_by(files.c.asked_at.desc(), files.c.id))]
    return [describe(db, row) for row in rows]


# ── Handing one in ───────────────────────────────────────────────────────────

def _store() -> handed_in_store.Store:
    found = handed_in_store.store()
    if found is None:
        raise Refused("no_store")
    return found


def tidy(db: Session, now: datetime) -> None:
    """Take out what nobody finished adding. A link that may still be used is left to end first."""
    store = handed_in_store.store()
    if store is None:
        return
    left = [_row(row) for row in db.execute(select(files).where(
        files.c.state != "here", files.c.cleared.is_(False), files.c.asked_at < now - ARRIVES_WITHIN))]
    for file in left:
        if file["state"] == "asked":
            _change(db, file["id"], only_from="asked", state="late")
        try:
            store.delete(key_of(file))
        except StoreFailed as error:
            logger.warning("A file that was given up is still in the store: %s", error)
            continue
        db.execute(update(files).where(files.c.id == file["id"]).values(cleared=True))
        db.commit()


def _was_read(db: Session, sha256: str) -> Optional[dict]:
    """The new report this file became. ``None`` before it is read, and on a database from before there were any."""
    from services.report_rows import reports, row_of

    try:
        with db.begin_nested():
            return row_of(db.execute(select(reports.c.id, reports.c.state, reports.c.put_up_at).where(
                reports.c.sha256 == sha256, reports.c.from_release.is_(False))).first())
    except Exception as error:
        logger.warning("The new reports could not be read: %s", type(error).__name__)
        return None


def _unfinished(db: Session, file: dict) -> bool:
    return (file["state"] == "here" and not file["wanted"] and not any(use["loaded"] for use in file["uses"])
            and _was_read(db, file["sha256"]) is None)


def _from_their_site(db: Session, address: str) -> Optional[str]:
    """The fingerprint of the newest copy our own computer got from this address lately."""
    from seeding.saved_reports import recorded

    for entry in recorded(db):
        try:
            if report_at(entry["url"]).address == address:
                return entry["sha256"]
        except Refused:
            continue
    return None


def ask(db: Session, *, sha256: str, size: int, address: Optional[str], by: str, now: Optional[datetime] = None) -> dict:
    """May this file come? Then here is its record, and a link that takes this one file and nothing else."""
    now, store = now or now_utc(), _store()
    if size > MOST_BYTES:
        raise Refused("too_big")
    known = wanted(sha256)
    if known is not None:
        if size != known.bytes:
            raise Refused("not_the_file")
        report = report_at(known.address)
    else:
        report = report_at(address or "")
        if any(one.address == report.address for one in WANTED):
            raise Refused("not_the_file")
    tidy(db, now)
    if (already := here(db, sha256)) is not None:
        return {"file": describe(db, already), "upload": None}
    if known is None:
        if _was_read(db, sha256) is not None:
            raise Refused("have_it")
        if any(_unfinished(db, file) for file in listed(db)):
            raise Refused("finish_first")
        if (theirs := _from_their_site(db, report.address)) is not None and theirs != sha256:
            raise Refused("not_their_copy")
    # The same file asked for again, or in another tab: the newest asking counts.
    db.execute(update(files).where(files.c.state == "asked", files.c.sha256 == sha256).values(state="late"))
    file = {"id": str(uuid4()), "sha256": sha256, "bytes": size, "address": report.address, "state": "asked",
            "handed_in_by": by, "asked_at": now, "cleared": False}
    try:
        link = store.link_to_put(key_of(file), size, int(SEND_WITHIN.total_seconds()))
    except StoreFailed as error:
        db.rollback()
        logger.warning("No link for a report: %s", error)
        raise Refused("store_silent") from None
    db.execute(insert(files).values(**file))
    db.commit()
    return {"file": describe(db, read_file(db, file["id"])), "upload": {**link, "until": _iso(now + SEND_WITHIN)}}


def _look(store: handed_in_store.Store, file: dict) -> Optional[str]:
    """Is what arrived the file that was promised, and a whole PDF by its first and last bytes?"""
    size = store.size(key_of(file))
    if size is None:
        raise Refused("not_here_yet")
    if size != file["bytes"]:
        return "changed_on_the_way"
    digest, ends = hashlib.sha256(), {"first": b"", "last": b""}

    def each(piece: bytes) -> None:
        digest.update(piece)
        ends["first"] = ends["first"] or piece[:5]
        ends["last"] = (ends["last"] + piece)[-2048:]
    store.read(key_of(file), file["bytes"], each)
    if digest.hexdigest() != file["sha256"]:
        return "changed_on_the_way"
    if ends["first"] != b"%PDF-":
        return "not_a_pdf"
    return None if ends["last"].rstrip().endswith(b"%%EOF") else "file_broken"


def arrived(db: Session, file_id: str, *, by: str, now: Optional[datetime] = None) -> tuple[dict, bool]:
    """Check what the store holds now. Says too if that is what made it ours."""
    now, store = now or now_utc(), _store()
    file = read_file(db, file_id)
    if file is None or file["handed_in_by"] != by:
        raise LookupError(file_id)
    if file["state"] == "asked" and now > file["asked_at"] + ARRIVES_WITHIN:
        tidy(db, now)
        file = read_file(db, file_id)
    if file["state"] in ("late", "gone"):
        raise Refused("too_late" if file["state"] == "late" else "already_gone")
    if file["state"] != "asked":
        return describe(db, file), False
    db.rollback()  # reading it takes seconds, and nothing should wait on us meanwhile
    try:
        wrong = _look(store, file)
        if wrong is None:
            try:
                new = _change(db, file_id, only_from="asked", state="here", here_at=now)
            except IntegrityError:  # the same file came in another tab first
                _change(db, file_id, only_from="asked", state="late")
                return describe(db, here(db, file["sha256"])), False
            return describe(db, read_file(db, file_id)), new
        # The link may still take a file, so the store is looked at once more when it has ended.
        _change(db, file_id, only_from="asked", state="refused", reason=wrong)
        store.delete(key_of(file))
    except StoreFailed as error:
        logger.warning("The store could not be read: %s", error)
        if read_file(db, file_id)["state"] == "asked":
            raise Refused("store_silent") from None
    return describe(db, read_file(db, file_id)), False


def throw_away(db: Session, file_id: str, *, by: str, now: Optional[datetime] = None) -> tuple[dict, bool]:
    """Really delete it, unless figures on the site rest on it."""
    now, store = now or now_utc(), _store()
    # Whoever else decides about this file waits here.
    file = _row(db.execute(select(files).where(files.c.id == file_id).with_for_update()).first())
    if file is None:
        raise LookupError(file_id)
    if file["state"] != "here":
        db.rollback()
        return describe(db, file), False
    history = runs_of(db, file["sha256"])
    if any(run["over_at"] is None for run in history):
        db.rollback()
        raise Refused("being_read")
    read = _was_read(db, file["sha256"])
    if _loaded(history) or read is not None and read["put_up_at"]:
        db.rollback()
        raise Refused("keeps_figures")
    try:
        store.delete(key_of(file))
    except StoreFailed as error:
        db.rollback()
        logger.warning("A report could not be deleted: %s", error)
        raise Refused("store_silent") from None
    if read is not None:
        from services.report_rows import reports

        db.execute(reports.delete().where(reports.c.id == read["id"], reports.c.put_up_at.is_(None)))
    # While the link to send it can still be used, ``tidy`` looks at the store once more.
    gone = _change(db, file_id, only_from="here", state="gone", gone_at=now, gone_by=by, read_link=None,
                   cleared=now >= file["asked_at"] + ARRIVES_WITHIN)
    return describe(db, read_file(db, file_id)), gone


# ── For a run ────────────────────────────────────────────────────────────────

def lend(db: Session, source: str, sha256: str) -> bool:
    """Is this file ready to be read for this source? Then GitHub's load gets a link to it, and never our key."""
    store = handed_in_store.store()
    try:
        with db.begin_nested():
            file = here(db, sha256)
    except Exception as error:  # a database from before this page
        logger.warning("The handed-in reports could not be read: %s", type(error).__name__)
        return False
    if store is None or file is None or wanted(sha256) is not None:
        return False
    if source != NEW_REPORTS and not any(use.ready and use.source == source for use in uses_of(report_at(file["address"]))):
        return False
    try:
        link = store.link_to_read(key_of(file), int(READ_WITHIN.total_seconds()))
    except StoreFailed as error:
        logger.warning("No link to read a report: %s", error)
        return False
    return _change(db, file["id"], only_from="here", read_link=link)


# ── What the page reads ──────────────────────────────────────────────────────

#: "Keeps missing": the last night that ended, and at least this many of the last seven.
_NIGHTS, _MISSES = 7, 3
_MISSED = ("no_answer", "failed", "cut_off")


def _keep_missing(db: Session) -> dict[str, int]:
    from services.nights import read_nights

    nights = [night for night in read_nights(db, _NIGHTS)["nights"] if night["state"] in ("loaded", "partly", "failed")]
    misses = [{row["source"] for row in night["sources"] if row["state"] in _MISSED} for night in nights]
    return {source: count for source in {use.source for use in USES}
            if misses and source in misses[0] and (count := sum(source in night for night in misses)) >= _MISSES}


def waiting(db: Session) -> list[dict]:
    """The reports worth handing in: the two a fix waits for, and the sources whose site keeps us out."""
    found = [{"wanted": one.sha256, "source": None, "year": one.year, "part": one.part, "page": NATIONAL_PAGE,
              "missed": None, "ready": True, "have": here(db, one.sha256) is not None} for one in WANTED]
    for source, count in _keep_missing(db).items():
        uses = [use for use in USES if use.source == source]
        found.append({"wanted": None, "source": source, "year": None, "part": None,
                      "page": COUNTY_PAGE if uses[0].kind == "county" else NATIONAL_PAGE,
                      "missed": count, "ready": any(use.ready for use in uses), "have": False})
    return found


def overview(db: Session, me: str, now: Optional[datetime] = None) -> dict:
    """Everything the page needs. Without the store or the table it still opens, and says so."""
    from seeding.run_records import off_at, read_switches

    now = now or now_utc()
    why, ours, asked_for = None, [], []
    try:
        with db.begin_nested():
            db.execute(select(files.c.id).limit(1))
    except Exception as error:
        logger.warning("The handed-in reports could not be read: %s", type(error).__name__)
        why = "no_table"
    else:
        tidy(db, now)
        ours, asked_for = listed(db, me), waiting(db)
        if handed_in_store.store() is None:
            why = "no_store"
    try:
        with db.begin_nested():
            off = sorted(off_at(read_switches(db), now))
    except Exception:
        off = None
    return {"why_not": reason(why) if why else None, "most_bytes": MOST_BYTES, "waiting": asked_for, "files": ours,
            "uses": [{"source": use.source, "full_year": use.full_year, "ready": use.ready} for use in USES],
            "switched_off": off}
