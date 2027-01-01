"""How each night went: our own records, GitHub's record, and what neither can tell.

The rows are small made-up copies of the shapes the load stored in December 2026.
"""
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import httpx
import pytest
import yaml

from models import IngestionJob, IngestionStatus
from seeding.source_plan import DAILY, LEGACY_DOMAINS, WEEKLY
from services import nights
from services.github_runs import GitHubRuns, Snapshot, Unreadable
from services.night_reasons import REASONS, judge

PLAN = {"execution_plan": {"strategy": "least_recent_real_admission", "planned_domains": list(LEGACY_DOMAINS)}}
WEDNESDAY = date(2026, 12, 30)   # the load due at 02:00 UTC, the evening of the 29th for the owner
REPO = "https://github.com/Rodgers31/audit_app/actions/runs"


def at(text):
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc)


def job(domain, start, seconds=60, status=IngestionStatus.COMPLETED, errors=(), meta=None, **more):
    started = datetime.fromisoformat(start)
    return IngestionJob(domain=domain, status=status, started_at=started, dry_run=more.pop("dry_run", False),
                        finished_at=None if seconds is None else started + timedelta(seconds=seconds),
                        errors=list(errors), meta=PLAN if meta is None else meta, **more)


def store(db, *rows):
    db.add_all(rows)
    db.commit()


def whole_night(day, start="02:10:00", **changed):
    """One row for each source, a minute apart. ``changed`` replaces some of them."""
    first = datetime.fromisoformat(f"{day}T{start}")
    return [changed.get(name) or job(name, (first + timedelta(minutes=index)).isoformat())
            for index, name in enumerate(LEGACY_DOMAINS)]


# ── GitHub's record, in the shapes it gave on 1 January 2027 ─────────────────

def load_run(run_id, created, conclusion="success", status="completed", sha="0f5ca068", **more):
    return {"id": run_id, "event": "workflow_dispatch", "head_branch": f"ingestion-release-{sha}", "head_sha": sha,
            "status": status, "conclusion": conclusion, "created_at": created, "html_url": f"{REPO}/{run_id}",
            "actor": {"login": "github-actions[bot]"}, **more}


def start_run(run_id, created, conclusion="success"):
    return {"id": run_id, "event": "schedule", "head_branch": "main", "status": "completed",
            "conclusion": conclusion, "created_at": created, "html_url": f"{REPO}/{run_id}",
            "actor": {"login": "someone"}}


def jobs(checks="success", verdict="skipped", refresh="success"):
    def one(name, conclusion, *steps):
        return {"id": 1, "name": name, "status": "completed", "conclusion": conclusion,
                "completed_at": "2026-12-31T02:51:49Z" if name == "Post-Run Summary" else "2026-12-31T02:46:52Z",
                "steps": [{"name": step, "conclusion": ended} for step, ended in steps]}
    found = [one("Seed Data Domains", "success")]
    if checks:
        found.append(one("Validate Data Integrity", "success", ("Run the nightly checks", checks)))
    if verdict:
        found.append(one("Post-Run Summary", "success", ("Fail when a nightly check found a problem", verdict)))
    if refresh:
        found.append(one("Refresh API Cache and Pages", refresh))
    return {"jobs": found}


class FakeGitHub:
    """Answers from a list of pages, and counts what it was asked."""

    def __init__(self, loads, starts, pages=None, left=50):
        self.pages = {"/actions/workflows/seed.yml/runs?per_page=60": {"workflow_runs": loads},
                      "/actions/workflows/ingestion-schedule.yml/runs?per_page=30": {"workflow_runs": starts},
                      **(pages or {})}
        self.asked, self.left = [], left

    def __call__(self, path):
        self.asked.append(path)
        self.left -= 1
        if path not in self.pages:
            raise Unreadable("HTTP 404")
        return self.pages[path], self.left


FOLDER = [{"name": "__init__.py"}, {"name": "README.md"}] + [{"name": f"check_{n}.py"} for n in range(11)]
OLD = start_run(1, "2026-12-01T02:03:00Z")
OLD_LOAD = load_run(2, "2026-12-01T02:03:30Z", event="schedule")  # a stand-in, which also shows the list reaches back


