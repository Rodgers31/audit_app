"""A slow outside site must cost a night only what it could not send in time.

On 30 December 2026 the Controller of Budget's site sent one 53.6 MB report in
six and a half minutes instead of one. The night, the first of a new release,
had no saved copies. It threw a half-finished download away, stopped two sources
at their ten-minute limit, left the national budget summary a minute and a half,
and because of those three refreshed no page.
"""
import argparse
import hashlib
import json
import signal
import time
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from models import Base, IngestionJob, SeedingDomainClaim
from seeding import cli, fair_progress, pdf_download, saved_reports, transport_budget
from seeding.config import SeedingSettings
from seeding.current_run import classify, plan_identity
from seeding.pdf_download import get_or_download_pdf
from seeding.publisher_outage import KEY, TOO_SLOW, kept_through_outage
from seeding.source_plan import SourcePlan
from seeding.staleness import hollow_run_findings
from seeding.types import DomainRunResult
from test_pdf_resume import WHOLE, _client_wrapper, _FakeClient, _FakeStream
from test_publisher_outage import selected_with, silent_job
from test_seeding_cli_budget import _Clock, _FakeRegistry

URL = "https://cob.go.ke/download/county-report/?wpdmdl=16482"
FILE = "content-disposition=attachment;filename=\"County report Final 5.pdf\""


@pytest.fixture(autouse=True)
def nothing_noted():
    saved_reports.take()
    yield
    saved_reports.take()


def get(client, folder, **changes):
    options = dict(cache_dir=folder, ttl_seconds=30 * 86_400, max_seconds=420, fingerprint=FILE)
    return get_or_download_pdf(client, URL, **{**options, **changes})


# ── Half-finished downloads ───────────────────────────────────────────────────


@pytest.mark.parametrize("command_stops_in,allowed", [(None, 420), (1000, 420), (330, 300), (20, 1)])
def test_a_download_ends_before_the_command_would_stop_the_source(tmp_path, command_stops_in, allowed):
    seen = []

    class Client:
        def download_to_file(self, _url, target, *, max_seconds, **_):
            seen.append(max_seconds)
            target.write_bytes(WHOLE)
            return len(WHOLE)

    before = signal.signal(signal.SIGALRM, lambda *_: None)
    try:
        if command_stops_in:
            signal.setitimer(signal.ITIMER_REAL, command_stops_in)
        get(Client(), tmp_path)
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, before)
    assert seen == [pytest.approx(allowed, abs=1)]


class StoppedStream(_FakeStream):
    """The command's clock runs out after ``fail_after`` bytes."""

    def iter_bytes(self):
        try:
            yield from super().iter_bytes()
        except httpx.ReadTimeout:
            raise cli.DomainTimeoutError("domain exceeded 600s budget; aborted by the CLI") from None


def test_the_next_source_goes_on_from_where_the_command_stopped_this_one(tmp_path):
    def answer(asked):
        if asked is None:
            return StoppedStream(WHOLE, fail_after=192)
        start = int(asked.removeprefix("bytes=").rstrip("-"))
        return _FakeStream(WHOLE[start:], status=206, headers={
            "Content-Range": f"bytes {start}-{len(WHOLE) - 1}/{len(WHOLE)}"})

    site = _FakeClient(answer)
    with pytest.raises(cli.DomainTimeoutError):
        get(_client_wrapper(site), tmp_path)
    assert pdf_download._part_path(tmp_path, URL).stat().st_size == 192
    assert get(_client_wrapper(site), tmp_path).read_bytes() == WHOLE
    assert site.ranges == [None, "bytes=192-"]
    assert not list(tmp_path.glob("*.part"))


def test_a_report_that_had_fully_arrived_is_not_asked_for_again(tmp_path):
    """Stopped while the copy was going into our private store."""
    site = _FakeClient(lambda _asked: _FakeStream(WHOLE))
    client = _client_wrapper(site)
    client.receipt_store.put = lambda _body: (_ for _ in ()).throw(cli.DomainTimeoutError("stopped"))
    with pytest.raises(cli.DomainTimeoutError):
        get(client, tmp_path)
    assert get(_client_wrapper(site), tmp_path).read_bytes() == WHOLE
    assert site.ranges == [None]


