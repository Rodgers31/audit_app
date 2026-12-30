"""One silent publisher must not hold back what every other publisher gave us.

On 25 December 2026 cob.go.ke timed out. ``stalled_projects`` wrote nothing and
kept its rows, as it should, and that one gap stopped the refresh of every page.
On the 27th the same site was up and gave our machine another page for every
address, and the same thing happened. A source that answered and could not be
read must still stop it.
"""
import argparse
import copy
from datetime import datetime, timezone
from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from models import Base, Country, IngestionJob
from refresh_eligibility_fixture import execution_fixture, needs_fixture
from seeding import cli, freshness, publisher_outage
from seeding.config import SeedingSettings
from seeding.current_run import classify, plan_identity
from seeding.http_client import PdfDownloadError, PdfDownloadIncomplete
from seeding.publisher_outage import KEY, TurnedAway, kept_through_outage, no_answer, what_it_said
from seeding.source_plan import SourcePlan
from seeding.staleness import check_ingestion_freshness, hollow_run_findings

REQUEST = httpx.Request("GET", "https://publisher.example/report")
TIMEOUT = httpx.ConnectTimeout("_ssl.c:994: The handshake operation timed out", request=REQUEST)


def answered(code):
    return httpx.HTTPStatusError(f"HTTP {code}", request=REQUEST, response=httpx.Response(code, request=REQUEST))


def caused_by(cause):
    outer = RuntimeError("wrapped")
    outer.__cause__ = cause
    return outer


@pytest.mark.parametrize("exc,kind", [
    (TIMEOUT, "ConnectTimeout"),
    (httpx.TimeoutException("body recovery deadline exhausted"), "TimeoutException"),
    (httpx.ConnectError("[SSL: CERTIFICATE_VERIFY_FAILED] certificate has expired"), "ConnectError"),
    (httpx.RemoteProtocolError("peer closed connection"), "RemoteProtocolError"),
    (PdfDownloadIncomplete("download stalled at 0 bytes", bytes_downloaded=0), "PdfDownloadIncomplete"),
    (answered(502), "HTTP 502"), (caused_by(answered(503)), "HTTP 503"), (caused_by(TIMEOUT), "ConnectTimeout"),
    (answered(403), "HTTP 403"), (answered(401), "HTTP 401"), (caused_by(answered(429)), "HTTP 429"),
    (TurnedAway("another page"), "TurnedAway"),
    (answered(404), None), (answered(410), None), (answered(307), None), (caused_by(answered(404)), None),
    (PdfDownloadError("downloaded content is not a PDF"), None), (ValueError("timed out"), None), (None, None),
])
def test_only_silence_counts_and_the_error_text_never_decides(exc, kind):
    assert no_answer(exc) == kind


class Publisher:
    """Every request meets the same end, or the one its address has."""

    receipt_store = None

    def __init__(self, end):
        self.end = end

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def get(self, url="", *_, **__):
        end = self.end(url) if callable(self.end) else self.end
        if isinstance(end, Exception):
            raise end
        return end

    head = download_to_file = get


@pytest.fixture
def nightly(tmp_path, monkeypatch):
    """Run one real domain through the real command, and give back its exit code and job."""
    engine = create_engine(f"sqlite:///{tmp_path / 'night.db'}")
    Base.metadata.create_all(engine)
    maker = sessionmaker(bind=engine)
    with maker() as db:
        db.add(Country(iso_code="KEN", name="Kenya", currency="KES", timezone="Africa/Nairobi",
                       default_locale="en-KE"))
        db.commit()
    monkeypatch.setattr(cli, "SessionLocal", maker)
    cli.load_builtin_domains()
    settings = SeedingSettings(_env_file=None, cache_path=tmp_path / "cache", storage_path=tmp_path / "store",
                               total_timeout_seconds=0, http_cache_enabled=False)

    def run(domain, end):
        import importlib

        module = importlib.import_module(f"seeding.domains.{domain}")
        monkeypatch.setattr(module, "create_http_client", lambda *_a, **_k: Publisher(end))
        code = cli.run_seed_command(argparse.Namespace(domain=[domain], all=False, dry_run=False, since=None), settings)
        with maker() as db:
            job = db.execute(select(IngestionJob).where(IngestionJob.domain == domain)
                             .order_by(IngestionJob.id.desc())).scalars().first()
            db.expunge(job)
        return code, job

    yield run
    engine.dispose()