def three_real_runs():
    return FakeGitHub(
        [{**load_run(53119211603, "2027-01-01T09:26:53Z", "skipped"), "event": "schedule", "head_branch": "main"},
         load_run(52883337118, "2026-12-31T02:03:38Z"),
         {**load_run(52660772695, "2026-12-30T02:11:53Z", "skipped"), "event": "schedule", "head_branch": "main"},
         load_run(52659628741, "2026-12-30T02:03:38Z", "failure"), OLD_LOAD],
        [start_run(53116392237, "2027-01-01T09:00:13Z", "failure"),
         start_run(52883314456, "2026-12-31T02:03:27Z"), start_run(52659600177, "2026-12-30T02:03:25Z"), OLD],
        {"/actions/runs/52883337118/jobs?per_page=100": jobs(),
         "/actions/runs/52659628741/jobs?per_page=100": jobs(verdict="failure", refresh="skipped"),
         "/actions/runs/53116392237/jobs": {"jobs": [{"id": 164481547236, "conclusion": "failure", "steps": []}]},
         "/check-runs/164481547236/annotations": [
             {"message": "The job was not started because your account is locked due to a billing issue."}],
         "/contents/backend/seeding/nightly_checks?ref=0f5ca068": FOLDER})


def reader(fake, now="2027-01-01T13:00:00", **more):
    found = GitHubRuns(fake, now=lambda: at(now), **more)
    found.refresh()
    return found


@pytest.fixture
def silent():
    """A GitHub that could not be read."""
    def refuse(path):
        raise Unreadable("ConnectTimeout")
    return reader(refuse)


# ── When the load is due ─────────────────────────────────────────────────────

def test_the_start_times_are_the_workflows():
    workflow = yaml.safe_load((Path(__file__).parents[2] / ".github/workflows/ingestion-schedule.yml").read_text())
    crons = {entry["cron"] for entry in workflow[True]["schedule"]}
    mine = {f"{when.minute} {when.hour} * * {'1-6' if day < 6 else '0'}" for day, when in nights.STARTS_AT.items()}
    assert crons == mine == {DAILY, WEEKLY}
    assert nights.due_at(date(2026, 12, 27)) == at("2026-12-27T03:00:00")  # a Sunday


def test_the_sources_come_from_the_plan_of_the_night():
    assert nights.NIGHT_SOURCES == LEGACY_DOMAINS and len(nights.NIGHT_SOURCES) == 15


# ── The three real runs ──────────────────────────────────────────────────────

def test_the_three_real_nights(db_session):
    db = db_session
    db.add_all(whole_night("2026-12-31"))
    db.add_all(whole_night(
        "2026-12-30",
        counties_budget=job("counties_budget", "2026-12-30T02:33:02", 602, IngestionStatus.FAILED,
                            ["domain exceeded 600s budget; aborted by the CLI"]),
        pending_bills=job("pending_bills", "2026-12-30T02:12:05", 602, IngestionStatus.FAILED,
                          ["domain exceeded 600s budget; aborted by the CLI"]),
        fiscal_summary=job("fiscal_summary", "2026-12-30T02:58:44", 86, IngestionStatus.FAILED,
                           ["stopped: global seed budget exhausted"])))
    # The server restarted twice. Each time it read its own copy of the national budget.
    db.add_all([job("national_budget", "2026-12-30T03:13:35", 1, meta={"source_mode": "fixture"}),
                job("national_budget", "2027-01-01T02:29:38", 1, meta={"source_mode": "fixture"})])
    db.commit()

    answer = nights.read_nights(db, 3, now=at("2027-01-01T13:00:00"), github=reader(three_real_runs()))
    locked, good, bad = answer["nights"]

    assert (good["night"], good["state"], good["sources_loaded"], good["sources_total"]) == ("2026-12-31", "loaded", 15, 15)
    assert good["checks"] == {"state": "passed", "total": 11} and good["pages_refreshed"] is True
    assert good["record_url"].endswith("/52883337118") and good["reason"] is None
    assert (good["started_at"], good["run_finished_at"]) == ("2026-12-31T02:10:00Z", "2026-12-31T02:51:49Z")

    assert (bad["state"], bad["sources_loaded"]) == ("partly", 12)
    assert bad["checks"] == {"state": "failed", "total": 11} and bad["pages_refreshed"] is False
    assert bad["record_url"].endswith("/52659628741") and bad["due_at"] == "2026-12-30T02:00:00Z"
    missed = {row["source"]: row for row in bad["sources"] if row["state"] != "loaded"}
    assert {name: (row["state"], row["reason"]["code"]) for name, row in missed.items()} == {
        "counties_budget": ("failed", "took_too_long"), "pending_bills": ("failed", "took_too_long"),
        "fiscal_summary": ("cut_off", "time_used_up")}
    assert missed["counties_budget"]["reason"]["text"] == "It took too long. We stopped after 10 minutes."
    assert missed["counties_budget"]["minutes"] == 10.0

    assert (locked["night"], locked["state"], locked["sources_loaded"]) == ("2027-01-01", "not_started", 0)
    assert locked["started_at"] is None and locked["finished_at"] is None
    assert locked["reason"] == {"code": "github_billing_lock",
                                "text": "GitHub has locked the account over a billing problem."}
    assert locked["record_url"].endswith("/53116392237")
    assert locked["pages_refreshed"] is False and locked["checks"]["state"] == "not_run"
    assert {row["state"] for row in locked["sources"]} == {"not_started"}
    assert answer["github"] == "ok" and answer["next_due_at"] == "2027-01-02T02:00:00Z"


