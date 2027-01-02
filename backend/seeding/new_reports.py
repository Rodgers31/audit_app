"""Look for new budget reports of the Controller of Budget, and read what is new.

A step of its own after a night has read its sources. It isn't a source, and
whatever happens here the night is what it was. What it reads waits in the
private table for the owner: nothing readers see changes.

New is a report that covers later months than any we hold, or the same months
in a file we don't have. Each file is downloaded once. One we couldn't read is
read again only after our reader has changed. If their site asks us to prove we
are human, or turns us away, we leave and come back the next night.

GitHub also calls this when the owner asks for it (``admin_run.py``): to look
again, or to read one file, theirs or one the owner added.
"""
from __future__ import annotations

import hashlib
import html
import logging
import re
import sys
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, Dict, Iterable, Iterator, List, Optional
from uuid import uuid4

from sqlalchemy import delete, insert, select
from sqlalchemy.orm import Session

from services import budget_records, new_reports as waiting
from services.handed_in_reports import PARTS, Refused, Report, report_at
from services.report_rows import KINDS, looks, reports

from . import cob_cbirr, handed_in, publisher_outage
from .cob_discovery import _WPDM_RE
from .cob_report_reader import Reading, dates_of, read_report

logger = logging.getLogger("seeding.new_reports")

_NATIONAL = ("https://cob.go.ke/reports/national-government-budget-implementation-review-reports/",
             "https://cob.go.ke/publications/national-government-budget-implementation-review-reports/")
LISTS = {"county": (cob_cbirr.LISTING_URL, cob_cbirr.REPORTS_LISTING_URL), "national": _NATIONAL}
#: After one of these we ask their site for nothing more until the next night.
LEAVE = frozenset(("asked_human", "turned_away"))
_TITLES = {"county": "County Governments Budget Implementation Review Report",
           "national": "National Government Budget Implementation Review Report"}
_READS_IT = ("cob_report_reader.py", "cob_report_tables.py", "pdf_parsers.py")


class NotGiven(Exception):
    """Their site didn't give it to us. ``came`` is how the page says it."""

    def __init__(self, came: str):
        super().__init__(came)
        self.came = came


def reader() -> str:
    """Changes when our code reads a report another way."""
    here = Path(__file__).parent
    return hashlib.sha256(b"".join((here / name).read_bytes() for name in _READS_IT)).hexdigest()[:16]


def _session() -> Session:
    from database import SessionLocal

    return SessionLocal()


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ── Their list ───────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class Listed:
    """One report on their list."""

    report: Report
    number: int   # their own number for the upload: a later one is newer

    @property
    def part(self) -> Optional[str]:
        return PARTS[self.report.part]

    @property
    def months(self) -> tuple:
        return self.report.year, self.part

    @property
    def covers(self) -> tuple:
        return budget_records.covers({"year": self.report.year, "part": self.part})


def _number(address: str) -> int:
    found = re.search(r"wpdmdl=(\d+)", address)
    return int(found[1]) if found else 0


def _address(url: str) -> str:
    """One way to write it, so the same address is never taken for another."""
    try:
        return report_at(html.unescape(url)).address
    except Refused:
        return url


def on_the_page(kind: str, page: str) -> Optional[List[Listed]]:
    """Every report of this kind, or ``None`` when the page has none, or has a newer one we don't understand."""
    found, strange = {}, 0
    for link in _WPDM_RE.finditer(page):
        url = html.unescape(link["url"])
        try:
            report = report_at(url)
        except Refused:
            slug = url.lower()
            if "budget-implementation-review" in slug and kind in slug:
                strange = max(strange, int(link["id"]))
            continue
        if report.kind == kind:
            found[report.address] = Listed(report, _number(report.address))
    if not found or strange > max(one.number for one in found.values()):
        return None
    return list(found.values())


def _came(error: BaseException) -> str:
    kind = publisher_outage.no_answer(error)
    if kind is None:
        return "turned_away" if "not a PDF" in str(error) else "not_read"
    if kind == "TurnedAway":
        return "asked_human"
    return "turned_away" if kind in ("HTTP 401", "HTTP 403", "HTTP 429") else "no_answer"


def their_list(client: Any, kind: str) -> List[Listed]:
    """From the first of its two addresses that has any. Raises ``NotGiven``."""
    came = []
    for url in LISTS[kind]:
        try:
            page = cob_cbirr.read_list_page(client, url)
        except Exception as error:
            # The class only: these lines are public.
            logger.warning("Their list of %s reports could not be read (%s)", kind, type(error).__name__)
            came.append(_came(error))
            if came[-1] in LEAVE:
                break
            continue
        if (found := on_the_page(kind, page)) is not None:
            return found
        came.append("not_read")
    raise NotGiven(came[-1] if came[-1] in LEAVE else "not_read" if "not_read" in came else came[-1])


