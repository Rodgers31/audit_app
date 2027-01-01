"""What GitHub's public record says about the nightly load. Read-only.

Our own database has a row for each source, but not for the run itself: whether
GitHub started it, whether its checks passed, whether it refreshed the pages.

GitHub allows 60 calls an hour without a login, counted by internet address, and
our server shares its address with strangers. So some calls will fail, and:

* nobody waits for it: ``snapshot`` answers from memory, and ``refresh_soon``
  asks in the background, once for everybody;
* the newest run is asked about at most every ten minutes;
* what was read once is kept, whatever fails later, and a finished run isn't read again;
* the last few calls of the hour are left alone;
* ``GITHUB_READ_TOKEN``, if the server has it, is sent along. Any login raises the
  limit, so it needs no permission at all. Without it everything works the same.

Nothing here raises to a caller, and none of GitHub's own words are passed on.
"""
from __future__ import annotations

import json
import logging
import os
import tempfile
import threading
from dataclasses import asdict, dataclass, replace
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Optional

import httpx

logger = logging.getLogger(__name__)

REPO = "Rodgers31/audit_app"
API = f"https://api.github.com/repos/{REPO}"
ASK_AGAIN = timedelta(minutes=10)
CALLS_TO_LEAVE = 10

LOAD_WORKFLOW = "seed.yml"
START_WORKFLOW = "ingestion-schedule.yml"
RELEASE_TAG = "ingestion-release-"
CHECKS_STEP = "Run the nightly checks"
CHECKS_VERDICT_STEP = "Fail when a nightly check found a problem"
REFRESH_JOB = "Refresh API Cache and Pages"
CHECKS_FOLDER = "backend/seeding/nightly_checks"


class Unreadable(Exception):
    """GitHub did not give a usable answer."""


def parse_time(value: Any) -> Optional[datetime]:
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed.astimezone(timezone.utc) if parsed.tzinfo else None


def _kept_time(value: Any) -> datetime:
    found = parse_time(value)
    if found is None:
        raise ValueError("time")
    return found


def _public_get(path: str) -> tuple[Any, Optional[int]]:
    """One public read: the body, and how many calls are left this hour."""
    login = os.getenv("GITHUB_READ_TOKEN", "").strip()
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "nightly-load-reader"}
    try:
        answer = httpx.get(f"{API}{path}", timeout=10, follow_redirects=False,
                           headers={**headers, "Authorization": f"Bearer {login}"} if login else headers)
        if login and answer.status_code == 401:  # it ran out: no worse than having none
            logger.warning("GitHub refused GITHUB_READ_TOKEN. Asking without it.")
            answer = httpx.get(f"{API}{path}", timeout=10, follow_redirects=False, headers=headers)
        left = answer.headers.get("x-ratelimit-remaining", "")
        if answer.status_code != 200:
            raise Unreadable(f"HTTP {answer.status_code}")
        return answer.json(), int(left) if left.isdigit() else None
    except (httpx.HTTPError, ValueError) as error:
        raise Unreadable(type(error).__name__) from None


@dataclass(frozen=True)
class Run:
    """One load GitHub started from an approved release."""
    id: int
    url: str
    created_at: datetime
    finished: bool
    checks: Optional[str] = None     # passed, failed, not_run, or None when it can't tell
    checks_total: Optional[int] = None
    pages_refreshed: Optional[bool] = None
    ended_at: Optional[datetime] = None
    read: bool = False               # its jobs were read, so what is None above stays None


@dataclass(frozen=True)
class Start:
    """GitHub's own attempt to start a night's load."""
    id: int
    url: str
    created_at: datetime
    finished: bool
    succeeded: bool
    billing_lock: Optional[bool]     # None when GitHub did not say why


@dataclass(frozen=True)
class Snapshot:
    asked_at: Optional[datetime]     # the last time the lists were read, None if never
    readable: bool                   # did the last try work? What was read before stays either way
    runs: tuple[Run, ...] = ()
    starts: tuple[Start, ...] = ()
    covers_from: Optional[datetime] = None  # nothing is known before this


def _jobs(body: Any) -> list[dict]:
    jobs = body.get("jobs") if isinstance(body, dict) else None
    if not isinstance(jobs, list):
        raise Unreadable("jobs")
    return [job for job in jobs if isinstance(job, dict)]


def _steps(job: dict) -> dict:
    steps = job.get("steps")
    return {step.get("name"): step.get("conclusion") for step in steps
            if isinstance(step, dict)} if isinstance(steps, list) else {}