def test_a_night_that_began_late_keeps_its_own_date(db_session):
    store(db_session, *whole_night("2026-12-30", start="09:10:00"))
    github = reader(FakeGitHub([load_run(7, "2026-12-30T09:01:00Z"), OLD_LOAD], [start_run(8, "2026-12-30T09:00:13Z"), OLD],
                               {"/actions/runs/7/jobs?per_page=100": jobs()}))
    night = nights.read_night(db_session, WEDNESDAY, now=at("2026-12-30T20:00:00"), github=github)
    assert (night["state"], night["night"], night["record_url"]) == ("loaded", "2026-12-30", f"{REPO}/7")


# ── Which rows belong to the night ───────────────────────────────────────────

def test_rows_the_night_did_not_write_are_left_out(db_session, silent):
    store(db_session, *[
        job("national_budget", "2026-12-30T02:29:38", 1, meta={"source_mode": "fixture"}),         # a restart
        job("audits", "2026-12-30T02:20:00", dry_run=True),                                        # a rehearsal
        job("imf_weo", "2026-12-30T18:00:00", meta={"execution_plan": {"planned_domains": ["imf_weo"]}}),  # by hand
        job("population", "2026-12-30T18:00:00", meta={**PLAN, "manual_trigger": True}),
        job("opendata", "2026-12-30T02:10:00"), job("__row_census__", "2026-12-30T02:50:00"),      # not of the 15
        job("learning_hub", "2026-12-31T02:10:00"),                                                # the next night
        job("audits", "2026-12-30T01:59:00"),                                                      # the night before
    ])
    night = nights.read_night(db_session, WEDNESDAY, now=at("2026-12-30T20:00:00"), github=silent)
    assert (night["sources_loaded"], night["state"]) == (0, "not_started")


def test_a_second_read_the_same_day_does_not_change_the_night(db_session, silent):
    failed = job("audits", "2026-12-30T02:20:00", 90, IngestionStatus.FAILED, ["ValueError: secret"])
    store(db_session, *whole_night("2026-12-30", audits=failed), job("audits", "2026-12-30T19:00:00"))
    night = nights.read_night(db_session, WEDNESDAY, now=at("2026-12-30T20:00:00"), github=silent)
    assert night["sources_loaded"] == 14


# ── While it is going, and when nobody can tell ──────────────────────────────

@pytest.mark.parametrize("now, state", [("02:05:00", "due"), ("02:29:00", "due"), ("02:30:00", "not_started")])
def test_a_night_with_nothing_yet_is_late_after_half_an_hour(db_session, silent, now, state):
    night = nights.read_night(db_session, WEDNESDAY, now=at(f"2026-12-30T{now}"), github=silent)
    assert night["state"] == state
    assert {row["state"] for row in night["sources"]} == {None if state == "due" else "not_started"}