# ── What we know of their list ───────────────────────────────────────────────

def _look_of(db: Session, kind: str) -> Optional[Any]:
    return db.execute(select(looks).where(looks.c.kind == kind)).first()


def _known(db: Session, kind: str) -> dict:
    row = _look_of(db, kind)
    return row.known if row is not None else {}


def note_look(kind: str, came: str, now: datetime) -> None:
    """``tried_at`` keeps the first try since the list could last be read, so a week of silence shows."""
    with _session() as db:
        known = _look_of(db, kind)
        if came == "looked":
            values = {"tried_at": now, "looked_at": now, "came": came}
        elif known is None:
            values = {"tried_at": now, "looked_at": None, "came": came}
        else:
            values = {"came": came, **({"tried_at": now} if known.came == "looked" else {})}
        if known is None:
            db.execute(insert(looks).values(kind=kind, known={}, **values))
        else:
            db.execute(looks.update().where(looks.c.kind == kind).values(**values))
        db.commit()


def _say_why(kind: str, came: str) -> None:
    """The list could be read, and a report on it couldn't be had."""
    with _session() as db:
        db.execute(looks.update().where(looks.c.kind == kind).values(came=came))
        db.commit()


def _remember(kind: str, address: str, served_as: Optional[str], sha256: str) -> None:
    with _session() as db:
        known = {**_known(db, kind), address: {"as": served_as, "sha256": sha256}}
        db.execute(looks.update().where(looks.c.kind == kind).values(known=known))
        db.commit()


# ── What is new ──────────────────────────────────────────────────────────────

def _rows(db: Session, kind: str) -> List[dict]:
    return [row for row in waiting._all(db, reports.c.kind == kind) if not row["from_release"]]


def _months(row: dict) -> tuple:
    return row["year"], row["part"] or None


def whats_new(db: Session, kind: str, found: Iterable[Listed], served_as) -> List[Listed]:
    """The newest upload for each months, when those are later than all we hold or the file isn't one we have.

    ``served_as(address)`` asks their site what it calls the file there, without the file.
    """
    see, rows = waiting.readers_see(db, kind), _rows(db, kind)
    known = _known(db, kind)
    held: Dict[tuple, List[dict]] = {}
    for report in see:
        held.setdefault((report["year"], report["part"]), []).append({**report, "added_by_owner": False})
    for row in rows:
        if row["state"] != "out":
            held.setdefault(_months(row), []).append(row)
    newest = max(budget_records.covers({"year": year, "part": part}) for year, part in held)
    best: Dict[tuple, Listed] = {}
    for one in found:
        if one.months not in best or one.number > best[one.months].number:
            best[one.months] = one
    new = []
    for one in sorted(best.values(), key=lambda one: one.covers, reverse=True):
        mine = held.get(one.months)
        if mine is None:
            # A later part of the same year holds all of this one.
            if one.covers > newest and not any(other.report.year == one.report.year for other in new):
                new.append(one)
            continue
        if any(report["year"] == one.report.year and budget_records.covers(report) > one.covers for report in see):
            continue  # readers see a later part of that year, so this one would show on no page
        address, before = one.report.address, known.get(one.report.address)
        if before is None and any(row["added_by_owner"] and row["theirs_seen_at"] is None for row in mine):
            new.append(one)  # is theirs the same as the one the owner added? Only the file tells
            continue
        if before is None and address in {_address(row["url"]) for row in mine}:
            same = next(row for row in mine if _address(row["url"]) == address)
            _remember(kind, address, served_as(address), same["sha256"])
            continue
        if before is None:
            if one.number > max(_number(row["url"]) for row in mine):
                new.append(one)
            continue
        called = served_as(address)
        if called is not None and before["as"] is None:
            _remember(kind, address, called, before["sha256"])
        elif called is not None and called != before["as"]:
            new.append(one)
    return new


# ── One report ───────────────────────────────────────────────────────────────

def title_of(kind: str, year: str, part: Optional[str]) -> str:
    label = budget_records.PART_LABELS[part]
    return f"{_TITLES[kind]}, {label + ' of ' if label else ''}FY {year}"


def record(reading: Reading, *, kind: str, year: str, part: Optional[str], address: str, sha256: str, size: int) -> dict:
    """The same shape as a file of a release."""
    begins, ends = dates_of(year, part or "")
    key = "_".join(filter(None, (kind, year.replace("/", "_"), part and part.replace("-", "_"))))
    return {"schema": 1, "key": key, "publisher": "Controller of Budget", "money_unit": "KES", "sha256": sha256, "url": address,
            "title": title_of(kind, year, part), "published": reading.body["printed_month"], "level": kind, "year": year, "part": part,
            "covers_from": begins, "covers_to": ends, "bytes": size, **reading.body}