def test_a_reissued_report_is_still_never_joined_to_the_old_one(tmp_path):
    site = _FakeClient(lambda _asked: StoppedStream(WHOLE, fail_after=192))
    with pytest.raises(cli.DomainTimeoutError):
        get(_client_wrapper(site), tmp_path)
    site = _FakeClient(lambda _asked: _FakeStream(WHOLE))
    get(_client_wrapper(site), tmp_path, fingerprint=FILE.replace("5", "6"))
    assert site.ranges == [None]


def test_a_page_in_place_of_the_report_is_still_thrown_away(tmp_path):
    site = _FakeClient(lambda _asked: _FakeStream(b"<html>One moment, please...</html>"))
    with pytest.raises(pdf_download.PdfDownloadError):
        get(_client_wrapper(site), tmp_path)
    assert not list(tmp_path.glob("*.pdf")) and not list(tmp_path.glob("*.part"))


# ── Where the time went ───────────────────────────────────────────────────────


def test_time_on_an_outside_site_is_counted_once_and_even_when_cut_short():
    before = transport_budget.seconds_waited()
    with pytest.raises(cli.DomainTimeoutError):
        with transport_budget._wall_clock_budget(5):
            with transport_budget.waiting_on_a_site():
                time.sleep(0.05)
                raise cli.DomainTimeoutError("stopped")
    counted = transport_budget.seconds_waited() - before
    assert 0.05 <= counted < 0.1
    time.sleep(0.05)
    assert transport_budget.seconds_waited() - before == counted


@pytest.mark.parametrize("ask", ["request", "download"])
def test_every_way_of_asking_a_site_is_counted(tmp_path, ask):
    def slow(request):
        time.sleep(0.05)
        return httpx.Response(200, content=WHOLE, request=request)

    from seeding.http_client import SeedingHttpClient

    settings = SeedingSettings(_env_file=None, storage_path=tmp_path, cache_path=tmp_path / "cache",
                               http_cache_enabled=False, rate_limit="1000/sec", max_retries=1)
    before = transport_budget.seconds_waited()
    with SeedingHttpClient(settings, client=httpx.Client(transport=httpx.MockTransport(slow))) as client:
        client.get(URL) if ask == "request" else client.download_to_file(URL, tmp_path / "x.pdf", max_seconds=5)
    assert transport_budget.seconds_waited() - before >= 0.05


@pytest.fixture
def night(tmp_path, monkeypatch):
    """Run sources through the real command on a clock the test moves."""
    engine = create_engine(f"sqlite:///{tmp_path / 'night.db'}")
    Base.metadata.create_all(engine)
    maker, clock, waited = sessionmaker(bind=engine), _Clock(), [0.0]
    monkeypatch.setattr(cli, "SessionLocal", maker)
    monkeypatch.setattr(cli, "load_builtin_domains", lambda: None)
    monkeypatch.setattr(cli, "time", clock)
    monkeypatch.setattr(cli, "seconds_waited", lambda: waited[0])

    def source(name, *, ours=0, theirs=0, stopped=False, uses=None):
        def handler(*, session, settings, context):
            clock.advance(ours + theirs)
            waited[0] += theirs
            if uses:
                saved_reports.note(uses)
            if stopped:
                raise cli.DomainTimeoutError("domain exceeded 600s budget; aborted by the CLI")
            from seeding import freshness
            freshness.mark_live(name)
            return DomainRunResult(domain=name, dry_run=context.dry_run, items_processed=1, items_updated=1)
        return handler

    def run(total=3000, **sources):
        monkeypatch.setattr(cli, "REGISTRY", _FakeRegistry({n: source(n, **how) for n, how in sources.items()}))
        code = cli.run_seed_command(argparse.Namespace(domain=None, all=True, dry_run=False, since=None),
                                    SeedingSettings(_env_file=None, total_timeout_seconds=total,
                                                    domain_timeout_seconds=600))
        with maker() as db:
            jobs = {job.domain: job for job in db.scalars(select(IngestionJob).order_by(IngestionJob.id))}
            db.expunge_all()
        return code, jobs

    run.maker = maker
    yield run
    engine.dispose()


