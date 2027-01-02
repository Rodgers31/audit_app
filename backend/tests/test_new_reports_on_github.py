"""A report the owner asked us to read, from the press to its row, and GitHub's own step at night. Their site is made up."""
import json
import re
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import pytest
import yaml
from sqlalchemy import delete, insert, select
from sqlalchemy.orm import Session, sessionmaker

import database
from seeding import admin_run, handed_in, source_plan
from seeding.nightly_checks import Gap, check_new_reports_are_read as check
from seeding.run_records import NEW_REPORTS, add_run, read_run, runs
from services import admin_runs, budget_records as records
from services.handed_in_reports import report_at
from services.report_rows import looks, reports
from tests.new_reports_night import NOT_READ, address, as_read, their_site
from tests.new_reports_site import site
from tests.test_new_reports_at_night import ASKS, LAST, NATION_LAST, PDF, YEAR, refused, sha, whole  # noqa: F401

ROOT = Path(__file__).resolve().parents[2]
SEED = yaml.safe_load((ROOT / ".github/workflows/seed.yml").read_text())


@pytest.fixture
def server(whole, monkeypatch):  # noqa: F811
    monkeypatch.setattr(database, "SessionLocal", sessionmaker(bind=whole, autoflush=False))
    with whole.begin() as db:
        db.execute(delete(runs))
    return site(whole, monkeypatch, files=("county_2024_25", "national_2024_25"))


@pytest.fixture
def their(whole, server, monkeypatch, tmp_path):  # noqa: F811
    made = their_site(whole, monkeypatch, tmp_path)
    for months, key in ((LAST, "county_2024_25"), (NATION_LAST, "national_2024_25")):
        made.has(months, 0, f"%PDF- {key} %%EOF".encode(), as_read(key), url=records.load(key)["url"])
    return made


def asked(server, monkeypatch, file=None):
    """The whole run as GitHub does it: admitted, read, and what came of it in our own record."""
    run_id, sha1 = str(uuid4()), "c" * 40
    with Session(server.engine) as db:
        db.execute(delete(runs))
        db.commit()
        assert add_run(db, id=run_id, source=NEW_REPORTS, kind="try", file_sha256=file, asked_by="owner",
                       asked_at=datetime.now(timezone.utc), release_sha=sha1)
    for name, value in {"SEED_PLAN_ADMIN_RUN": run_id, "SEED_PLAN_DOMAIN": NEW_REPORTS, "SEED_PLAN_DRY_RUN": "true",
                        "GITHUB_SHA": sha1, "GITHUB_RUN_ID": "77"}.items():
        monkeypatch.setenv(name, value)
    assert admin_run.main(["--admit"]) == 0
    code = admin_run.main(["--execute", "seed", "--domain", NEW_REPORTS, "--dry-run"])
    with Session(server.engine) as db:
        run = read_run(db, run_id)
        return code, run, admin_runs.describe(db, run)


# ── What the owner asked for ─────────────────────────────────────────────────

@pytest.mark.parametrize("reading,state", [(as_read("county_2025_26"), "ready"), (NOT_READ, "unreadable")])
def test_an_added_file_is_read_and_the_run_says_which_report_came_of_it(server, their, monkeypatch, reading, state):
    their.readings[PDF] = reading
    monkeypatch.setattr(handed_in, "get", lambda wanted: (report_at(address(YEAR, 16482)), PDF))
    code, run, shown = asked(server, monkeypatch, sha(PDF))
    [row] = server.rows().values()
    assert (code, run["state"], row["state"], row["added_by_owner"]) == (0, "finished", state, True)
    assert shown["result"] == {"reports": [{"id": row["id"], "state": state}]} and shown["load_until"] is None


def test_a_file_that_is_not_here_any_more_ends_with_the_reason(server, their, monkeypatch):
    def gone(_wanted):
        raise handed_in.CantTake("file_not_ready")
    monkeypatch.setattr(handed_in, "get", gone)
    code, run, shown = asked(server, monkeypatch, sha(PDF))
    assert (code, run["state"], shown["reason"]["code"]) == (1, "failed", "file_not_ready") and server.rows() == {}


def test_looking_again_reads_what_is_new(server, their, monkeypatch):
    their.has(YEAR, 16482, PDF, as_read("county_2025_26"))
    code, run, _ = asked(server, monkeypatch)
    assert (code, run["state"]) == (0, "finished") and [row["state"] for row in server.rows().values()] == ["ready"]