def test_github_that_has_not_been_asked_since_gives_no_reason(db_session):
    before = reader(three_real_runs(), now="2026-12-31T20:00:00")
    night = nights.read_night(db_session, date(2027, 1, 1), now=at("2027-01-01T02:40:00"), github=before)
    assert (night["state"], night["reason"], night["github"]) == ("not_started", None, "unreadable")
    assert night["checks"] is None and night["pages_refreshed"] is None


def test_github_did_not_start_it(db_session):
    """At 02:40 GitHub has not logged its failed start yet, so the billing reason isn't known."""
    fake = three_real_runs()
    fake.pages["/actions/workflows/ingestion-schedule.yml/runs?per_page=30"]["workflow_runs"].pop(0)
    night = nights.read_night(db_session, date(2027, 1, 1), now=at("2027-01-01T02:41:00"),
                              github=reader(fake, now="2027-01-01T02:40:00"))
    assert (night["state"], night["reason"]["code"], night["record_url"]) == ("not_started", "github_no_start", None)


def test_a_load_that_is_going_says_what_is_done_so_far(db_session, silent):
    store(db_session, job("audits", "2026-12-30T02:10:00"),
          job("imf_weo", "2026-12-30T02:12:00", None, IngestionStatus.RUNNING, meta={}))
    night = nights.read_night(db_session, WEDNESDAY, now=at("2026-12-30T02:13:00"), github=silent)
    states = {row["source"]: row["state"] for row in night["sources"]}
    assert (night["state"], night["sources_loaded"], night["finished_at"]) == ("running", 1, None)
    assert (states["audits"], states["imf_weo"], states["population"]) == ("loaded", None, None)


def test_a_read_that_never_ended_has_failed(db_session, silent):
    store(db_session, *whole_night("2026-12-30", audits=job("audits", "2026-12-30T02:20:00", None,
                                                            IngestionStatus.RUNNING)))
    night = nights.read_night(db_session, WEDNESDAY, now=at("2026-12-30T09:00:00"), github=silent)
    audits = next(row for row in night["sources"] if row["source"] == "audits")
    assert (audits["state"], audits["reason"]["code"], night["state"]) == ("failed", "unknown", "partly")


def test_our_own_records_still_answer_when_github_does_not(db_session, silent):
    store(db_session, *whole_night("2026-12-30"))
    night = nights.read_night(db_session, WEDNESDAY, now=at("2026-12-30T20:00:00"), github=silent)
    assert (night["state"], night["sources_loaded"], night["github"]) == ("loaded", 15, "unreadable")
    assert night["checks"] is None and night["pages_refreshed"] is None and night["record_url"] is None


def test_a_night_not_due_yet_or_too_old_to_tell_has_no_answer(db_session, silent):
    for night in (date(2026, 12, 31), date(2026, 9, 6)):
        assert nights.read_night(db_session, night, now=at("2026-12-30T20:00:00"), github=silent) is None


# ── Reasons ──────────────────────────────────────────────────────────────────

FAILED, GAPS = "failed", "completed_with_errors"
ASKED = ("County pending bills not read: no full-year county CBIRR link found on the COB listing (https://cob.go.ke/x/: "
         "TurnedAway: another page came in place of the publisher's: HTTP 200, 12183 characters)")


