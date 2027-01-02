"""One source, or the whole load, read when the owner asks: started on GitHub, followed, and kept.

GitHub's own load does the reading, on the release that is live and approved.
This module only asks for it, with a key that can do nothing else, and looks
what became of it. It never says "started" before GitHub does.

Our row is written before GitHub is asked. GitHub's load looks that row up
before it reads anything, so a run we gave up can't begin later.
"""
from __future__ import annotations

import logging
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Optional
from uuid import uuid4

import httpx
from sqlalchemy.orm import Session

from models import IngestionJob
from seeding.admin_run import CANT_TELL, held
from seeding.night_switches import FEWEST
from seeding.old_figures import fingerprint
from seeding.run_records import (
    NEW_REPORTS, WHOLE_LOAD, WHOLE_LOAD_TAKES, add_run, add_switch, change_run, last_change, last_run, off_at, open_run, read_run, read_switches,
)
from seeding.source_plan import ADMIN_SOURCES
from services import handed_in_reports
from services.github_runs import (
    API, LOAD_WORKFLOW, RELEASE_TAG, REPO, Unreadable, github_runs, parse_time, refresh_outcome,
)
from services.night_reasons import REASONS as NIGHT_REASONS, judge
from services.nights import (
    NIGHT_SOURCES, _is_night_record, _iso, _source, _status, _switched_off, _utc, all_jobs, due_at, last_due, read_night,
    switch_changes, without_whole_loads,
)

logger = logging.getLogger(__name__)

#: The only key that can start anything: this repository's runs, and nothing else of it.
KEY = "GITHUB_RUN_TOKEN"
#: The part of the load that reads the source, by the name the workflow gives it.
READING_JOB = "Seed Data Domains"
NEW_REPORTS_JOB = "Read New Reports"
#: GitHub shows a run by this name. A run whose answer got lost is found again by it. The workflow writes it.
RUN_NAME = "Asked for on the admin page: "
STARTS_WITHIN = timedelta(minutes=2)
#: Nothing starts this long before the night, so the night never waits for us.
NIGHT_COMES_FIRST = timedelta(minutes=45)
LOAD_WITHIN = timedelta(hours=1)
#: GitHub stops a load long before this. After it, a run we can't ask about is over.
LONGEST = timedelta(hours=3)
USUAL_FROM = timedelta(days=30)

REASONS = {
    **NIGHT_REASONS,
    "no_key": "The server has no key for GitHub yet.",
    "try_first": "Try it first, then you can load it.",
    "try_too_old": "That try is more than an hour old. Try it again first.",
    "nothing_to_load": "Nothing would change, so there is nothing to load.",
    "cant_tell_changes": "We can’t tell what would change, so it can’t be loaded on its own. It loads with all the others.",
    "nothing_to_put_back": "There is no load from here that can be put back.",
    "changed_since": "The figures have changed again since that load, so the old ones can’t be put back.",
    "cant_compare": "We can’t tell right now if the figures are still the ones from that load.",
    "old_not_kept": "We couldn’t keep the old figures, so nothing was loaded.",
    "no_try": "The whole load can’t be tried first, and it takes no file.",
    "busy": "Another load is still going.",
    "night_soon": "Tonight’s load starts soon, and this would delay it. Try again after it.",
    "night_running": "The nightly load is running. Try again after it.",
    "not_approved": "The live version isn’t approved for loading yet.",
    "github_unreadable": "We couldn’t reach GitHub.",
    "key_refused": "GitHub refused our key.",
    "file_not_ready": "We can’t read that file yet.",
    "report_changed": "The report changed after you tried it, so nothing was loaded. Try it again first.",
    "stopped_on_github": "It was stopped on GitHub.",
    "our_checks": "Our own checks stopped it before anything was read.",
    "last_ones": "The night has to read at least two sources.",
    "not_read": NIGHT_REASONS["unknown"],
    **handed_in_reports.REASONS,
}

#: What the load keeps as a code, as the page says it.
CANT_TELL_TEXT = {
    "plan_only": "A try of this source only makes a plan, so we can’t tell what would change. It loads with all the others.",
    "not_compared": "The source was read, but we couldn’t compare it with what we have.",
}