def grade(jobs):
    """The workflow's own two checks on whether the pages may be refreshed."""
    plan = SourcePlan(tuple(jobs), False, False)
    _, _, context = silent_job()
    context["planned_identity"] = plan_identity(plan)
    floor = min(job.id for job in jobs.values()) - 1
    context["floor"], context["cli_floor"] = floor, str(floor)
    now = datetime.now(timezone.utc)
    context["cli_started"] = (now - timedelta(minutes=5)).strftime("%Y-%m-%dT%H:%M:%SZ")
    context["cli_finished"] = (now + timedelta(minutes=5)).strftime("%Y-%m-%dT%H:%M:%SZ")
    return classify(list(jobs.values()), plan, context), plan


# counties_budget: 441 of its 600 seconds went on the Controller of Budget's site.
@pytest.mark.parametrize("name", ["counties_budget", "pending_bills", "fiscal_summary", "stalled_projects"])
def test_a_source_stopped_on_a_slow_site_is_a_gap_and_the_pages_refresh(night, name):
    code, jobs = night(**{name: dict(ours=159, theirs=441, stopped=True), "imf_weo": {}})
    job = jobs[name]
    assert code == 0
    assert job.errors == ["stopped: 441s of 600s went on waiting for outside sites"]
    assert (job.items_processed, job.items_created, job.items_updated) == (0, 0, 0)
    assert job.meta[KEY] == [{"kind": TOO_SLOW, "error": job.errors[0]}]
    assert kept_through_outage(job)
    assert [f.level for f in hollow_run_findings([job])] == ["WARN"]
    report, plan = grade(jobs)
    assert (report["classification"], report["cache_eligible"], report["refusals"]) == ("complete_with_gaps", True, [])
    assert selected_with(report, plan, "success")


@pytest.mark.parametrize("name,ours,theirs", [("counties_budget", 301, 299), ("imf_weo", 600, 0), ("audits", 100, 500)])
def test_a_source_stopped_by_our_own_work_still_fails_the_night(night, name, ours, theirs):
    code, jobs = night(**{name: dict(ours=ours, theirs=theirs, stopped=True)})
    assert code == 1
    assert jobs[name].status.value == "failed" and KEY not in jobs[name].meta
    assert jobs[name].errors == ["domain exceeded 600s budget; aborted by the CLI"]
    assert grade(jobs)[0]["cache_eligible"] is False


@pytest.mark.parametrize("last", [dict(ours=20, theirs=68, stopped=True), None])
def test_a_night_used_up_by_slow_sites_names_the_sources_it_never_reached(night, last):
    """``last`` is the source under way when the time ran out, or none was."""
    sources = {"national_budget": dict(ours=1000, theirs=1912)}
    sources.update({"debt_timeline": last} if last else {"national_gdp": dict(theirs=100)})
    code, jobs = night(**sources, fiscal_summary={}, population={})
    assert code == 0
    unread = [name for name, job in jobs.items() if job.errors]
    assert unread == (["debt_timeline"] if last else []) + ["fiscal_summary", "population"]
    assert all("went on waiting for outside sites" in jobs[name].errors[0] for name in unread)
    report, plan = grade(jobs)
    assert (report["classification"], report["cache_eligible"]) == ("complete_with_gaps", True), report["refusals"]
    assert selected_with(report, plan, "success")


def test_a_night_used_up_by_our_own_work_still_fails(night):
    code, jobs = night(national_budget=dict(ours=2000, theirs=1000), fiscal_summary={})
    assert code == 1 and jobs["fiscal_summary"].status.value == "failed"
    assert KEY not in jobs["fiscal_summary"].meta


def test_audits_that_never_began_still_fail_the_night(night):
    code, jobs = night(national_budget=dict(theirs=3000), audits={}, population={})
    assert code == 1 and jobs["audits"].status.value == "failed" and kept_through_outage(jobs["population"])