@pytest.mark.parametrize("source, status, error, meta, minutes, state, text", [
    ("audits", "completed", None, {}, 3, "loaded", None),
    ("revenue_by_source", "completed", None, {"source_mode": "partial"}, 1, "loaded", None),
    ("fiscal_summary", "completed", None, {"publisher_no_answer": [{"kind": "HTTP 502", "error": "x"}]}, 2,
     "no_answer", "Their site was down."),
    ("national_debt", FAILED, "domain exceeded 600s budget; aborted by the CLI", {}, 10.03, "failed",
     "It took too long. We stopped after 10 minutes."),
    ("counties_budget", GAPS, "stopped: 540s of 602s went on waiting for outside sites",
     {"publisher_no_answer": [{"kind": "TooSlow", "error": "x"}]}, 10.03, "no_answer",
     "Their site was too slow. We stopped after 10 minutes."),
    ("counties_budget", GAPS, "stopped: 1900s of 2400s went on waiting for outside sites",
     {"publisher_no_answer": [{"kind": "TooSlow", "error": "x"}]}, 1.4, "cut_off",
     "The earlier sources used up the time. This one was cut off."),
    ("fiscal_summary", FAILED, "stopped: global seed budget exhausted", {}, 1.4, "cut_off",
     "The earlier sources used up the time. This one was cut off."),
    ("pending_bills", FAILED, "not run: global seed budget of 2400s was exhausted after 2400s",
     {"dropped_by_global_budget": True}, 0, "not_started", "The earlier sources used up the time. This one never began."),
    ("pending_bills", GAPS, ASKED, {"publisher_no_answer": [{"kind": "TurnedAway", "error": ASKED}]}, 1, "no_answer",
     "Their site asked us to prove we are human, so we left."),
    ("imf_weo", GAPS, "x", {"publisher_no_answer": [{"kind": "HTTP 403", "error": "x"}]}, 1, "no_answer",
     "Their site turned us away."),
    ("stalled_projects", GAPS, "refused (download_incomplete): 0 bytes of https://cob.go.ke/download/a/?w=1 on disk; "
     "resumes next run", {}, 5, "failed", "Their report didn’t finish downloading."),
    ("audits", GAPS, "OAG county discovery: listing unreachable: HTTPStatusError: Server error '503 Service Unavailable' "
     "for url 'https://www.oagkenya.go.ke/x/'", {}, 2, "failed", "Their site was down."),
    ("audits", GAPS, "extract failed for doc 2395: document 2395: reconciliation review required; 0 retirements, 191 "
     "revisions; published evidence preserved", {}, 5, "failed",
     "The new figures didn’t match a checked report, so we kept the old ones."),
    ("counties_budget", GAPS, "Fixture or unverified county budget batch would change a source-backed document and "
     "withdraw its current revenue rows", {}, 1, "failed",
     "The new figures didn’t match a checked report, so we kept the old ones."),
    ("counties_budget", GAPS, "No county budgets were read (parser_returned_nothing: no detail). The published ones are "
     "unchanged.", {}, 1, "failed", "We found no county report on their page."),
    ("national_budget", GAPS, "served from fixture, not the publisher (reason=parser_returned_nothing)",
     {"source_detail": "annual expenditure: no_annual_report_listed"}, 1, "failed", "We found no report on their page."),
    ("national_gdp", GAPS, "Poverty fetch failed: The read operation timed out", {}, 3, "failed",
     "Their site was too slow."),
    ("national_debt", GAPS, "Bond register absent: CBK table fetch failed or coverage gate quarantined it", {}, 2,
     "failed", "It failed, and we don’t know why."),
])
def test_a_stored_error_becomes_one_plain_sentence(source, status, error, meta, minutes, state, text):
    found, why = judge(source, status=status, errors=[error] if error else [], meta=meta, minutes=minutes)
    assert (found, why and why["text"]) == (state, text)
    assert why is None or why["code"] in REASONS


def test_no_stored_words_ever_leave_the_server():
    secret = "could not connect to postgresql://owner:hunter2@db.example.com:5432/prod"
    for meta in ({}, {"source_detail": secret}, {"publisher_no_answer": [{"kind": secret, "error": secret}]},
                 {"publisher_no_answer": secret}):
        state, why = judge("audits", status=FAILED, errors=[secret], meta=meta, minutes=1)
        assert state != "loaded" and why == {"code": "unknown", "text": REASONS["unknown"]}


# ── GitHub: asked seldom, and kept ───────────────────────────────────────────

def test_the_checks_step_says_success_even_when_a_check_failed():
    from services.github_runs import checks_outcome
    outcome = lambda *given: checks_outcome(jobs(*given)["jobs"])  # noqa: E731
    assert outcome("success", "failure") == "failed"
    assert outcome("success", "skipped") == "passed"
    assert outcome("skipped", "skipped") == outcome(None, "skipped") == "not_run"
    assert outcome("success", None) is None                # the last job is missing
    assert outcome("success", "cancelled") is None