class Refused(Exception):
    """It can't start now. ``code`` is one of ``REASONS``."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def reason(code: str) -> dict:
    return {"code": code, "text": REASONS[code]}


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


# ── GitHub, with the key ─────────────────────────────────────────────────────

def _send(method: str, path: str, body: Optional[dict] = None) -> tuple[int, Any]:
    """One call. The status and the answer, or ``Unreadable``. None of GitHub's words are passed on."""
    key = os.getenv(KEY, "").strip()
    if not key:
        raise Unreadable("no key")
    try:
        answer = httpx.request(method, f"{API}{path}", json=body, timeout=10, follow_redirects=False, headers={
            "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "admin-run", "Authorization": f"Bearer {key}"})
        return answer.status_code, answer.json() if answer.content else None
    except (httpx.HTTPError, ValueError) as error:
        raise Unreadable(type(error).__name__) from None


#: A test puts a made-up GitHub here.
send: Callable[..., tuple[int, Any]] = _send


def _get(path: str) -> Any:
    status, body = send("GET", path)
    if status in (401, 403):
        raise Refused("key_refused")
    if status != 200:
        raise Unreadable(f"HTTP {status}")
    return body


def _runs_listed() -> list[dict]:
    body = _get(f"/actions/workflows/{LOAD_WORKFLOW}/runs?per_page=30")
    rows = body.get("workflow_runs") if isinstance(body, dict) else None
    if not isinstance(rows, list):
        raise Unreadable("workflow_runs")
    return [row for row in rows if isinstance(row, dict) and type(row.get("id")) is int]


def _live_release() -> str:
    """The version this server runs, when it is approved for loading."""
    sha = os.getenv("RENDER_GIT_COMMIT", "").strip()
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise Refused("not_approved")
    name = f"tags/{RELEASE_TAG}{sha}"
    status, body = send("GET", f"/git/ref/{name}")
    if status == 404:
        raise Refused("not_approved")
    if status in (401, 403):
        raise Refused("key_refused")
    if status != 200 or not isinstance(body, dict):
        raise Unreadable(f"HTTP {status}")
    found = body.get("object") or {}
    if body.get("ref") != f"refs/{name}" or found.get("type") != "commit" or found.get("sha") != sha:
        raise Refused("not_approved")
    return sha


# ── May it start ─────────────────────────────────────────────────────────────

def _keep_clear_of_the_night(db: Session, source: str, now: datetime) -> None:
    night = last_due(now)
    if due_at(night + timedelta(days=1)) - now <= (WHOLE_LOAD_TAKES if source == WHOLE_LOAD else NIGHT_COMES_FIRST):
        raise Refused("night_soon")
    if now < due_at(night) + LONGEST:
        last = read_night(db, night, now=now)
        if last is not None and last["state"] in ("due", "running"):
            raise Refused("night_running")


def _may_be_loaded(tried: Optional[dict], source: str, file: Optional[str], now: datetime) -> None:
    if (tried is None or tried["source"] != source or tried["kind"] != "try" or tried["state"] != "finished"
            or tried["file_sha256"] != file):
        raise Refused("try_first")
    if source in CANT_TELL or tried["changes_sha256"] is None:
        raise Refused("cant_tell_changes")
    if now > tried["finished_at"] + LOAD_WITHIN:
        raise Refused("try_too_old")
    if not (tried["result"] or {}).get("would_change"):
        raise Refused("nothing_to_load")


def held_now(db: Session, source: str) -> str:
    """A fingerprint of every figure we hold of this source."""
    return fingerprint(held(source, db))


def _to_put_back(db: Session, source: str) -> Optional[dict]:
    """The newest load from here, unless it was put back already or kept nothing."""
    newest = last_change(db, source)
    return newest if newest and newest["kind"] == "load" and newest["kept"] and newest["over_at"] else None


def _in_the_way_back(db: Session, load: dict, now: datetime) -> Optional[str]:
    """The load on GitHub looks at all of this once more before it changes anything."""
    source = load["source"]
    try:
        with db.begin_nested():
            if held_now(db, source) != load["kept"]["figures"]:
                return "changed_since"
    except Exception as error:
        logger.warning("The figures could not be compared: %s", type(error).__name__)
        return "cant_compare"
    if source in NIGHT_SOURCES:
        nightly = _nightly(db, source, now)
        if nightly is None:
            return "cant_compare"
        if not nightly["can_switch"]:
            return "last_ones"
    return None


def file_is_ready(db: Session, source: str, sha256: str) -> bool:
    """Is this handed-in file checked and ready to be read for this source? If so, GitHub's load is lent a link to it.

    A new report we downloaded ourselves has no link: GitHub asks its publisher again.
    """
    if source == NEW_REPORTS and handed_in_reports.here(db, sha256) is None:
        return True
    return handed_in_reports.lend(db, source, sha256)


def start(db: Session, source: str, *, kind: str, of: Optional[str], file: Optional[str], by: str,
          now: Optional[datetime] = None) -> dict:
    """Ask GitHub for it. What comes back is ``asked``, or ``not_started`` when GitHub said no at once."""
    now = now or utc_now()
    if not os.getenv(KEY, "").strip():
        raise Refused("no_key")
    if source == WHOLE_LOAD and (kind != "load" or of is not None or file is not None):
        raise Refused("no_try")
    if file is not None and not file_is_ready(db, source, file):
        raise Refused("file_not_ready")
    follows = None
    if kind == "put_back":
        follows = _to_put_back(db, source)
        if follows is None or follows["id"] != of:
            raise Refused("nothing_to_put_back")
        if (code := _in_the_way_back(db, follows, now)) is not None:
            raise Refused(code)
    elif kind == "load" and source != WHOLE_LOAD:
        follows = read_run(db, of) if of else None
        _may_be_loaded(follows, source, file, now)
    if (going := open_run(db)) is not None and follow(db, going, now=now)["over_at"] is None:
        raise Refused("busy")
    _keep_clear_of_the_night(db, source, now)
    try:
        sha = _live_release()
        if kind == "load" and follows and follows["release_sha"] != sha:
            raise Refused("try_first")  # another version may read it differently
        if any(row.get("status") != "completed" for row in _runs_listed()):
            raise Refused("busy")
    except Unreadable:
        raise Refused("github_unreadable") from None
    run_id = str(uuid4())
    if not add_run(db, id=run_id, source=source, kind=kind, of_run=of if follows else None, file_sha256=file,
                   asked_by=by, asked_at=now, release_sha=sha):
        raise Refused("busy")  # two clicks at once: the other one was first
    try:
        status, body = send("POST", f"/actions/workflows/{LOAD_WORKFLOW}/dispatches", {
            "ref": RELEASE_TAG + sha, "return_run_details": True,
            "inputs": {"domain": source, "dry_run": str(kind == "try").lower(), "run_validation": str(kind != "try").lower(),
                       "admin_run": run_id}})
    except Unreadable as error:
        # It may have been taken all the same. ``follow`` looks for it, and gives it up after two minutes.
        logger.warning("GitHub's answer to a run we asked for got lost: %s", error)
        return read_run(db, run_id)
    if status >= 500:
        return read_run(db, run_id)
    if status not in (200, 204):
        code = "key_refused" if status in (401, 403) else "not_approved" if status in (404, 422) else "github_no_start"
        _give_up(db, run_id, code, now)
        return read_run(db, run_id)
    github_run = body.get("workflow_run_id") if isinstance(body, dict) else None
    if type(github_run) is int and github_run > 0:
        change_run(db, run_id, github_run_id=github_run)
    return read_run(db, run_id)


# ── What became of it ────────────────────────────────────────────────────────

def _give_up(db: Session, run_id: str, code: str, now: datetime) -> bool:
    """Only while nothing has begun. GitHub's load finds it given up and reads nothing."""
    return change_run(db, run_id, only_from=("asked",), state="not_started", reason={"code": code}, over_at=now)


def _looked_up(run: dict) -> Optional[dict]:
    """GitHub's own record of our run. ``None`` when it has none."""
    if run["github_run_id"]:
        status, body = send("GET", f"/actions/runs/{run['github_run_id']}")
        if status == 404:
            return None
        if status != 200 or not isinstance(body, dict):
            raise Unreadable(f"HTTP {status}")
    else:
        body = next((row for row in _runs_listed() if row.get("display_title") == RUN_NAME + run["id"]), None)
        if body is None:
            return None
    if body.get("head_sha") != run["release_sha"] or body.get("event") != "workflow_dispatch":
        raise Unreadable("another run")
    return body


def _jobs(github_run: int) -> list[dict]:
    body = _get(f"/actions/runs/{github_run}/jobs?per_page=100")
    jobs = body.get("jobs") if isinstance(body, dict) else None
    if not isinstance(jobs, list):
        raise Unreadable("jobs")
    return [job for job in jobs if isinstance(job, dict)]


def _why_nothing_was_read(jobs: list[dict], conclusion: Any, source: str) -> str:
    """GitHub ended it, and our load never said what it read."""
    for job in jobs:
        if job.get("conclusion") == "failure" and not job.get("steps") and type(job.get("id")) is int:
            notes = _get(f"/check-runs/{job['id']}/annotations")
            if any("account is locked due to a billing issue" in str(note.get("message"))
                   for note in notes if isinstance(note, dict)):
                return "github_billing_lock"
    if conclusion == "cancelled":
        return "stopped_on_github"
    reading = next((job for job in jobs if job.get("name") == (NEW_REPORTS_JOB if source == NEW_REPORTS else READING_JOB)), {})
    if reading.get("conclusion") in (None, "skipped") and any(job.get("conclusion") == "failure" for job in jobs):
        return "our_checks"
    return "github_no_start" if not any(job.get("steps") for job in jobs) else "not_read"


def _ended(db: Session, run: dict, found: dict, now: datetime) -> None:
    """GitHub is done with it. What the load wrote itself stands."""
    jobs = _jobs(found["id"])
    if run["state"] in ("asked", "started"):
        code = _why_nothing_was_read(jobs, found.get("conclusion"), run["source"])
        if _give_up(db, run["id"], code, now):
            return
        change_run(db, run["id"], only_from=("started",), state="failed", finished_at=now, reason={"code": code})
    change_run(db, run["id"], over_at=now, pages_refreshed=refresh_outcome(jobs) if run["kind"] != "try" else None)


def follow(db: Session, run: dict, *, now: Optional[datetime] = None) -> dict:
    """Bring our row up to date with GitHub's. A run that is over isn't asked about again."""
    now = now or utc_now()
    if run["over_at"] is not None:
        return run
    found, unreadable = None, False
    try:
        found = _looked_up(run)
        if found is not None and not run["github_run_id"]:
            change_run(db, run["id"], github_run_id=found["id"])
        if found is not None and found.get("status") == "completed":
            _ended(db, read_run(db, run["id"]), found, now)
    except (Unreadable, Refused):
        unreadable = True  # the next look may do better
    if found is not None:
        if found.get("status") == "in_progress" and run["state"] == "asked":
            change_run(db, run["id"], only_from=("asked",), state="started",
                       started_at=parse_time(found.get("run_started_at")) or now)
        run = read_run(db, run["id"])
    if run["over_at"] is not None:
        return run
    waited = now - run["asked_at"]
    if run["state"] == "asked" and waited > STARTS_WITHIN:
        code = "github_unreadable" if unreadable else "busy" if found and found.get("status") == "pending" else "github_no_start"
        if _give_up(db, run["id"], code, now) and run["github_run_id"]:
            try:
                send("POST", f"/actions/runs/{run['github_run_id']}/cancel")
            except Unreadable:
                pass  # it is refused at our database either way
    elif run["state"] != "asked" and waited > LONGEST:
        change_run(db, run["id"], only_from=("started",), state="failed", reason={"code": "not_read"}, finished_at=now)
        change_run(db, run["id"], over_at=now)
    return read_run(db, run["id"])


# ── What the page reads ──────────────────────────────────────────────────────

def _why(db: Session, run: dict) -> Optional[dict]:
    if run["reason"]:
        code = run["reason"].get("code")
        return reason(code if code in REASONS else "not_read")
    if run["state"] != "failed":
        return None
    job = db.get(IngestionJob, run["job_id"]) if run["job_id"] else None
    if job is None:
        return reason("not_read")
    minutes = (job.finished_at - job.started_at).total_seconds() / 60 if job.finished_at and job.started_at else None
    _, why = judge(run["source"], status="failed" if _status(job) == "completed" else _status(job), errors=job.errors,
                   meta=job.meta, minutes=minutes)
    return why or reason("not_read")


def _source_by_source(db: Session, run: dict) -> dict:
    """What came of each source in a whole load, from the records the load keeps as it goes."""
    since = run["started_at"] or run["asked_at"]
    until = min(run["finished_at"] or run["asked_at"] + WHOLE_LOAD_TAKES, run["asked_at"] + WHOLE_LOAD_TAKES)
    jobs = all_jobs(db, run["asked_at"], until + timedelta(seconds=1))
    first: dict[str, Any] = {}
    for job in jobs:
        # A restart of the server leaves a record of its own. One being read now has no plan on it yet.
        if _is_night_record(job, frozenset(NIGHT_SOURCES)) or _status(job) == "running":
            first.setdefault(job.domain, job)
    over = run["state"] in ("finished", "failed", "not_started")
    off = off_at(switch_changes(db), since) - set(first)
    sources = [_switched_off(name) if name in off else _source(name, first.get(name), over=over) for name in NIGHT_SOURCES]
    sources.sort(key=lambda row: (row["started_at"] is None, row["started_at"] or "", row["source"]))
    return {"sources": sources, "sources_total": sum(row["state"] != "switched_off" for row in sources),
            "sources_loaded": sum(row["state"] == "loaded" for row in sources)}


def describe(db: Session, run: dict) -> dict:
    """A run as the page reads it. Who asked for it stays in the history."""
    result = run["result"]
    if result and result.get("cant_tell"):
        result = {**result, "cant_tell": CANT_TELL_TEXT.get(result["cant_tell"], CANT_TELL_TEXT["not_compared"])}
    may_load = (run["kind"] == "try" and run["state"] == "finished" and run["changes_sha256"] is not None
                and bool((result or {}).get("would_change")))
    return {
        "id": run["id"], "source": run["source"], "kind": run["kind"], "of": run["of_run"], "file": run["file_sha256"],
        "state": run["state"], "asked_at": _iso(run["asked_at"]), "started_at": _iso(run["started_at"]),
        "finished_at": _iso(run["finished_at"]), "over": run["over_at"] is not None, "reason": _why(db, run),
        "record_url": f"https://github.com/{REPO}/actions/runs/{run['github_run_id']}" if run["github_run_id"] else None,
        "pages_refreshed": run["pages_refreshed"],
        "load_until": _iso(run["finished_at"] + LOAD_WITHIN) if may_load else None, "result": result,
        **(_source_by_source(db, run) if run["source"] == WHOLE_LOAD else {}),
    }


def one_run(db: Session, run_id: str) -> Optional[dict]:
    run = read_run(db, run_id)
    return describe(db, follow(db, run)) if run else None


def _usual_minutes(db: Session, source: str, now: datetime) -> Optional[dict]:
    """From asking GitHub to having read it, as the last nights took: GitHub's getting ready, and this source's own read.

    ``None`` when GitHub's record of those nights isn't known. The read alone would promise too little.
    """
    if source == WHOLE_LOAD:
        took = [(run.ended_at - run.created_at).total_seconds() / 60 for run in github_runs.snapshot().runs
                if run.ended_at and run.checks in ("passed", "failed")]  # without the checks, it stopped early
        return {"from": max(1, round(min(took))), "to": max(1, round(max(took)))} if took else None
    rows = (db.query(IngestionJob.domain, IngestionJob.status, IngestionJob.started_at, IngestionJob.finished_at, IngestionJob.meta)
            .filter(IngestionJob.domain.in_(NIGHT_SOURCES), IngestionJob.dry_run.is_(False), IngestionJob.finished_at.isnot(None),
                    IngestionJob.started_at >= (now - USUAL_FROM).replace(tzinfo=None)).order_by(IngestionJob.started_at).all())
    rows = without_whole_loads(db, rows, now - USUAL_FROM, now)
    began, took = {}, []
    asked = {last_due(run.created_at): run.created_at for run in github_runs.snapshot().runs}
    for row in rows:
        if not _is_night_record(row, frozenset(NIGHT_SOURCES)):
            continue
        night = last_due(_utc(row.started_at))
        began.setdefault(night, _utc(row.started_at))
        if row.domain == source and _status(row) == "completed" and night in asked and asked[night] < began[night]:
            took.append((began[night] - asked[night] + row.finished_at - row.started_at).total_seconds() / 60)
    return {"from": max(1, round(min(took))), "to": max(1, round(max(took)))} if took else None


def _switches(db: Session) -> Optional[list[dict]]:
    """``None`` when they can't be read, which isn't the same as none."""
    try:
        with db.begin_nested():
            return read_switches(db)
    except Exception as error:
        logger.warning("The night switches could not be read: %s", type(error).__name__)
        return None


def _nightly(db: Session, source: str, now: datetime) -> Optional[dict]:
    if source not in NIGHT_SOURCES or (changes := _switches(db)) is None:
        return None
    off = off_at(changes, now) & set(NIGHT_SOURCES)
    newest = max((change["changed_at"] for change in changes if change["source"] == source), default=None)
    return {"on": source not in off, "changed_at": _iso(newest),
            "can_switch": source in off or len(NIGHT_SOURCES) - len(off) > FEWEST}


def _sources_on(db: Session, now: datetime) -> Optional[dict]:
    """How many the whole load would read. ``None`` when the switches can't be read."""
    changes = _switches(db)
    if changes is None:
        return None
    return {"on": len(NIGHT_SOURCES) - len(off_at(changes, now) & set(NIGHT_SOURCES)), "of": len(NIGHT_SOURCES)}


def place(db: Session, source: str, *, now: Optional[datetime] = None) -> dict:
    """What the page needs before it draws a button. It never fails because GitHub did."""
    now = now or utc_now()
    can_run, why, going, last, back = bool(os.getenv(KEY, "").strip()), None, None, None, None
    try:
        with db.begin_nested():
            found = open_run(db)
    except Exception as error:  # a database from before this page
        logger.warning("The runs could not be read: %s", type(error).__name__)
        can_run = False
    else:
        if found is not None and (found := follow(db, found, now=now))["over_at"] is None:
            going = found
        last = last_run(db, source)
        if (load := _to_put_back(db, source)) is not None:
            code = _in_the_way_back(db, load, now)
            back = {"run": load["id"], "loaded_at": _iso(load["finished_at"]), "figures": load["result"]["would_change"],
                    "why_not": reason(code) if code else None}
    if can_run:
        if going is not None:
            why = reason("busy")
        else:
            try:
                _keep_clear_of_the_night(db, source, now)
            except Refused as refused:
                why = reason(refused.code)
    mine = going if going and going["source"] == source else None
    return {
        "source": source, "can_run": can_run, "can_load": source not in CANT_TELL,
        "sources": _sources_on(db, now) if source == WHOLE_LOAD else None, "why_not": why if mine is None else None,
        "usual_minutes": _usual_minutes(db, source, now),
        "next_night_at": _iso(due_at(last_due(now) + timedelta(days=1))), "nightly": _nightly(db, source, now),
        "open": describe(db, mine) if mine else None, "last": describe(db, last) if last else None, "back": back,
    }


def switch_nightly(db: Session, source: str, on: bool, *, by: str, now: Optional[datetime] = None) -> tuple[dict, bool]:
    """Read it every night, or stop. Says too if that changed anything."""
    now = now or utc_now()
    was = _nightly(db, source, now)
    if was is None:
        raise Refused("not_read")
    if was["on"] == on:
        return was, False
    if not was["can_switch"]:
        raise Refused("last_ones")
    add_switch(db, source, on, by=by, at=now)
    return _nightly(db, source, utc_now()), True


__all__ = ["ADMIN_SOURCES", "REASONS", "Refused", "WHOLE_LOAD", "file_is_ready", "one_run", "place", "reason", "start", "switch_nightly"]
