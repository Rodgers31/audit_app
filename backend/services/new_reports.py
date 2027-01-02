"""New reports: what the owner looks at before readers see one, and the one press that changes every page.

A report is read at night, or after the owner adds it, and waits here as
``ready``. Putting it up and putting it back are one save each, with a line in
the history. Each asks for ``seen``, a fingerprint of what the owner looked at,
and refuses when the report, a note, an answer or what readers see has changed
since. Two presses, two tabs and two admins end in one clear state, because the
whole kind of report is locked while one of them is saved.
"""
from __future__ import annotations

import hashlib
import json
import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from uuid import uuid4

from sqlalchemy import func, insert, select, text, update
from sqlalchemy.orm import Session

from models import AdminAuditLog
from seeding.run_records import NEW_REPORTS, runs
from services import budget_records, new_report_changes as changes
from services.report_rows import NOTE_FIELDS, looks, reports, row_of, served
from utils.audit_policy import safe_audit_payload

logger = logging.getLogger(__name__)

PUBLISHER = "Controller of Budget"
NAMES = {"county": "The counties’ report", "national": "The national report"}

REASONS = {
    "no_table": "The database isn’t ready for new reports yet.",
    "changed": "The report, a note or the figures on the site changed after you opened this page. Look again before you decide.",
    "unreadable": "We couldn’t read all of this report, so it can’t go on the site.",
    "confirm_first": "Say if each figure we couldn’t check is right, or leave it out. Then you can put the report on the site.",
    "not_up": "Readers don’t see this report, so there is nothing to put back.",
    "not_waiting": "This report isn’t waiting for you any more.",
    "nothing_to_confirm": "There is no such figure to confirm in this report.",
    "no_such_figure": "This report has no such figure.",
    "page_not_there": "The report has no such page.",
    "words_first": "Write the note, and give the page of the report it comes from.",
    "already_on_site": "Readers see this report already.",
    "nothing_to_read": "We read all of this report already.",
    "file_not_here": "That file isn’t here. Add it first.",
}