def test_finished_nights_are_asked_about_once(tmp_path):
    clock = [at("2027-01-01T13:00:00")]
    fake = three_real_runs()
    kept = tmp_path / "nights.json"
    github = GitHubRuns(fake, now=lambda: clock[0], kept_file=kept)
    github.refresh()
    first = len(fake.asked)
    clock[0] += timedelta(minutes=10)
    github.refresh()
    assert len(fake.asked) - first == 2  # only the two lists
    again = GitHubRuns(fake, now=lambda: clock[0], kept_file=kept)  # a new process
    again.refresh()
    assert len(fake.asked) - first == 4 and again.snapshot() == github.snapshot()
    kept.write_text('{"runs": {"1": {"url": "x"}}, "locks": {}, "checks": {}}')
    GitHubRuns(fake, now=lambda: clock[0], kept_file=kept).refresh()  # a file it can't use is ignored
    assert len(fake.asked) - first == 4 + first


def fails(path):
    raise Unreadable("HTTP 403")


@pytest.mark.parametrize("restarted", [False, True])
def test_a_failed_call_forgets_nothing_it_already_knew(db_session, tmp_path, restarted):
    from services import admin_waiting
    store(db_session, *whole_night("2026-12-31"), *whole_night("2026-12-30"))
    clock = [at("2027-01-01T13:00:00")]
    kept = tmp_path / "nights.json"
    github = GitHubRuns(three_real_runs(), now=lambda: clock[0], kept_file=kept)
    github.refresh()
    before = nights.read_nights(db_session, 3, now=clock[0], github=github)
    clock[0] += timedelta(minutes=11)
    if restarted:
        github = GitHubRuns(fails, now=lambda: clock[0], kept_file=kept)
    github._get = fails
    github.refresh()
    after = nights.read_nights(db_session, 3, now=clock[0], github=github)
    assert after["nights"] == before["nights"]
    newest, loaded, checked = after["nights"]
    assert (newest["reason"]["code"], newest["github"]) == ("github_billing_lock", "ok")
    assert (loaded["checks"]["state"], loaded["pages_refreshed"]) == ("passed", True)
    assert (checked["checks"]["state"], checked["run_finished_at"]) == ("failed", "2026-12-31T02:51:49Z")
    assert after["github"] == "unreadable" and after["github_asked_at"] == "2027-01-01T13:00:00Z"
    menu = admin_waiting._github(github, clock[0])
    assert (menu["state"], menu["asked_at"]) == ("locked", "2027-01-01T13:00:00Z")
    # The next night is due, and nothing read so far can speak for it.
    clock[0] = at("2027-01-02T02:00:00")
    assert admin_waiting._github(github, clock[0]) == {
        "state": "unreadable", "url": None, "asked_at": "2027-01-01T13:00:00Z"}
    clock[0] = at("2027-01-02T09:00:00")
    tomorrow = nights.read_night(db_session, date(2027, 1, 2), now=clock[0], github=github)
    assert (tomorrow["state"], tomorrow["reason"], tomorrow["checks"], tomorrow["github"]) == (
        "not_started", None, None, "unreadable")


def test_a_restarted_server_knows_at_once_what_it_knew_before(monkeypatch, tmp_path):
    kept = tmp_path / "nights.json"
    before = reader(three_real_runs(), kept_file=kept).snapshot()
    monkeypatch.setenv("ENVIRONMENT", "production")
    github = GitHubRuns(fails, kept_file=kept)
    monkeypatch.setattr(github, "refresh_soon", lambda: False)
    github.start()
    after = github.snapshot()
    assert after.readable is False  # this process has not asked yet
    assert (after.runs, after.starts, after.asked_at, after.covers_from) == (
        before.runs, before.starts, before.asked_at, before.covers_from)