SILENT_DOMAINS = ["stalled_projects", "counties_budget", "county_officials", "imf_weo", "national_debt", "pending_bills"]


@pytest.mark.parametrize("domain", SILENT_DOMAINS)
def test_a_domain_whose_publisher_is_silent_keeps_its_rows_and_the_command_succeeds(nightly, domain):
    code, job = nightly(domain, TIMEOUT)
    assert (code, job.items_processed, job.items_created, job.items_updated) == (0, 0, 0, 0), (job.errors, job.meta)
    assert job.errors and [row["error"] for row in job.meta[KEY]] == job.errors
    assert kept_through_outage(job)
    findings = hollow_run_findings([job])
    assert [f.level for f in findings] == ["WARN"] and "did not answer (ConnectTimeout)" in str(findings[0])


@pytest.mark.parametrize("domain", SILENT_DOMAINS)
def test_a_publisher_that_answered_badly_still_fails_the_command(nightly, domain):
    code, job = nightly(domain, answered(404))
    # Pending bills has always counted the 18 lines of its file as read; the
    # gate below, not the exit code, is what refuses them.
    assert code == (0 if domain == "pending_bills" else 1)
    assert not kept_through_outage(job), (job.errors, job.meta)
    assert [f.level for f in hollow_run_findings([job])] == ["FAIL"]


CONTROLLER_OF_BUDGET = ["stalled_projects", "counties_budget", "national_budget", "pending_bills"]
BLOCKED = httpx.Response(200, request=REQUEST, text=(
    "<html><head><title>One moment, please...</title><script>go('9f8e7d6c5b4a39281706')</script></head>"
    "<body><p>Your address 203.0.113.77 was refused.</p> Reference 9f8e7d6c5b4a39281706</body></html>"))


@pytest.mark.parametrize("end", [answered(403), BLOCKED], ids=["refused", "another page"])
@pytest.mark.parametrize("domain", CONTROLLER_OF_BUDGET)
def test_a_site_that_turns_us_away_is_a_gap_and_the_command_succeeds(nightly, domain, end):
    """27 December 2026: the site was up, and served every machine but the one that loads the data."""
    def that_night(url):
        return end if "cob.go.ke" in url else answered(502)

    nightly(domain, that_night)  # The rows it holds, which that night must leave alone.
    code, job = nightly(domain, that_night)
    assert (code, job.items_created, job.items_updated) == (0, 0, 0), (job.errors, job.meta)
    assert kept_through_outage(job), (job.errors, job.meta)
    assert [f.level for f in hollow_run_findings([job])] == ["WARN"]


@pytest.mark.parametrize("domain", CONTROLLER_OF_BUDGET)
def test_the_publishers_own_page_with_no_report_on_it_is_an_answer(nightly, domain):
    """They may have moved the reports, and then our reading is what needs fixing."""
    page = httpx.Response(200, request=REQUEST, text=(
        "<html><title>County Reports &#8211; Office of the Controller of Budget</title>We have moved</html>"))
    code, job = nightly(domain, page)
    assert KEY not in job.meta or not kept_through_outage(job)
    assert [f.level for f in hollow_run_findings([job])] == ["FAIL"]


def test_what_a_refused_page_said_is_kept_without_addresses_or_ids():
    said = what_it_said(BLOCKED)
    assert "HTTP 200" in said and "One moment, please..." in said and "was refused" in said
    assert "203.0.113.77" not in said and "9f8e7d6c5b4a39281706" not in said and "go(" not in said


def test_a_refusal_is_written_down_by_the_client_itself(caplog):
    from seeding.http_client import SeedingHttpClient

    settings = SeedingSettings(_env_file=None, http_cache_enabled=False, max_retries=1)
    with SeedingHttpClient(settings=settings) as client:
        site = httpx.Client(transport=httpx.MockTransport(
            lambda _request: httpx.Response(403, text="<title>403 Forbidden</title><h1>Access denied</h1>")))
        client._client_for = lambda _url: site
        with pytest.raises(httpx.HTTPStatusError):
            client.get("https://publisher.example/list")
    assert "https://publisher.example/list turned us away: HTTP 403" in caplog.text
    assert "403 Forbidden" in caplog.text and "Access denied" in caplog.text


