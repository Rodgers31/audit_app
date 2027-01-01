"""What GitHub's public record says about the nightly load. Read-only, no login.

Our own database has a row for each source, but not for the run itself: whether
GitHub started it, whether its checks passed, whether it refreshed the pages.

GitHub allows 60 calls an hour without a login, so:

* nobody waits for it: ``snapshot`` answers from memory, and ``refresh_soon``
  asks in the background, once for everybody;
* the newest run is asked about at most every ten minutes;
* a run that has finished is kept for good;
* the last few calls of the hour are left alone.

Nothing here raises to a caller, and none of GitHub's own words are passed on.
"""
from __future__ import annotations

import json
import logging
import os
import tempfile
import threading
from dataclasses import dataclass, replace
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


def _public_get(path: str) -> tuple[Any, Optional[int]]:
    """One public read: the body, and how many calls are left this hour."""
    try:
        answer = httpx.get(f"{API}{path}", timeout=10, follow_redirects=False, headers={
            "Accept": "application/vnd.github+json", "User-Agent": "nightly-load-reader"})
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
    readable: bool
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
        self._kept: Optional[dict[str, dict]] = None
        self._snapshot = Snapshot(None, False)

    def snapshot(self) -> Snapshot:
        """What is known now. Never asks GitHub."""
        return self._snapshot

    def start(self) -> None:
        """The server started. The live one reads ahead, so the first page has an answer."""
        self._stopped = False
        if os.getenv("ENVIRONMENT") == "production":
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
        if self._kept is None:
            self._kept = self._load()
        listed = _listed(self._ask(f"/actions/workflows/{LOAD_WORKFLOW}/runs?per_page=60"))
        starts_listed = _listed(self._ask(f"/actions/workflows/{START_WORKFLOW}/runs?per_page=30"))
        asked_at = self._now()
        oldest = [min(parse_time(row["created_at"]) for row in rows) for rows in (listed, starts_listed) if rows]
        # Newest first, so if the calls run out it is the oldest nights that go without.
        self._snapshot = Snapshot(
            asked_at, True,
            starts=tuple(self._start(row) for row in starts_listed),
            runs=tuple(self._run(row) for row in listed if is_nightly(row)),
            covers_from=max(oldest) if len(oldest) == 2 else None)

    def _start(self, row: dict) -> Start:
        key, finished = str(row["id"]), row.get("status") == "completed"
        succeeded = finished and row.get("conclusion") == "success"
        lock = self._kept["locks"].get(key)
        if finished and not succeeded and lock is None and self._may_ask_more():
            try:
                lock = self._kept["locks"][key] = self._billing_lock(row["id"])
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
        ended = self._kept["runs"].get(str(run.id))
        if ended is None and self._may_ask_more():
            try:
                jobs = _jobs(self._ask(f"/actions/runs/{run.id}/jobs?per_page=100"))
            except Unreadable:
                return run
            ended = self._kept["runs"][str(run.id)] = {
                "checks": checks_outcome(jobs), "pages_refreshed": refresh_outcome(jobs), "ended_at": last_end(jobs)}
        if ended is None:
            return run
        return replace(run, checks=ended["checks"], pages_refreshed=ended["pages_refreshed"],
                       ended_at=parse_time(ended["ended_at"]), checks_total=self._checks_total(row.get("head_sha")))

    def _checks_total(self, sha: Any) -> Optional[int]:
        """How many checks that release carried. Checks are added over time, so today's count is not December's."""
        if not isinstance(sha, str) or not sha.isalnum():
            return None
        kept = self._kept["checks"]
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
    # weeks again each time would use up the hour's calls, so what can no longer
    # change is also kept in a small file. It holds only what GitHub shows anyone.

    def _load(self) -> dict[str, dict]:
        empty: dict[str, dict] = {"runs": {}, "locks": {}, "checks": {}}
        if self._file is None:
            return empty
        try:
            kept = json.loads(self._file.read_text())
            right = (set(kept) == set(empty) and all(isinstance(part, dict) for part in kept.values())
                     and all(set(run) == {"checks", "pages_refreshed", "ended_at"} for run in kept["runs"].values()))
            return kept if right else empty
        except (OSError, ValueError, TypeError):
            return empty

    def _save(self) -> None:
        if self._file is None:
            return
        try:
            new = self._file.with_suffix(f".{os.getpid()}")
            new.write_text(json.dumps(self._kept))
            new.replace(self._file)
        except OSError as error:
            logger.warning("GitHub's record of the nights was not kept: %s", type(error).__name__)


#: One reader for the whole server.
github_runs = GitHubRuns(kept_file=Path(tempfile.gettempdir()) / "auditgava-github-nights.json")