def _before(kind: str) -> Optional[dict]:
    """Only the promises of the newest national report readers see. The next one may keep them."""
    if kind != "national":
        return None
    with _session() as db:
        newest = max(waiting.readers_see(db, kind), key=budget_records.covers)
    return {"sectors": [{"id": sector["id"], "promises": sector["promises"]} for sector in newest["sectors"]]}


def read_and_keep(path: Path, report: Report, *, sha256: str, size: int, added: bool) -> dict:
    """Read it, and keep what came of it for the owner. Gives back the row."""
    part = PARTS[report.part]
    reading = read_report(path, kind=report.kind, year=report.year, part=part or "", before=_before(report.kind))
    body = None
    if reading.body is not None:
        body = record(reading, kind=report.kind, year=report.year, part=part, address=report.address, sha256=sha256, size=size)
    now = _now()
    values = {
        "state": "ready" if body else "unreadable", "url": report.address, "title": title_of(report.kind, report.year, part),
        "published_on": body["published"] if body else None, "sha256": sha256, "bytes": size, "reader": reader(), "body": body,
        "checks": reading.checks, "read_at": now}
    with _session() as db:
        rows = [row for row in waiting._locked(db, report.kind) if not row["from_release"]]
        same_months = [row for row in rows if _months(row) == (report.year, part)]
        mine = next((row for row in rows if row["sha256"] == sha256), None)
        if mine is not None and mine["state"] != "unreadable":
            db.rollback()
            return mine  # somebody else read it meanwhile
        out = next((row for row in same_months if row["state"] == "out"), None)
        if mine is None and not added:
            values["differs_from"] = next((row["id"] for row in same_months if row["added_by_owner"]), None)
        if (place := mine or out) is not None:
            waiting._change(db, place["id"], **values, **({"added_by_owner": added} if mine is None else {}))
            report_id = place["id"]
        else:
            report_id = str(uuid4())
            db.execute(insert(reports).values(id=report_id, kind=report.kind, year=report.year, part=part or "", notes=[], confirmed={},
                                              added_by_owner=added, from_release=False, seen_at=now, changes=1, **values))
        # Theirs took the place of an earlier file of theirs. Nobody put that one up, or wrote anything beside it.
        for row in same_months:
            passed = (not added and row["state"] in ("ready", "unreadable") and not row["added_by_owner"]
                      and not (row["put_up_at"] or row["notes"] or row["confirmed"]))
            if row["id"] != report_id and (passed or row["state"] == "out"):
                db.execute(delete(reports).where(reports.c.id == row["id"]))
        db.commit()
        return waiting.read(db, report_id)


def _keep_as_out(one: Listed) -> None:
    """It is on their list and we don't have it yet. So the page can say so, and since when."""
    with _session() as db:
        for row in waiting._locked(db, one.report.kind):
            if row["state"] == "out" and _months(row) == one.months:
                if row["url"] != one.report.address:
                    waiting._change(db, row["id"], url=one.report.address)
                db.commit()
                return
        db.execute(insert(reports).values(
            id=str(uuid4()), kind=one.report.kind, year=one.report.year, part=one.part or "", state="out", url=one.report.address,
            title=title_of(one.report.kind, *one.months), notes=[], confirmed={}, added_by_owner=False, from_release=False,
            seen_at=_now(), changes=1))
        db.commit()


def _we_have_it(kind: str, sha256: str, months: tuple) -> bool:
    """The very same file is here. One the owner added is theirs too, then."""
    with _session() as db:
        rows = waiting._locked(db, kind)
        mine = next((row for row in rows if row["sha256"] == sha256), None)
        if mine is None and not any(report["sha256"] == sha256 for report in budget_records.released(kind)):
            db.rollback()
            return False
        if mine is not None and mine["added_by_owner"] and mine["theirs_seen_at"] is None:
            waiting._change(db, mine["id"], theirs_seen_at=_now())
        for row in rows:
            if row["state"] == "out" and _months(row) == months:
                db.execute(delete(reports).where(reports.c.id == row["id"]))
        db.commit()
        return True


@contextmanager
def _file(client: Any, settings: Any, kind: str, address: str, sha256: Optional[str]) -> Iterator[tuple]:
    """Their file, and its fingerprint. Out of our private store when we had it before, and else from their site, once."""
    if sha256 is not None:
        from services.receipt_store import configured_receipt_store

        try:
            body = configured_receipt_store(settings).read(sha256)
            if hashlib.sha256(body).hexdigest() != sha256:
                raise ValueError("another file")
        except Exception as error:
            logger.warning("Our own copy could not be used (%s)", type(error).__name__)
        else:
            with TemporaryDirectory(prefix="new-report-") as folder:
                path = Path(folder) / "report.pdf"
                path.write_bytes(body)
                yield path, sha256
            return
    try:
        pdf = cob_cbirr.download_cbirr(client, address, settings)
    except Exception as error:
        logger.warning("Their report could not be had (%s)", type(error).__name__)
        raise NotGiven(_came(error)) from None
    found = hashlib.sha256(pdf.path.read_bytes()).hexdigest()
    _remember(kind, address, pdf.fingerprint, found)
    yield pdf.path, found