@pytest.mark.parametrize("failures,kept", [((TIMEOUT, answered(502)), True), ((TIMEOUT, answered(403)), True),
                                          ((TIMEOUT, answered(404)), False), ((answered(404), TIMEOUT), False)])
def test_one_missing_page_among_the_failures_means_the_publisher_answered(failures, kept):
    freshness.reset("national_budget")
    assert publisher_outage.note("national_budget", *failures) is kept
    assert bool(freshness.get_no_answer("national_budget")) is kept


@pytest.mark.parametrize("annual,latest,kept", [
    (PdfDownloadIncomplete("stalled", bytes_downloaded=0), None, True),
    (TIMEOUT, answered(502), True),
    (TIMEOUT, ValueError("no table"), False),
    (ValueError("no table"), None, False),
])
def test_national_budget_reports_that_never_arrived_are_told_from_unreadable_ones(monkeypatch, annual, latest, kept):
    from seeding.domains.national_budget import fetcher

    def fail(exc):
        def call(*_a, **_k):
            raise exc
        return call

    freshness.reset("national_budget")
    page = httpx.Response(200, request=REQUEST, text="<title>Office of the Controller of Budget</title>")
    report = SimpleNamespace(url="https://cob.go.ke/download/annual", fiscal_year="FY 2025/26")
    monkeypatch.setattr(fetcher, "discover_latest_annual_ng_birr", lambda *_: report)
    monkeypatch.setattr(fetcher, "_discover_latest_ng_birr_pdf",
                        lambda *_: "https://cob.go.ke/download/q1" if latest else report.url)
    monkeypatch.setattr(fetcher, "_fetch_annual_sector_expenditure", fail(annual))
    monkeypatch.setattr(fetcher, "_download_and_parse_ng_pdf", fail(latest))
    monkeypatch.setattr(fetcher, "_load_fixture", lambda *_: [])
    fetcher.fetch_national_budget_payload(Publisher(page), SeedingSettings(_env_file=None))
    assert bool(freshness.get_no_answer("national_budget")) is kept


# ── what the night's report does with it ──────────────────────────────────────

ERROR = "refused (download_incomplete): 0 bytes on disk; resumes next run"


def silent_job(domain="stalled_projects", **changes):
    jobs, _, context = execution_fixture()
    job = jobs[0]
    plan = SourcePlan((domain,), False, False)
    context["planned_identity"] = plan_identity(plan)
    job.domain, job.status, job.errors = domain, "completed_with_errors", [ERROR]
    job.items_processed = job.items_created = job.items_updated = 0
    job.meta = {"source_mode": "refused", "source_fallback_reason": "download_incomplete",
                "execution_plan": {"planned_domains": [domain], "execution_order": [domain]},
                KEY: [{"kind": "PdfDownloadIncomplete", "error": ERROR}]}
    meta = changes.pop("meta", {})
    job.meta.update(meta)
    for name, value in changes.items():
        setattr(job, name, value)
    return job, plan, context


def selected_with(report, plan, result):
    import json

    from test_refresh_eligibility import selected

    needs = needs_fixture()
    needs["source_plan"]["outputs"].update(domains=json.dumps(list(plan.domains)), plan_sha256=report["plan_sha256"])
    needs["seed"]["result"] = result
    needs["seed"]["outputs"].update(report=json.dumps(report), plan_sha256=report["plan_sha256"],
                                    classification=report["classification"])
    return selected(needs)