@pytest.mark.parametrize("forge", [
    lambda job: job.meta.update(source_mode="partial"),
    lambda job: setattr(job, "items_processed", 1),
    lambda job: setattr(job, "domain", "audits"),
    lambda job: job.meta[KEY].append(dict(job.meta[KEY][0])),
])
def test_a_slow_site_excuses_nothing_that_was_written(night, forge):
    _, jobs = night(fiscal_summary=dict(theirs=600, stopped=True))
    job = jobs["fiscal_summary"]
    forge(job)
    assert not kept_through_outage(job)


# ── Saved reports for a new release ───────────────────────────────────────────


@pytest.fixture
def first_night(tmp_path, night):
    """A night that downloads the report, and what our private store then holds."""
    client = _client_wrapper(_FakeClient(lambda _asked: _FakeStream(WHOLE)))
    folder = tmp_path / "old release"
    get(client, folder)
    sidecar = pdf_download.cached_pdf_meta(folder, URL)
    _, jobs = night(pending_bills=dict(uses=sidecar))
    assert [row["url"] for row in jobs["pending_bills"].meta["saved_reports"]] == [URL]
    with night.maker() as db:
        return client.receipt_store, saved_reports.recorded(db), sidecar


def back(entries, store, folder, ttl_seconds=30 * 86_400, **more):
    return saved_reports.restore(entries, store, folder, ttl_seconds=ttl_seconds, **more)


def no_site():
    return _client_wrapper(_FakeClient(lambda _asked: pytest.fail("the publisher was asked")))


def test_a_new_release_starts_with_the_reports_of_the_last_one(tmp_path, first_night):
    store, entries, sidecar = first_night
    folder = tmp_path / "new release"
    assert back(entries, store, folder)["restored"] == 1
    assert get(no_site(), folder).read_bytes() == WHOLE
    again = pdf_download.cached_pdf_meta(folder, URL)
    # The publisher's date and file name, not tonight's: it expires when it would have.
    assert (again["created_at"], again["fingerprint"]) == (sidecar["created_at"], FILE)
    assert back(entries, store, folder)["already_here"] == 1
    # And the night that used it passes it on to the release after.
    assert saved_reports.take() == entries


def test_a_report_replaced_since_is_downloaded_again(tmp_path, first_night):
    store, entries, _ = first_night
    folder, site = tmp_path / "new", _FakeClient(lambda _asked: _FakeStream(WHOLE))
    back(entries, store, folder)
    get(_client_wrapper(site), folder, fingerprint=FILE.replace("5", "6"))
    assert site.ranges == [None]


def test_what_cannot_be_trusted_is_left_for_the_night_to_download(tmp_path, first_night):
    store, entries, _ = first_night
    folder = tmp_path / "new"
    assert back(entries, store, folder, ttl_seconds=0)["too_old"] == 1
    assert back(entries, store, folder, max_seconds=0)["not_read"] == 1
    good = dict(store.bodies)
    store.bodies = {digest: WHOLE.replace(b"x", b"y") for digest in good}
    assert back(entries, store, folder)["not_read"] == 1
    store.bodies = {}
    assert back(entries, store, folder)["not_read"] == 1
    assert not list(folder.glob("*.pdf"))


@pytest.mark.parametrize("change", [
    {"restored_from": "receipt_store"}, {"restored_from": "county_archive"}, {"sha256": None}, {"sha256": "x" * 64},
    {"url": "http://cob.go.ke/a.pdf"}, {"bytes": 0}, {"bytes": True}, {"created_at": float("nan")}, {"fingerprint": 5}])
def test_private_or_unidentified_copies_are_not_written_down(change):
    good = {"url": URL, "sha256": "a" * 64, "bytes": 10, "created_at": 1.0, "fingerprint": None}
    saved_reports.note({**good, **change})
    assert saved_reports.take() == []
    saved_reports.note(good)
    assert saved_reports.take() == [good]


def test_reports_are_written_down_when_their_source_is_stopped(night):
    entry = {"url": URL, "sha256": "a" * 64, "bytes": 10, "created_at": 1.0, "fingerprint": FILE}
    _, jobs = night(counties_budget=dict(ours=600, stopped=True, uses=entry), imf_weo={})
    assert jobs["counties_budget"].meta["saved_reports"] == [entry]
    assert "saved_reports" not in jobs["imf_weo"].meta