@pytest.mark.parametrize("asked", ["2026-12-30T02:01:00", "2026-12-30T02:20:00"])
def test_a_night_last_seen_while_it_was_going_is_not_called_finished(db_session, asked):
    """Our records are complete, but nobody has read how GitHub's run ended."""
    store(db_session, *whole_night("2026-12-30"))
    going = [load_run(7, "2026-12-30T02:03:38Z", None, "in_progress")] if asked.endswith("20:00") else []
    github = reader(FakeGitHub([*going, OLD_LOAD], [OLD]), now=asked)
    github._get = fails
    github.refresh()
    night = nights.read_night(db_session, WEDNESDAY, now=at("2026-12-30T20:00:00"), github=github)
    assert (night["state"], night["checks"], night["pages_refreshed"], night["github"]) == (
        "loaded", None, None, "unreadable")


def test_a_night_that_slid_off_githubs_list_is_still_known(db_session):
    store(db_session, *whole_night("2026-12-30"))
    fake = three_real_runs()
    clock = [at("2027-01-01T13:00:00")]
    github = GitHubRuns(fake, now=lambda: clock[0])
    github.refresh()
    for page in list(fake.pages.values())[:2]:  # only the two newest days are listed now
        page["workflow_runs"] = [row for row in page["workflow_runs"] if row["created_at"] > "2026-12-30T12"]
    clock[0] += timedelta(hours=1)
    github.refresh()
    night = nights.read_night(db_session, WEDNESDAY, now=clock[0], github=github)
    assert (night["checks"], night["github"]) == ({"state": "failed", "total": 11}, "ok")


def test_a_login_is_used_when_the_server_has_one(monkeypatch, caplog):
    from services import github_runs
    sent, answers = [], []

    def get(url, **given):
        sent.append(given["headers"].get("Authorization"))
        return httpx.Response(answers.pop(0), json={}, headers={"x-ratelimit-remaining": "4999"})
    monkeypatch.setattr(github_runs.httpx, "get", get)
    monkeypatch.delenv("GITHUB_READ_TOKEN", raising=False)
    answers[:] = [200]
    assert github_runs._public_get("/x") == ({}, 4999) and sent == [None]
    monkeypatch.setenv("GITHUB_READ_TOKEN", " made-up-login\n")
    answers[:] = [200]
    github_runs._public_get("/x")
    assert sent.pop() == "Bearer made-up-login"
    answers[:] = [401, 200]  # a login that ran out must not be worse than none
    assert github_runs._public_get("/x") == ({}, 4999) and sent[-2:] == ["Bearer made-up-login", None]
    answers[:] = [403]
    GitHubRuns().refresh()
    assert "HTTP 403" in caplog.text and "made-up-login" not in caplog.text


def test_one_reader_asks_for_everybody_at_most_every_ten_minutes(monkeypatch):
    clock = [at("2027-01-01T13:00:00")]
    github = GitHubRuns(three_real_runs(), now=lambda: clock[0])
    started = []
    monkeypatch.setattr("services.github_runs.threading.Thread",
                        lambda **given: type("T", (), {"start": lambda self: started.append(given)})())
    assert [github.refresh_soon() for _ in range(3)] == [True, False, False]
    assert github.snapshot() == Snapshot(None, False)  # a reader is answered at once, with what is known
    github._refresh()
    clock[0] += timedelta(minutes=9)
    assert github.refresh_soon() is False
    clock[0] += timedelta(minutes=1)
    assert github.refresh_soon() is True and len(started) == 2
    github.stop()
    clock[0] += timedelta(hours=1)
    assert github.refresh_soon() is False


def test_it_leaves_the_last_calls_of_the_hour(db_session):
    fake = three_real_runs()
    fake.left = 12
    github = reader(fake)
    assert len(fake.asked) == 2 and github.snapshot().readable
    night = nights.read_night(db_session, date(2026, 12, 31), now=at("2027-01-01T13:00:00"), github=github)
    assert night["record_url"].endswith("/52883337118") and night["checks"] is None  # known, but not its details
    locked = nights.read_night(db_session, date(2027, 1, 1), now=at("2027-01-01T13:00:00"), github=github)
    assert locked["reason"]["code"] == "github_no_start"  # true, and the billing reason was never read


def test_an_answer_github_changed_is_not_used():
    for page in ({}, [], {"workflow_runs": "x"}, None):
        github = reader(lambda path: (page, 50))
        assert github.snapshot().readable is False