def test_a_silent_publisher_lets_the_pages_refresh_and_is_named_in_the_report():
    job, plan, context = silent_job()
    report = classify([job], plan, context)
    assert (report["classification"], report["cache_eligible"], report["refusals"]) == ("complete_with_gaps", True, [])
    row = report["jobs"][0]
    assert (row["publisher_unavailable"], row["source_mode"], row["processed"], row["error_count"]) == (
        True, "refused", 0, 1)
    assert selected_with(report, plan, "success")
    for field, value in (("publisher_unavailable", "true"), ("created", 1), ("error_count", 0),
                         ("status", "completed"), ("source_mode", "live"), ("required_completion", "incomplete")):
        forged = copy.deepcopy(report)
        forged["jobs"][0][field] = value
        assert not selected_with(forged, plan, "success"), field
    unnamed = copy.deepcopy(report)
    del unnamed["jobs"][0]["publisher_unavailable"]
    assert not selected_with(unnamed, plan, "success")
    for grade in ("complete", "required_source_incomplete"):
        assert not selected_with({**report, "classification": grade}, plan, "success"), grade
    assert not selected_with(report, plan, "failure")


@pytest.mark.parametrize("changes", [
    {"errors": [ERROR, "Write failed: connection closed"]},
    {"errors": ["Parse failed: no table"]},
    {"errors": []},
    {"items_processed": 5, "items_updated": 5},
    {"status": "failed"},
    {"status": "completed"},
    {"meta": {"source_mode": "live"}},
    {"meta": {"source_mode": "unknown"}},
    {"meta": {KEY: None}},
    {"meta": {KEY: []}},
    {"meta": {KEY: [{"kind": "ValueError: no table", "error": ERROR}]}},
    {"meta": {KEY: [{"kind": "HTTP 404", "error": ERROR}]}},
    {"meta": {KEY: [{"kind": "ConnectTimeout", "error": None}]}},
    {"meta": {KEY: [{"kind": "ConnectTimeout", "error": ERROR, "note": "trust me"}]}},
    {"meta": {KEY: [{"kind": "ConnectTimeout", "error": ERROR}] * 2}},
], ids=str)
def test_anything_beyond_the_silence_still_stops_the_refresh(changes):
    job, plan, context = silent_job(**copy.deepcopy(changes))
    report = classify([job], plan, context)
    assert (report["classification"], report["cache_eligible"]) == ("unsafe", False)
    assert "FAIL" in [f.level for f in hollow_run_findings([job])] or job.status == "failed" or changes.get(
        "meta", {}).get("source_mode") == "live"


@pytest.mark.parametrize("domain", ["audits", "fiscal_summary"])
def test_the_audits_and_the_fiscal_summary_answer_for_their_own_gaps(domain):
    job, plan, context = silent_job(domain, meta={"refresh_completion": {"complete": False}})
    assert not kept_through_outage(job)
    assert classify([job], plan, context)["cache_eligible"] is False


def test_a_source_that_answered_beside_a_silent_one_counts():
    """World Bank gave GDP and timed out on poverty: 11 and 19 December 2026."""
    job, plan, context = silent_job("national_gdp", items_processed=66, items_updated=3, meta={
        "source_mode": "partial", "source_fallback_reason": "poverty_fetch_failed"})
    report = classify([job], plan, context)
    assert (report["classification"], report["cache_eligible"]) == ("complete_with_gaps", True)
    assert selected_with(report, plan, "success")


def pending_job(national, counties, *, errors, mode):
    parts = {"national": {"records": national, "accepted_records": national, "complete": national > 0, "mode": "live"},
             "counties": {"records": counties, "accepted_records": counties, "complete": counties > 0}}
    total = national + counties
    return silent_job("pending_bills", items_processed=total, items_updated=total, errors=errors, meta={
        "source_mode": mode, "source_fallback_reason": "pending_bills_components_incomplete",
        "refresh_completion": {"complete": False}, "refresh_components": parts,
        KEY: [{"kind": "ConnectTimeout", "error": e} for e in errors]})


@pytest.mark.parametrize("national,counties,errors,mode", [
    (2, 0, ["County pending bills not read: timed out"], "partial"),
    (0, 46, ["Fetch failed: timed out"], "partial"),
    (0, 0, ["Fetch failed: timed out", "County pending bills not read: timed out"], "refused"),
])
def test_pending_bills_with_a_silent_half_are_a_gap_and_not_a_failed_night(national, counties, errors, mode):
    job, plan, context = pending_job(national, counties, errors=errors, mode=mode)
    report = classify([job], plan, context)
    assert (report["classification"], report["cache_eligible"]) == ("complete_with_gaps", True), report
    assert report["jobs"][0]["required_completion"] == "incomplete"
    assert selected_with(report, plan, "success") and not selected_with(report, plan, "failure")