@pytest.mark.parametrize("instead,code", [(ASKS, "publisher_asked_human"), (refused(403), "publisher_turned_away"),
                                          (refused(503), "publisher_down"), ("<title>Controller of Budget</title>", "no_report_listed")])
def test_when_their_site_gives_nothing_the_run_says_why(server, their, monkeypatch, instead, code):
    their.instead = {"county": instead, "national": instead}
    done, run, shown = asked(server, monkeypatch)
    assert (done, run["state"], shown["reason"]["code"]) == (1, "failed", code) and shown["reason"]["text"]


def test_our_own_failure_says_nothing_secret(server, their, monkeypatch, caplog, capsys):
    def broken(_wanted):
        raise RuntimeError("postgresql://someone:secret@host")
    monkeypatch.setattr(handed_in, "get", broken)
    code, run, shown = asked(server, monkeypatch, sha(PDF))
    said = capsys.readouterr()
    assert (code, run["state"], shown["reason"]["code"]) == (1, "failed", "not_read")
    assert "secret" not in caplog.text + said.out + said.err + json.dumps(shown)


def test_why_nothing_was_read_looks_at_the_job_that_reads_reports():
    jobs = [{"name": "Migrate", "conclusion": "success", "steps": [{}]},
            {"name": admin_runs.READING_JOB, "conclusion": "skipped", "steps": []},
            {"name": admin_runs.NEW_REPORTS_JOB, "conclusion": "failure", "steps": [{}]}]
    assert admin_runs._why_nothing_was_read(jobs, "failure", NEW_REPORTS) == "not_read"
    assert admin_runs._why_nothing_was_read(jobs, "failure", "audits") == "our_checks"


# ── GitHub's side ────────────────────────────────────────────────────────────

def plan(**over):
    asked_for = {"event": "workflow_dispatch", "schedule": "", "domain": NEW_REPORTS, "dry_run": "true", "cra": "false", "opendata": "false",
                 "discovery": "false", "admin_run": "7d8f2a10-3b5c-4e6f-8a9b-0c1d2e3f4a5b", **over}
    return source_plan.build_plan(**asked_for)


def test_the_plan_takes_it_alone_as_a_try_and_from_the_admin_page_only():
    assert source_plan.NEW_REPORTS == NEW_REPORTS
    assert plan() == source_plan.SourcePlan((NEW_REPORTS,), False, True)
    assert source_plan.health_source_lines(plan()).count("https://cob.go.ke/") >= 3
    for over in ({"dry_run": "false"}, {"admin_run": ""}, {"bootstrap": "true"}):
        with pytest.raises(ValueError):
            plan(**over)
    for wrong in (source_plan.SourcePlan((NEW_REPORTS,), False, False), source_plan.SourcePlan((NEW_REPORTS, "audits"), False, True)):
        with pytest.raises(ValueError):
            source_plan.validate_plan(wrong)


def test_it_is_not_one_of_the_nights_sources():
    from seeding.night_switches import understood

    assert NEW_REPORTS not in source_plan.LEGACY_DOMAINS and NEW_REPORTS not in source_plan.ADMIN_SOURCES
    assert NEW_REPORTS not in understood("")


def starts(condition, *, seed="success", migrate="success", cancelled=False, **inputs):
    """GitHub's condition, worked out by node. Its operators mean the same there."""
    given = {"admin_run": "", "domain": "", "dry_run": False, "reacquire_pending_pdf": False, **inputs}
    script = (f"const cancelled=()=>{json.dumps(cancelled)},inputs={json.dumps(given)},"
              f"needs={json.dumps({'seed': {'result': seed}, 'migrate': {'result': migrate}})};console.log(Boolean({condition}))")
    return subprocess.run(["node", "-e", script], capture_output=True, text=True, check=True).stdout.strip() == "true"


def test_its_job_runs_after_every_night_and_for_the_owner_and_no_other_time():
    job = SEED["jobs"]["new_reports"]
    when = job["if"]
    assert job["name"] == admin_runs.NEW_REPORTS_JOB and "seed" in job["needs"]
    for seed in ("success", "failure", "cancelled"):
        assert starts(when, seed=seed) and starts(when, seed=seed, domain="all"), "a night whose sources failed still looks"
    assert starts(when, seed="skipped", admin_run="x", domain=NEW_REPORTS, dry_run=True)
    for other in ({"migrate": "failure"}, {"cancelled": True}, {"seed": "skipped"}, {"domain": "audits"}, {"dry_run": True},
                  {"admin_run": "x", "domain": "all"}, {"admin_run": "x", "domain": "audits"}, {"reacquire_pending_pdf": True}):
        assert not starts(when, **other), other
    assert starts(SEED["jobs"]["seed"]["if"]) and not starts(SEED["jobs"]["seed"]["if"], domain=NEW_REPORTS)