def test_a_night_never_fails_for_want_of_saved_reports(monkeypatch, capsys):
    import database

    monkeypatch.setattr(database, "SessionLocal", lambda: (_ for _ in ()).throw(OSError("postgresql://secret")))
    assert saved_reports.main() == 0
    said = capsys.readouterr().out
    assert "OSError" in said and "secret" not in said


def test_the_nightly_brings_them_back_before_it_starts():
    import yaml
    from _repo_tree import REPO_ROOT

    steps = yaml.safe_load((REPO_ROOT / ".github/workflows/seed.yml").read_text())["jobs"]["seed"]["steps"]
    at = next(i for i, step in enumerate(steps) if "seeding.saved_reports" in step.get("run", ""))
    ids = [step.get("id") for step in steps]
    assert ids.index("restore_pdfs") < at < ids.index("native_boundary") < ids.index("cli")
    # A forced fresh download must stay one.
    assert "SEED_PLAN_REACQUIRE_PENDING_BILLS_PDF" in steps[at]["if"]


def test_our_copies_of_public_reports_may_go_into_the_shared_cache(tmp_path, first_night):
    import importlib.util

    from _repo_tree import REPO_ROOT

    spec = importlib.util.spec_from_file_location("drop", REPO_ROOT / ".github/scripts/drop_private_pdf_copies.py")
    drop = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(drop)
    store, entries, _ = first_night
    back(entries, store, tmp_path / "new")
    assert drop.drop(tmp_path / "new") == 0


# ── Who goes first ────────────────────────────────────────────────────────────


def turn(maker, domain, day, *, read, **meta):
    import uuid

    at = datetime.now(timezone.utc) - timedelta(days=30 - day)
    with maker() as db:
        job = IngestionJob(domain=domain, status="COMPLETED", dry_run=False, started_at=at.replace(tzinfo=None),
                           meta={"source_mode": "live" if read else "refused",
                                 "refresh_completion": {"complete": read}, **meta})
        db.add(job)
        db.flush()
        db.add(SeedingDomainClaim(id=uuid.uuid4(), domain=domain, kind="native", acquired_at=at, entered_at=at,
                                  entry_id=uuid.uuid4(), returned_at=at, released_at=at, job_id=job.id))
        db.commit()


def test_the_source_unread_for_longest_goes_first(night):
    """30 December 2026: the summary was last in line, and last read on the 23rd."""
    names = ["revenue_by_source", "pending_bills", "counties_budget", "learning_hub", "fiscal_summary"]
    for position, name in enumerate(names):
        turn(night.maker, name, 22 + position / 10, read=True)
        turn(night.maker, name, 28 + position / 10, read=name not in ("fiscal_summary", "learning_hub"),
             **({"source_mode": "fixture", "source_fallback_reason": "no_live_source"} if name == "learning_hub" else {}))
    order = fair_progress.admission_order(night.maker, names)
    assert order == ["fiscal_summary", *names[:4]]
    # Only one is moved: another source missing its turn waits for its own.
    turn(night.maker, "counties_budget", 29, read=False)
    assert fair_progress.admission_order(night.maker, names) == [
        "fiscal_summary", "revenue_by_source", "pending_bills", "learning_hub", "counties_budget"]
    turn(night.maker, "fiscal_summary", 29.5, read=True)
    assert fair_progress.admission_order(night.maker, names) == [
        "counties_budget", "revenue_by_source", "pending_bills", "learning_hub", "fiscal_summary"]


def test_an_unreadable_history_leaves_the_rotation_alone(night, monkeypatch):
    names = ["pending_bills", "fiscal_summary"]
    for position, name in enumerate(names):
        turn(night.maker, name, 20 + position, read=False)
    assert fair_progress.admission_order(night.maker, names) == names
    calls = []

    def once():
        calls.append(1)
        if len(calls) > 1:
            raise OSError("connection lost")
        return night.maker()

    assert fair_progress.admission_order(once, names) == names