@pytest.mark.parametrize("break_it", [
    lambda job: job.meta["refresh_components"]["counties"].update(records=46),
    lambda job: job.meta["refresh_components"]["national"].update(accepted_records=1),
    lambda job: job.meta["refresh_components"]["national"].update(complete=False),
    lambda job: job.meta["refresh_components"].pop("counties"),
    lambda job: job.meta.update(source_mode="refused"),
    lambda job: setattr(job, "items_updated", 1),
])
def test_pending_bills_halves_must_add_up(break_it):
    job, plan, context = pending_job(2, 0, errors=["County pending bills not read: timed out"], mode="partial")
    break_it(job)
    assert classify([job], plan, context)["cache_eligible"] is False


# ── Treasury ──────────────────────────────────────────────────────────────────
#
# Its site has answered 502 since 24 December 2026. The fiscal summary names the
# parts it is short of; these check that only Treasury's silence is excused.

FY = "FY 2022/23"
SILENT_TREASURY = {"budget": {"state": "unavailable"},
                   "revenue": {"state": "unavailable", "refreshed_years": [], "missing_years": [FY]},
                   "framework": {"state": "unavailable", "unreadable_editions": {},
                                 "unconfirmed_years": {FY: "no_current_edition_framework"}}}


def fiscal_job(parts=(), silent=("budget", "revenue", "framework")):
    jobs, plan, context = execution_fixture()
    job = next(job for job in jobs if job.domain == "fiscal_summary")
    job.meta["refresh_components"] = {**copy.deepcopy(SILENT_TREASURY), **dict(parts)}
    if silent:
        job.meta[KEY] = [{"kind": "HTTP 502", "error": part} for part in silent]
    return jobs, plan, context


def test_treasury_being_down_is_a_gap_and_not_a_failed_night():
    jobs, plan, context = fiscal_job()
    report = classify(jobs, plan, context)
    assert (report["classification"], report["cache_eligible"]) == ("complete_with_gaps", True), report
    assert [row["domain"] for row in report["jobs"] if row.get("publisher_unavailable")] == ["fiscal_summary"]
    assert selected_with(report, plan, "success") and not selected_with(report, plan, "failure")


READ = {"state": "live"}


@pytest.mark.parametrize("parts,silent", [
    ({}, ()),
    ({}, ("budget", "revenue")),
    ({}, ("budget", "framework")),
    ({"framework": {**SILENT_TREASURY["framework"], "unconfirmed_years": {FY: "edition_prints_no_tax_row"}}},
     ("budget", "revenue", "framework")),
    ({"framework": {**SILENT_TREASURY["framework"], "unreadable_editions": {"https://t/x.pdf": "refused:no_annex"}}},
     ("budget", "revenue", "framework")),
    ({"framework": {**SILENT_TREASURY["framework"],
                    "unconfirmed_years": {FY: "historical_treasury_sources_unconfirmed"}}},
     ("budget", "revenue", "framework")),
], ids=str)
def test_a_treasury_paper_we_could_not_read_still_ends_the_night_red(parts, silent):
    jobs, plan, context = fiscal_job(parts, silent)
    report = classify(jobs, plan, context)
    assert (report["classification"], report["cache_eligible"]) == ("required_source_incomplete", True), report
    assert selected_with(report, plan, "failure") and not selected_with(report, plan, "success")


def test_an_edition_that_never_came_is_treasurys_silence():
    parts = {"budget": READ, "framework": {**SILENT_TREASURY["framework"], "state": "partial",
                                           "unreadable_editions": {"https://t/x.pdf": "unreadable(ReadTimeout)"}}}
    jobs, plan, context = fiscal_job(parts, ("revenue", "framework"))
    assert classify(jobs, plan, context)["classification"] == "complete_with_gaps"