def checks_outcome(jobs: list[dict]) -> Optional[str]:
    """Did the nightly checks pass?

    Their own step always reads "success", because the workflow lets the night
    go on after a problem. The last job then has a step that fails when they
    did, and is skipped when they passed.
    """
    ran = verdict = None
    for job in jobs:
        steps = _steps(job)
        ran = steps.get(CHECKS_STEP, ran)
        verdict = steps.get(CHECKS_VERDICT_STEP, verdict)
    if ran in (None, "skipped", "cancelled"):
        return "not_run"
    if ran == "failure" or verdict == "failure":
        return "failed"
    return "passed" if verdict == "skipped" else None


def refresh_outcome(jobs: list[dict]) -> Optional[bool]:
    for job in jobs:
        if job.get("name") == REFRESH_JOB and job.get("status") == "completed":
            return job.get("conclusion") == "success"
    return None


def last_end(jobs: list[dict]) -> Optional[str]:
    """When the last of the run's jobs ended."""
    return max((job["completed_at"] for job in jobs if parse_time(job.get("completed_at"))), default=None)


def _listed(body: Any) -> list[dict]:
    rows = body.get("workflow_runs") if isinstance(body, dict) else None
    if not isinstance(rows, list):
        raise Unreadable("workflow_runs")
    return [row for row in rows if isinstance(row, dict) and type(row.get("id")) is int
            and isinstance(row.get("html_url"), str) and row["html_url"].startswith(f"https://github.com/{REPO}/")
            and parse_time(row.get("created_at"))]


def is_nightly(row: dict) -> bool:
    """The real load, not the skipped stand-in GitHub logs beside it, nor one a person started."""
    return (row.get("event") == "workflow_dispatch" and str(row.get("head_branch")).startswith(RELEASE_TAG)
            and (row.get("actor") or {}).get("login") == "github-actions[bot]")