def test_whatever_happens_in_it_the_night_stays_what_it_was():
    job = SEED["jobs"]["new_reports"]
    assert job["continue-on-error"] is True
    assert not [name for name, other in SEED["jobs"].items() if "new_reports" in (other.get("needs") or [])]
    script = (ROOT / ".github/scripts/nightly_phase_alerts.cjs").read_text()
    assert admin_runs.NEW_REPORTS_JOB not in script


def test_its_job_proves_itself_like_every_other_writer():
    wanted = [step["name"] for step in SEED["jobs"]["bootstrap"]["steps"] if "name" in step][:4]
    assert [step["name"] for step in SEED["jobs"]["new_reports"]["steps"] if "name" in step][:4] == wanted
    steps = SEED["jobs"]["new_reports"]["steps"]
    secrets = [i for i, step in enumerate(steps) if "secrets." in json.dumps(step)]
    admitted = next(i for i, step in enumerate(steps) if "hosted_parser.py" in step.get("run", ""))
    assert min(secrets) > admitted
    assert not re.search(r"cache/save|actions/upload-artifact", json.dumps(steps)), "a report may only go to the private store"


# ── A week unread ────────────────────────────────────────────────────────────

NOW = datetime(2027, 2, 20, 3, 0, tzinfo=timezone.utc)


def days(count):
    return NOW - timedelta(days=count)


def look(server, **by_kind):
    with server.engine.begin() as db:
        db.execute(delete(looks))
        for kind in ("county", "national"):
            came, tried, looked = by_kind.get(kind, ("looked", 1, 1))
            db.execute(insert(looks).values(kind=kind, came=came, tried_at=days(tried), known={},
                                            looked_at=None if looked is None else days(looked)))


def said(server):
    with Session(server.engine) as db:
        return check.run(db, NOW)


def out(server, seen):
    with server.engine.begin() as db:
        db.execute(insert(reports).values(id=str(uuid4()), kind="county", year="2026/27", part="first-6-months", state="out",
                                          url="https://cob.go.ke/", title="Made up", added_by_owner=False, from_release=False,
                                          seen_at=seen, changes=1))


def test_a_new_report_unread_for_a_week_fails_the_nights_checks(server):
    look(server)
    assert said(server) == []
    out(server, days(7))
    assert said(server) == [], "a week isn't over"
    with server.engine.begin() as db:
        db.execute(reports.update().values(seen_at=days(7) - timedelta(minutes=1)))
    assert said(server) == ["The Controller of Budget's county report for the first 6 months of 2026/27 has been out since "
                            "13 February 2027, and we haven't read it."]


def test_a_report_that_waits_for_the_owner_is_no_problem(server, their):
    from seeding import new_reports as night

    their.has(YEAR, 16482, PDF, as_read("county_2025_26"))
    night.look_and_read()
    with server.engine.begin() as db:
        db.execute(reports.update().values(seen_at=days(300)))
    look(server)
    assert said(server) == []


@pytest.mark.parametrize("came", ["asked_human", "turned_away", "no_answer"])
def test_one_night_without_their_site_is_a_gap_and_a_week_is_a_problem(server, came):
    look(server, county=(came, 1, 2))
    [line] = said(server)
    assert isinstance(line, Gap) and "county" in line
    look(server, county=(came, 8, 9))
    [line] = said(server)
    assert not isinstance(line, Gap) and "hasn't been read since 11 February 2027" in line


def test_a_list_we_could_not_understand_is_a_problem_at_once(server):
    look(server, national=("not_read", 1, 2))
    [line] = said(server)
    assert not isinstance(line, Gap) and "national" in line


def test_a_step_that_never_ran_is_found_out(server):
    look(server, county=("not_yet", 3, None))
    assert said(server) == []
    look(server, county=("not_yet", 8, None))
    assert len(said(server)) == 1
    with server.engine.begin() as db:
        db.execute(delete(looks))
    assert len(said(server)) == 2


def test_the_page_says_nobody_looked_until_somebody_has(server):
    look(server, county=("not_yet", 3, None))
    shown = server.ask("GET").json()["looked"]
    assert shown["county"] is None and shown["national"]["came"] == "looked"
    with server.engine.connect() as db:
        assert db.execute(select(looks.c.came).where(looks.c.kind == "county")).scalar_one() == "not_yet"