def test_our_own_gap_beside_an_outside_one_still_ends_the_night_red():
    jobs, plan, context = fiscal_job()
    pending = next(job for job in jobs if job.domain == "pending_bills")
    half = pending_job(2, 0, errors=["County pending bills not read: timed out"], mode="partial")[0]
    pending.status, pending.errors, pending.meta = half.status, half.errors, {
        **half.meta, "execution_plan": pending.meta["execution_plan"]}
    pending.items_processed = pending.items_updated = 2
    assert classify(jobs, plan, context)["classification"] == "complete_with_gaps"
    fiscal = next(job for job in jobs if job.domain == "fiscal_summary")
    del fiscal.meta[KEY]
    assert classify(jobs, plan, context)["classification"] == "required_source_incomplete"


@pytest.mark.parametrize("end,silent", [(answered(502), True), (answered(404), False)])
def test_the_fiscal_summary_records_which_parts_treasury_did_not_send(monkeypatch, end, silent):
    from seeding.domains.fiscal_summary import fetcher

    settings = SeedingSettings(_env_file=None)
    freshness.reset("fiscal_summary")
    assert fetcher._fetch_budget_estimates(Publisher(end), settings)[0] is None
    assert fetcher._fetch_revenue_estimates(Publisher(end), settings, "FY 2026/27")[0] is None
    assert fetcher._fetch_budget_summary_editions(Publisher(end), settings)[0] == []
    assert [row["error"] for row in freshness.get_no_answer("fiscal_summary")] == (
        ["budget", "revenue", "framework"] if silent else [])


@pytest.mark.parametrize("ends,silent", [
    ((answered(502), TIMEOUT), True), ((answered(502), ValueError("no table")), False)])
def test_one_edition_we_could_not_read_is_not_hidden_by_one_that_never_came(monkeypatch, tmp_path, ends, silent):
    from seeding import pdf_download
    from seeding.domains.fiscal_summary import fetcher

    links = "".join(f'<a href="https://www.treasury.go.ke/x/Budget-Summary-for-the-FY-{year}-Budget.pdf">x</a>'
                    for year in ("2031_32", "2032_33"))
    left = list(ends)

    def download(*_a, **_k):
        raise left.pop(0)

    monkeypatch.setattr(pdf_download, "get_or_download_pdf", download)
    freshness.reset("fiscal_summary")
    settings = SeedingSettings(_env_file=None, cache_path=tmp_path)
    fetcher._fetch_budget_summary_editions(Publisher(httpx.Response(200, request=REQUEST, text=links)), settings)
    assert not left
    assert bool(freshness.get_no_answer("fiscal_summary")) is silent


# ── the fourteen-day check ────────────────────────────────────────────────────

def night(day, *, silent):
    row = SimpleNamespace(domain="stalled_projects", dry_run=False, id=day,
                          started_at=datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0),
                          finished_at=None, status="completed", errors=[], items_processed=47, items_created=0,
                          items_updated=47, meta={"source_mode": "live"})
    from datetime import timedelta
    row.started_at -= timedelta(days=day)
    if silent:
        row.status, row.errors, row.items_processed, row.items_updated = "completed_with_errors", [ERROR], 0, 0
        row.meta = {"source_mode": "refused", "source_fallback_reason": "download_incomplete",
                    KEY: [{"kind": "PdfDownloadIncomplete", "error": ERROR}]}
    return row


class Window:
    def __init__(self, rows):
        self.rows = rows

    def query(self, *_):
        return self

    filter = query

    def all(self):
        return self.rows


def verdict(rows):
    return check_ingestion_freshness(Window(rows), domains=["stalled_projects"])[0]


def test_a_silent_publisher_never_holds_back_the_other_pages():
    """After a week the run turns red once the pages are refreshed: test_sources_read_this_week.py."""
    found = verdict([night(0, silent=True), night(1, silent=False)])
    assert found.level == "WARN" and "did not answer on the newest run (PdfDownloadIncomplete)" in found.message
    assert verdict([night(0, silent=False), night(1, silent=True)]).level == "OK"
    assert verdict([night(n, silent=True) for n in range(14)]).level == "WARN"
    unread = night(0, silent=True)
    del unread.meta[KEY]
    assert verdict([unread, night(1, silent=False)]).level == "FAIL"