def _take(client: Any, settings: Any, one: Listed) -> Optional[dict]:
    """One new report, from their list to the owner. ``None`` when we had that very file."""
    kind, address = one.report.kind, one.report.address
    with _session() as db:
        known = _known(db, kind).get(address)
        nobody_has_it = not any(_months(row) == one.months for row in _rows(db, kind)) and not any(
            (report["year"], report["part"]) == one.months for report in waiting.readers_see(db, kind))
        was_out = any(row["state"] == "out" and _months(row) == one.months for row in _rows(db, kind))
    if nobody_has_it:
        _keep_as_out(one)
    with _file(client, settings, kind, address, known["sha256"] if known and was_out else None) as (path, sha256):
        if _we_have_it(kind, sha256, one.months):
            return None
        return read_and_keep(path, one.report, sha256=sha256, size=path.stat().st_size, added=False)


def _to_read_again(kind: str) -> List[dict]:
    """Those of theirs we couldn't read, now that our reader is another one. A file the owner added waits for their press."""
    with _session() as db:
        see = waiting.readers_see(db, kind)
        return [row for row in _rows(db, kind) if row["state"] == "unreadable" and not row["added_by_owner"]
                and row["reader"] != reader() and not waiting._passed_by(row, see)]


def _again(client: Any, settings: Any, row: dict) -> dict:
    with _file(client, settings, row["kind"], row["url"], row["sha256"]) as (path, sha256):
        return read_and_keep(path, report_at(row["url"]), sha256=sha256, size=path.stat().st_size, added=row["added_by_owner"])


# ── The night's step, and what the owner asks for ────────────────────────────

@contextmanager
def _their_site() -> Iterator[tuple]:
    from .config import get_settings
    from .http_client import create_http_client

    settings = get_settings()
    with create_http_client(settings) as client:
        yield client, settings


def look_and_read() -> Dict[str, Any]:
    """Both lists, one after the other. What came of each look, and every row that was read."""
    came, read = {}, []
    with _their_site() as (client, settings):
        for kind in KINDS:
            try:
                found = their_list(client, kind)
                note_look(kind, "looked", _now())
                came[kind] = "looked"
            except NotGiven as no:
                came[kind] = no.came
                if no.came in LEAVE:
                    for left in KINDS[KINDS.index(kind):]:
                        note_look(left, no.came, _now())
                        came[left] = no.came
                    break
                note_look(kind, no.came, _now())
                found = []
            with _session() as db:
                new = whats_new(db, kind, found, lambda address: cob_cbirr.server_fingerprint(client, address)) if found else []
            jobs = [(_take, one) for one in new] + [(_again, row) for row in _to_read_again(kind)]
            for do, what in jobs:
                try:
                    if (row := do(client, settings, what)) is not None:
                        read.append(row)
                except NotGiven as no:
                    came[kind] = no.came
                    _say_why(kind, no.came)
                    if no.came in LEAVE:
                        return {"came": came, "read": read}
                except Exception as error:
                    # One report is no reason to leave out the rest. It is still on the list tomorrow.
                    logger.warning("A %s report could not be read (%s)", kind, type(error).__name__)
    return {"came": came, "read": read}


def read_file(sha256: str) -> dict:
    """The one file the owner asked us to read. Raises ``NotGiven`` or ``handed_in.CantTake``."""
    with _session() as db:
        row = next((row for kind in KINDS for row in _rows(db, kind) if row["sha256"] == sha256), None)
    if row is not None and not row["added_by_owner"]:
        with _their_site() as (client, settings):
            return _again(client, settings, row)
    report, body = handed_in.get(sha256)
    with TemporaryDirectory(prefix="new-report-") as folder:
        path = Path(folder) / "report.pdf"
        path.write_bytes(body)
        return read_and_keep(path, report, sha256=sha256, size=len(body), added=True)


def main() -> int:
    """The night's step. Always 0: the night has its figures already, and this is no reason to call it failed."""
    try:
        done = look_and_read()
        print("New reports: " + "; ".join([*(f"{kind} {came}" for kind, came in done["came"].items()),
                                           *(f"{row['kind']} {row['year']} {row['part']} {row['state']}" for row in done["read"])]))
    except Exception as error:
        print(f"New reports: stopped ({type(error).__name__}). The next night looks again.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