class Refused(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def reason(code: str) -> dict:
    return {"code": code, "text": REASONS[code]}


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _iso(moment: Optional[datetime]) -> Optional[str]:
    return moment.isoformat(timespec="seconds").replace("+00:00", "Z") if moment else None


def part_of(row: dict) -> Optional[str]:
    return row["part"] or None


def name_of(kind: str, year: str, part: Optional[str]) -> str:
    label = budget_records.PART_LABELS[part]
    return f"{NAMES[kind]}, {label} of {year}" if label else f"{NAMES[kind]}, {year}"


def _dashed(year: str) -> str:
    return year.replace("/", "-")


# ── The rows ─────────────────────────────────────────────────────────────────

_SMALL = [column for column in reports.c if column.name not in ("body",)]


def read(db: Session, report_id: str) -> Optional[dict]:
    return row_of(db.execute(select(reports).where(reports.c.id == report_id)).first())


def _all(db: Session, *where: Any, whole: bool = False) -> List[dict]:
    found = db.execute(select(*(reports.c if whole else _SMALL)).where(*where).order_by(
        reports.c.seen_at.desc(), reports.c.id))
    return [row_of(row) for row in found]


def _change(db: Session, report_id: str, **values: Any) -> None:
    db.execute(update(reports).where(reports.c.id == report_id).values(changes=reports.c.changes + 1, **values))


def _locked(db: Session, kind: str) -> List[dict]:
    """Every row of this kind, held until the save ends. Another press waits here, and then sees what this one did.

    An empty kind has no row to hold, so the lock is on the kind itself.
    """
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(hashtext('auditgava_new_reports'), hashtext(:kind))"), {"kind": kind})
    found = db.execute(select(reports).where(reports.c.kind == kind).with_for_update().execution_options(populate_existing=True))
    return [row_of(row) for row in found]


# ── What readers see now ─────────────────────────────────────────────────────

def readers_see(db: Session, kind: str) -> List[dict]:
    """What the pages get, read from the table now and not from memory, so a press never rests on an old answer."""
    from services.report_rows import what_readers_get

    found = what_readers_get(db)
    return budget_records.together(found["up"], found["hidden"])[kind]


def _fingerprint(*parts: Any) -> str:
    return hashlib.sha256(json.dumps(parts, sort_keys=True, ensure_ascii=False, default=str).encode()).hexdigest()


def _what_they_see(seen_by_readers: List[dict]) -> list:
    return [[r["year"], r["part"], r["sha256"], _fingerprint(r)] for r in seen_by_readers]


def seen(row: dict, seen_by_readers: List[dict]) -> str:
    """Everything a decision rests on. Another reading, another note, another answer or another figure on the site changes it."""
    return _fingerprint(row["id"], row["state"], row["sha256"], _fingerprint(row["body"]), row["checks"], row["notes"] or [],
                        row["confirmed"] or {}, _what_they_see(seen_by_readers))


# ── One report ───────────────────────────────────────────────────────────────

def _link(row: dict, page: Optional[int]) -> Optional[str]:
    return f"{row['url']}#page={page}" if page else None


def _notes_by_figure(row: dict) -> Dict[tuple, dict]:
    return {(note.get("county") or note.get("office"), note["what"]): {
        "words": note["words"], "page": note["page"], "link": _link(row, note["page"])} for note in row["notes"] or []}


def _look_first(row: dict, old: Optional[dict]) -> List[dict]:
    notes = _notes_by_figure(row)
    return [{**found, "link": _link(row, found["page"]),
             "note": notes.get((found["county"] or found["office"], found["what"]))}
            for found in changes.look_first(row["body"], old)]


def _to_confirm(row: dict) -> List[dict]:
    """What a national report says in one place only: the sentence, the amounts in it, and the owner's word."""
    if row["kind"] != "national":
        return []
    body, said, found = row["body"], row["confirmed"] or {}, []
    if stages := body.get("budget_stages"):
        found.append({"what": "budget_stages", "amounts": [{"name": s["stage"], "amount": s["amount"]} for s in stages["stages"]],
                      "as_of": None, "quotes": stages["quotes"], "page": stages["page"]})
    if bills := body.get("unpaid_bills"):
        found.append({"what": "unpaid_bills", "as_of": bills["as_of"], "quotes": bills["quotes"], "page": bills["page"],
                      "amounts": [{"name": side, "amount": bills[side]} for side in ("total", "ministries", "state_companies")]})
    return [{**one, "link": _link(row, one["page"]), "answer": said.get(one["what"])} for one in found]


def _left_to_confirm(row: dict) -> int:
    return sum(one["answer"] is None for one in _to_confirm(row))


def _checks(row: dict) -> List[dict]:
    return [{**check, "link": _link(row, check.get("page"))} for check in row["checks"] or []]


def _differs(db: Session, row: dict) -> Optional[dict]:
    """Theirs came after the one the owner added, and it isn't the same."""
    if not row["differs_from"] or row["body"] is None:
        return None
    other = read(db, row["differs_from"])
    if other is None or other["body"] is None:
        return None
    return {"id": other["id"], "figures": changes.how_many_differ(row["body"], other["body"])}


def _problem(row: dict) -> Optional[dict]:
    return next((check for check in _checks(row) if not check["ok"]), None) if row["state"] == "unreadable" else None


def _head(row: dict) -> dict:
    return {"id": row["id"], "kind": row["kind"], "name": name_of(row["kind"], row["year"], part_of(row)), "publisher": PUBLISHER,
            "year": _dashed(row["year"]), "part": part_of(row), "published_on": row["published_on"], "url": row["url"],
            "state": row["state"], "seen_at": _iso(row["seen_at"]), "read_at": _iso(row["read_at"]),
            "added_by_owner": row["added_by_owner"], "theirs_is_the_same": row["added_by_owner"] and row["theirs_seen_at"] is not None,
            "put_back_at": _iso(row["put_back_at"])}


# ── Reading one now ──────────────────────────────────────────────────────────

def _last_reading(db: Session, sha256: str) -> Optional[dict]:
    """The newest run that was asked to read this file."""
    return _run_of(db.execute(select(runs).where(runs.c.source == NEW_REPORTS, runs.c.file_sha256 == sha256)
                              .order_by(runs.c.asked_at.desc(), runs.c.id).limit(1)).first())


def _run_of(found: Any) -> Optional[dict]:
    return None if found is None else {key: _utc(value) if key.endswith("_at") else value
                                       for key, value in found._mapping.items()}


def _reading(db: Session, sha256: Optional[str]) -> Optional[dict]:
    """How a reading the owner asked for is going, or how it ended. The page follows it as any other run."""
    run = _last_reading(db, sha256) if sha256 else None
    if run is None:
        return None
    from services import admin_runs

    return {"run": run["id"], "state": run["state"], "asked_at": _iso(run["asked_at"]), "why": admin_runs.describe(db, run)["reason"]}


def _is_going(reading: Optional[dict]) -> bool:
    return reading is not None and reading["state"] in ("asked", "started")


def added(db: Session) -> List[dict]:
    """What the owner added and we haven't read yet: it is being read, or that didn't work, or nobody asked."""
    from services import handed_in_reports as handed_in

    known = select(reports.c.sha256).where(reports.c.from_release.is_(False), reports.c.sha256.isnot(None))
    found = db.execute(select(handed_in.files).where(handed_in.files.c.state == "here", handed_in.files.c.sha256.not_in(known))
                       .order_by(handed_in.files.c.here_at.desc()))
    lines = []
    for file in found:
        if handed_in.wanted(file.sha256) is not None:
            continue  # a fix waits for it, and nothing else reads it
        report = handed_in.report_at(file.address)
        part = handed_in.PARTS[report.part]
        lines.append({"file": file.sha256, "kind": report.kind, "name": name_of(report.kind, report.year, part),
                      "year": _dashed(report.year), "part": part, "added_at": _iso(_utc(file.here_at)),
                      "reading": _reading(db, file.sha256)})
    return lines


def ask_to_read(db: Session, *, sha256: Optional[str], by: str) -> dict:
    """GitHub reads it, as a run. Raises ``admin_runs.Refused`` when that can't start now."""
    from services import admin_runs, handed_in_reports as handed_in

    row = row_of(db.execute(select(*_SMALL).where(reports.c.sha256 == sha256, reports.c.from_release.is_(False))).first()) \
        if sha256 else None
    if row is not None and row["state"] != "unreadable":
        raise Refused("nothing_to_read")
    if sha256 and row is None and handed_in.here(db, sha256) is None:
        raise Refused("file_not_here")
    return admin_runs.start(db, NEW_REPORTS, kind="try", of=None, file=sha256, by=by)


# ── What readers can pick ────────────────────────────────────────────────────

def held(db: Session, kind: str, seen_by_readers: List[dict]) -> List[dict]:
    """The reports of this kind readers can pick, the newest full year first."""
    up = {row["sha256"]: row for row in _all(db, reports.c.kind == kind, reports.c.state == "up")}
    found = []
    for report in seen_by_readers:
        row = up.get(report["sha256"])
        found.append({"id": row["id"] if row and not row["from_release"] else None, "year": _dashed(report["year"]),
                      "part": report["part"], "name": name_of(kind, report["year"], report["part"]),
                      "published_on": report["published"], "url": report["url"],
                      "added_by_owner": bool(row and row["added_by_owner"]),
                      "theirs_is_the_same": bool(row and row["added_by_owner"] and row["theirs_seen_at"])})
    return found


def _pages(row: dict) -> Optional[str]:
    """Were the website's pages made again since the last press? ``None`` when there was none."""
    pressed = row["put_up_at"] if row["state"] == "up" else row["put_back_at"]
    if pressed is None:
        return None
    return "refreshed" if row["pages_refreshed_at"] and row["pages_refreshed_at"] >= pressed else "late"


def describe(db: Session, row: dict, me: Optional[str] = None) -> dict:
    """One report as the page reads it. Who pressed stays in the history, apart from whether it was you."""
    now_seen = readers_see(db, row["kind"])
    up = row["state"] == "up"
    new, old = row["body"], None
    if new is not None:
        before = _before(db, row, now_seen) if up else now_seen
        old = changes.compared_with(new, before)
    return {
        **_head(row), "seen": seen(row, now_seen), "sha256": row["sha256"],
        "totals": changes.totals(new, old) if new is not None and row["state"] != "unreadable" else [],
        "compared_with": name_of(row["kind"], old["year"], old["part"]) if old else None,
        "checks": _checks(row), "look_first": _look_first(row, old) if row["state"] not in ("out", "unreadable") else [],
        "to_confirm": _to_confirm(row) if row["state"] not in ("out", "unreadable") else [],
        "left_to_confirm": _left_to_confirm(row) if row["state"] not in ("out", "unreadable") else 0,
        "promises": changes.promises(new) if new is not None and row["kind"] == "national" else None,
        "offices": changes.offices_new_or_gone(new, old) if new is not None and row["kind"] == "national"
        and row["state"] != "unreadable" else None,
        "differs": _differs(db, row), "held": held(db, row["kind"], now_seen),
        "put_up_at": _iso(row["put_up_at"]), "put_up_by_you": row["put_up_by"] == me if up and me else None,
        "pages": _pages(row), "pages_refreshed_at": _iso(row["pages_refreshed_at"]),
        "reading": _reading(db, row["sha256"]) if row["state"] == "unreadable" else None,
        "can_put_up": row["state"] == "ready" and not _left_to_confirm(row), "can_put_back": up and not row["from_release"],
    }


def _before(db: Session, row: dict, now_seen: List[dict]) -> List[dict]:
    """What readers would see without this report: the one it took the place of is there again."""
    without = [r for r in now_seen if r["sha256"] != row["sha256"]]
    if row["took_the_place_of"] and (other := read(db, row["took_the_place_of"])):
        without.append(served(other))
    return without


def counties(db: Session, row: dict, score) -> dict:
    now_seen = readers_see(db, row["kind"])
    before = _before(db, row, now_seen) if row["state"] == "up" else now_seen
    old = changes.compared_with(row["body"], before)
    lines = changes.every_county(row["body"], old, score)
    for line in lines:
        line["name"] = budget_records.county_name(line["county"])
        for cell in line["figures"].values():
            cell["link"] = _link(row, cell["page"])
    return {"id": row["id"], "name": name_of(row["kind"], row["year"], part_of(row)),
            "compared_with": name_of(row["kind"], old["year"], old["part"]) if old else None, "counties": lines}


# ── The list ─────────────────────────────────────────────────────────────────

def _passed_by(row: dict, seen_by_readers: List[dict]) -> bool:
    """Readers see a later part of the same year, or all of it, so this one would show on no page."""
    mine = (int(row["year"][:4]), budget_records.MONTHS[part_of(row)])
    return any(r["year"] == row["year"] and budget_records.covers(r) > mine for r in seen_by_readers)


def _card(db: Session, row: dict, seen_by_readers: List[dict]) -> dict:
    ready = row["state"] == "ready"
    old = changes.compared_with(row["body"], seen_by_readers) if ready else None
    return {**_head(row), "look_first": len(changes.look_first(row["body"], old)) if ready else None,
            "left_to_confirm": _left_to_confirm(row) if ready else None, "problem": _problem(row), "differs": _differs(db, row),
            "reading": _reading(db, row["sha256"]) if row["state"] == "unreadable" else None}


def _waits(row: dict) -> bool:
    """Is it the owner's turn? One they put back is still there, and they have decided about it."""
    return row["state"] in ("out", "unreadable") or row["state"] == "ready" and row["put_back_at"] is None


def how_many_wait(db: Session) -> int:
    """The one count, for the tab, Today and the morning email. Raises when it can't be read, which isn't the same as none."""
    see = {kind: readers_see(db, kind) for kind in budget_records.LEVELS}
    rows = _all(db, reports.c.state.in_(("out", "ready", "unreadable")))
    return sum(_waits(row) and not _passed_by(row, see[row["kind"]]) for row in rows)


def _next(kind: str, newest: dict) -> dict:
    """The report that comes after this one: a year has four, and each holds the ones before it."""
    after = {3: "first-6-months", 6: "first-9-months", 9: None, 12: "first-3-months"}
    began, months = budget_records.covers(newest)
    began += months == 12
    return {"kind": kind, "year": f"{began}-{(began + 1) % 100:02d}", "part": after[months]}


def _newest(seen_by_readers: List[dict], rows: List[dict]) -> dict:
    known = [*seen_by_readers, *({"year": row["year"], "part": part_of(row)} for row in rows)]
    return max(known, key=budget_records.covers)


def overview(db: Session) -> dict:
    """The New reports page. Without the table it still opens, and says so."""
    try:
        with db.begin_nested():
            rows = _all(db, reports.c.state.in_(("out", "ready", "unreadable")), whole=True)
            looked = {row.kind: row for row in db.execute(select(looks))}
    except Exception as error:
        logger.warning("The new reports could not be read: %s", type(error).__name__)
        see = {kind: budget_records.reports(kind) for kind in budget_records.LEVELS}
        return {"why_not": reason("no_table"), "count": None, "waiting": [], "out": [], "added": [], "looked": {kind: None for kind in see}, "next": [],
                "on_site": {kind: [] for kind in see}}
    see = {kind: readers_see(db, kind) for kind in budget_records.LEVELS}
    rows = [row for row in rows if not _passed_by(row, see[row["kind"]])]
    return {
        "why_not": None,
        "count": sum(map(_waits, rows)),
        "waiting": [_card(db, row, see[row["kind"]]) for row in rows if row["state"] != "out"],
        "out": [{**_head(row), "came": looked[row["kind"]].came if row["kind"] in looked else None}
                for row in rows if row["state"] == "out"],
        "added": added(db),
        "looked": {kind: {"at": _iso(_utc(looked[kind].looked_at)), "came": looked[kind].came} if kind in looked else None
                   for kind in budget_records.LEVELS},
        "next": [_next(kind, _newest(see[kind], [row for row in rows if row["kind"] == kind])) for kind in budget_records.LEVELS],
        "on_site": {kind: held(db, kind, see[kind]) for kind in budget_records.LEVELS},
    }


def _utc(moment: Optional[datetime]) -> Optional[datetime]:
    if moment is None:
        return None
    return moment.replace(tzinfo=timezone.utc) if moment.tzinfo is None else moment.astimezone(timezone.utc)


# ── What the owner does ──────────────────────────────────────────────────────

def _note_in_history(db: Session, actor: Any, action: str, row: dict, **more: Any) -> None:
    """In the same save as what it tells, so the history never says something that didn't happen, or the other way round."""
    payload = {"kind": row["kind"], "year": row["year"], "part": row["part"], "sha256": row["sha256"], **more}
    db.add(AdminAuditLog(actor_id=actor.id, actor_email=actor.email, action=action, target_type="report", target_id=row["id"],
                         payload=safe_audit_payload(action, payload)))


def _mine(rows: List[dict], report_id: str) -> dict:
    found = next((row for row in rows if row["id"] == report_id), None)
    if found is None:
        raise LookupError(report_id)
    return found


def _kind_of(db: Session, report_id: str) -> str:
    kind = db.scalar(select(reports.c.kind).where(reports.c.id == report_id))
    db.rollback()
    if kind is None:
        raise LookupError(report_id)
    return kind


def _keep_the_release_copy(db: Session, row: dict, rows: List[dict], now: datetime) -> Optional[str]:
    """This report takes the place of a file in the release. Keep that file here, because the next release may not carry it."""
    file = next((r for r in budget_records.released(row["kind"]) if (r["year"], r["part"]) == (row["year"], part_of(row))), None)
    hidden = {(r["kind"], r["sha256"]) for r in rows if r["put_back_at"]}
    if file is None or file["sha256"] == row["sha256"] or (row["kind"], file["sha256"]) in hidden:
        return None
    copy = next((r for r in rows if r["from_release"] and r["sha256"] == file["sha256"] and r["part"] == row["part"]), None)
    if copy is not None:
        _change(db, copy["id"], body=file, state="replaced")
        return copy["id"]
    copy_id = str(uuid4())
    db.execute(insert(reports).values(
        id=copy_id, kind=row["kind"], year=row["year"], part=row["part"], state="replaced", url=file["url"], title=file["title"],
        published_on=file["published"], sha256=file["sha256"], bytes=file["bytes"], body=file, added_by_owner=False,
        from_release=True, seen_at=now, read_at=now, changes=1))
    return copy_id


def put_up(db: Session, report_id: str, given: str, *, actor: Any) -> bool:
    """Readers see it from now on. ``False`` when this very press was saved already."""
    now, rows = now_utc(), _locked(db, _kind_of(db, report_id))
    row = _mine(rows, report_id)
    if row["state"] == "up" and row["put_up_seen"] == given:
        db.rollback()
        return False
    if row["state"] == "unreadable":
        db.rollback()
        raise Refused("unreadable")
    if row["state"] != "ready" or seen(row, readers_see(db, row["kind"])) != given:
        db.rollback()
        raise Refused("changed")
    if _left_to_confirm(row):
        db.rollback()
        raise Refused("confirm_first")
    was_up = next((r for r in rows if r["state"] == "up" and (r["year"], r["part"]) == (row["year"], row["part"])), None)
    if was_up is not None:
        _change(db, was_up["id"], state="replaced")
        before = was_up["id"]
    else:
        before = _keep_the_release_copy(db, row, rows, now)
    _change(db, row["id"], state="up", put_up_at=now, put_up_by=actor.id, put_up_seen=given, took_the_place_of=before,
            put_back_at=None, pages_refreshed_at=None)
    _note_in_history(db, actor, "reports.put_up", row)
    db.commit()
    return True


def put_back(db: Session, report_id: str, given: str, *, actor: Any) -> bool:
    """Every page shows what it showed before this report. ``False`` when that was done already."""
    now, rows = now_utc(), _locked(db, _kind_of(db, report_id))
    row = _mine(rows, report_id)
    if row["state"] == "ready" and row["put_back_at"] and row["put_up_seen"] == given:
        db.rollback()
        return False
    if row["state"] != "up" or row["from_release"]:
        db.rollback()
        raise Refused("not_up")
    if seen(row, readers_see(db, row["kind"])) != given:
        db.rollback()
        raise Refused("changed")
    _change(db, row["id"], state="ready", put_back_at=now, put_up_seen=given, pages_refreshed_at=None)
    before = next((r for r in rows if r["id"] == row["took_the_place_of"]), None)
    if before is not None:
        db.flush()
        _change(db, before["id"], state="up", put_up_at=before["put_up_at"] or now, put_up_by=before["put_up_by"] or actor.id,
                put_back_at=None)
    _note_in_history(db, actor, "reports.put_back", row)
    db.commit()
    return True


def _still_waiting(db: Session, report_id: str) -> dict:
    row = _mine(_locked(db, _kind_of(db, report_id)), report_id)
    if row["state"] != "ready":
        db.rollback()
        raise Refused("not_waiting")
    return row


def save_note(db: Session, report_id: str, *, county: Optional[str], office: Optional[str], what: str, words: str,
              page: Optional[int], actor: Any) -> None:
    """One note beside one figure. Empty words take it off."""
    row = _still_waiting(db, report_id)
    place, words = county or office, " ".join(words.split())
    known = (what in NOTE_FIELDS and county in row["body"]["tables"]["budget"]["rows"] if row["kind"] == "county"
             else what in ("given", "spent") and any(o["name"] == office for o in changes.offices_of(row["body"]).values()))
    if not known or bool(county) == bool(office):
        db.rollback()
        raise Refused("no_such_figure")
    if words and not page:
        db.rollback()
        raise Refused("words_first")
    if words and page > (row["body"].get("page_count") or page):
        db.rollback()
        raise Refused("page_not_there")
    # An office has room for one note on its page, whichever of its figures it is about.
    notes = [n for n in row["notes"] or [] if (n.get("county") or n.get("office")) != place or county and n["what"] != what]
    if words:
        notes.append({**({"county": county} if county else {"office": office}), "what": what, "words": words, "page": page})
    _change(db, row["id"], notes=notes)
    _note_in_history(db, actor, "reports.note_saved" if words else "reports.note_taken_off", row)
    db.commit()


def confirm(db: Session, report_id: str, *, what: str, answer: Optional[str], actor: Any) -> None:
    """The owner's word on a figure that stands in one place only. ``None`` takes it back."""
    row = _still_waiting(db, report_id)
    if what not in {one["what"] for one in _to_confirm(row)}:
        db.rollback()
        raise Refused("nothing_to_confirm")
    said = {**(row["confirmed"] or {}), what: answer}
    _change(db, row["id"], confirmed={key: value for key, value in said.items() if value})
    _note_in_history(db, actor, "reports.confirmed", row, what=what, answer=answer or "")
    db.commit()


def pages_were_refreshed(db: Session, report_id: str, *, asked_at: datetime) -> None:
    """Only for the press it was asked for: a later press needs its own."""
    db.execute(update(reports).where(
        reports.c.id == report_id,
        func.coalesce(reports.c.put_back_at, reports.c.put_up_at) <= asked_at).values(pages_refreshed_at=now_utc()))
    db.commit()


# ── After the save ───────────────────────────────────────────────────────────

def clear_kept_answers() -> bool:
    """Every answer this server keeps in memory. Ours is told first, so it changes even if the rest can't be cleared."""
    from cache.invalidation import InvalidationError, invalidate_all

    budget_records.changed()
    try:
        invalidate_all()
    except InvalidationError as error:
        logger.error("The kept answers could not be cleared after a report went up or back: %s", error.reason)
        return False
    return True


# ── The money scores ─────────────────────────────────────────────────────────

def money_scores(db: Session):
    """Works out a county's money score from any report, by the site's own rule and the auditor's verdict of today."""
    from main import _audit_is_display_grade, county_financial_health
    from models import Entity, EntityType
    from services.county_financial_health import county_audit_signals, scored_audit

    names = {entity_id: name for entity_id, name in db.query(Entity.id, Entity.canonical_name).filter(Entity.type == EntityType.COUNTY)}
    signals = county_audit_signals(db, list(names), display_grade=_audit_is_display_grade)
    verdicts = {budget_records.county_slug(name): scored_audit(signals[entity_id], name)["status"] for entity_id, name in names.items()}

    def score(report: Optional[dict], slug: str) -> dict:
        if report is None:
            return {"value": None, "absent": "not_on_site"}
        if report["part"] is not None:
            return {"value": None, "absent": "needs_a_full_year"}
        inputs = budget_records.money_score_inputs(report, slug)
        found = county_financial_health(audit_status=verdicts.get(slug), **inputs["figures"]) if inputs else None
        return {"value": found["score"], "absent": None} if found else {"value": None, "absent": "left_out"}
    return score