class GitHubRuns:
    def __init__(self, get: Callable[[str], tuple[Any, Optional[int]]] = _public_get,
                 now: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
                 kept_file: Optional[Path] = None):
        self._get, self._now, self._file = get, now, kept_file
        self._lock = threading.Lock()
        self._asking = False
        self._stopped = False
        self._tried_at: Optional[datetime] = None
        self._left: Optional[int] = None
        self._checks: dict[str, Optional[int]] = {}  # how many checks each release carried
        self._remembered = False
        self._snapshot = Snapshot(None, False)

    def snapshot(self) -> Snapshot:
        """What is known now. Never asks GitHub."""
        return self._snapshot

    def start(self) -> None:
        """The server started. The live one reads ahead, so the first page has an answer."""
        self._stopped = False
        if os.getenv("ENVIRONMENT") == "production":
            self._remember()
            self.refresh_soon()

    def stop(self) -> None:
        self._stopped = True

    def refresh_soon(self) -> bool:
        """Ask in the background if the answer is old and nobody is asking."""
        if not self._claim(only_if_old=True):
            return False
        threading.Thread(target=self._refresh, name="github-nights", daemon=True).start()
        return True

    def refresh(self) -> None:
        """Ask now, on this thread."""
        if self._claim(only_if_old=False):
            self._refresh()

    def _claim(self, *, only_if_old: bool) -> bool:
        with self._lock:
            now = self._now()
            fresh = self._tried_at is not None and now - self._tried_at < ASK_AGAIN
            if self._stopped or self._asking or (only_if_old and fresh):
                return False
            self._asking, self._tried_at = True, now
            return True

    def _refresh(self) -> None:
        try:
            self._remember()
            self._read()
            self._save()
        except Exception as error:  # a page must never fail because GitHub did
            logger.warning("GitHub's record of the nights could not be read: %s",
                           error if isinstance(error, Unreadable) else type(error).__name__)
            self._snapshot = replace(self._snapshot, readable=False)
        finally:
            with self._lock:
                self._asking = False

    def _ask(self, path: str) -> Any:
        body, self._left = self._get(path)
        return body

    def _may_ask_more(self) -> bool:
        return not self._stopped and (self._left is None or self._left > CALLS_TO_LEAVE)

    def _read(self) -> None:
        listed = _listed(self._ask(f"/actions/workflows/{LOAD_WORKFLOW}/runs?per_page=60"))
        starts_listed = _listed(self._ask(f"/actions/workflows/{START_WORKFLOW}/runs?per_page=30"))
        asked_at, before = self._now(), self._snapshot
        oldest = [min(parse_time(row["created_at"]) for row in rows) for rows in (listed, starts_listed) if rows]
        covers_from = max(oldest) if len(oldest) == 2 else None
        # Newest first, so if the calls run out it is the oldest nights that go without.
        starts = {row["id"]: self._start(row) for row in starts_listed}
        runs = {row["id"]: self._run(row) for row in listed if is_nightly(row)}
        # GitHub's lists are short. What slid off the end is still known, unless
        # nobody asked for so long that there is a gap nobody has seen.
        if covers_from and before.covers_from and covers_from <= before.asked_at:
            covers_from = min(covers_from, before.covers_from)
            starts = {**starts, **{old.id: old for old in before.starts if old.id not in starts}}
            runs = {**runs, **{old.id: old for old in before.runs if old.id not in runs}}
        self._snapshot = Snapshot(asked_at, True, tuple(runs.values()), tuple(starts.values()), covers_from)

    def _start(self, row: dict) -> Start:
        finished = row.get("status") == "completed"
        succeeded = finished and row.get("conclusion") == "success"
        lock = next((old.billing_lock for old in self._snapshot.starts if old.id == row["id"]), None)
        if finished and not succeeded and lock is None and self._may_ask_more():
            try:
                lock = self._billing_lock(row["id"])
            except Unreadable:
                pass
        return Start(row["id"], row["html_url"], parse_time(row["created_at"]), finished, succeeded,
                     False if succeeded else lock)

    def _billing_lock(self, run_id: int) -> bool:
        for job in _jobs(self._ask(f"/actions/runs/{run_id}/jobs")):
            if job.get("conclusion") != "failure" or job.get("steps") or type(job.get("id")) is not int:
                continue
            notes = self._ask(f"/check-runs/{job['id']}/annotations")
            if any("account is locked due to a billing issue" in str(note.get("message"))
                   for note in notes if isinstance(note, dict)):
                return True
        return False

    def _run(self, row: dict) -> Run:
        run = Run(row["id"], row["html_url"], parse_time(row["created_at"]), row.get("status") == "completed")
        if not run.finished:
            return run
        known = next((old for old in self._snapshot.runs if old.id == run.id and old.read), None)
        if known is None and self._may_ask_more():
            try:
                jobs = _jobs(self._ask(f"/actions/runs/{run.id}/jobs?per_page=100"))
            except Unreadable:
                return run
            known = replace(run, checks=checks_outcome(jobs), pages_refreshed=refresh_outcome(jobs),
                            ended_at=parse_time(last_end(jobs)), read=True)
        if known is None:
            return run
        total = self._checks_total(row.get("head_sha"))
        return known if total is None else replace(known, checks_total=total)

    def _checks_total(self, sha: Any) -> Optional[int]:
        """How many checks that release carried. Checks are added over time, so today's count is not December's."""
        if not isinstance(sha, str) or not sha.isalnum():
            return None
        kept = self._checks
        if sha not in kept and self._may_ask_more():
            try:
                files = self._ask(f"/contents/{CHECKS_FOLDER}?ref={sha}")
            except Unreadable as error:
                if str(error) == "HTTP 404":  # a release from before there were checks
                    kept[sha] = None
                return None
            names = [str(item.get("name")) for item in files if isinstance(item, dict)]
            kept[sha] = sum(name.startswith("check_") and name.endswith(".py") for name in names)
        return kept.get(sha)

    # The server starts a new process every thousand requests or so. Reading two
    # weeks again each time would use up the hour's calls, and a new process whose
    # first call fails would know nothing. So all that was read is also kept in a
    # small file. It holds only what GitHub shows anyone.

    def _remember(self) -> None:
        """Start from what an earlier process read."""
        if self._remembered:
            return
        self._remembered = True
        if self._file is None:
            return
        try:
            kept = json.loads(self._file.read_text())
            runs = tuple(Run(**{**run, "created_at": _kept_time(run["created_at"]),
                                "ended_at": parse_time(run["ended_at"])}) for run in kept["runs"])
            starts = tuple(Start(**{**start, "created_at": _kept_time(start["created_at"])}) for start in kept["starts"])
            checks = {str(sha): total for sha, total in kept["checks"].items()}
            snapshot = Snapshot(_kept_time(kept["asked_at"]), False, runs, starts, parse_time(kept["covers_from"]))
        except (OSError, ValueError, TypeError, KeyError, AttributeError):
            return  # none yet, or from another version: start again
        self._snapshot, self._checks = snapshot, checks

    def _save(self) -> None:
        if self._file is None:
            return
        known = self._snapshot
        try:
            new = self._file.with_suffix(f".{os.getpid()}")
            new.write_text(json.dumps({
                "asked_at": known.asked_at, "covers_from": known.covers_from, "checks": self._checks,
                "runs": [asdict(run) for run in known.runs], "starts": [asdict(start) for start in known.starts],
            }, default=datetime.isoformat))
            new.replace(self._file)
        except OSError as error:
            logger.warning("GitHub's record of the nights was not kept: %s", type(error).__name__)


#: One reader for the whole server.
github_runs = GitHubRuns(kept_file=Path(tempfile.gettempdir()) / "auditgava-github-nights.json")
