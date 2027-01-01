"""One source, read for the admin page: what it would change, and nothing saved that wasn't shown.

The command, its one job row and the database are real. Only the publishers are
made up: each source's own reader is given figures, or its download is.
"""
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

import database
from batch11_native_sources_fixture.owned_postgres import command_environment
from models import (
    BudgetLine, Country, DebtCategory, DebtTimeline, DocumentType, EconomicIndicator, Entity, EntityType, FiscalPeriod,
    FiscalSummary, GDPData, ImfWeoObservation, IngestionJob, Loan, PopulationData, PovertyIndex, QuestionCategory,
    QuickQuestion, RevenueBySource, SourceDocument,
)
from seeding import admin_run, cli, old_figures, registries, run_figures
from seeding.freshness import mark_fixture, mark_live, mark_partial, record_no_answer
from seeding.registries import load_builtin_domains
from seeding.run_records import add_run, add_switch, change_run, open_run, read_run, read_switches, runs
from seeding.source_plan import ADMIN_SOURCES, LEGACY_DOMAINS
from seeding.types import DomainRunResult
from services import admin_runs
from services.night_reasons import REASONS as NIGHT_REASONS, judge
from test_b17_opendata_native import BACKEND, opendata_url  # noqa: F401 - one PostgreSQL for all of these

SHA, GITHUB_RUN = "a" * 40, 456
DAY = datetime(2026, 6, 30)


@pytest.fixture
def pg(opendata_url, monkeypatch, tmp_path):  # noqa: F811
    name = "batch11_602_run_" + uuid4().hex
    admin = create_engine(opendata_url, isolation_level="AUTOCOMMIT")
    with admin.connect() as c:
        c.execute(text(f'CREATE DATABASE "{name}" TEMPLATE "{make_url(opendata_url).database}"'))
    url = make_url(opendata_url).set(database=name).render_as_string(hide_password=False)
    engine = create_engine(url)
    factory = sessionmaker(bind=engine, autoflush=False)
    monkeypatch.setattr(database, "SessionLocal", factory)
    monkeypatch.setattr(cli, "SessionLocal", factory)
    for key, value in {"SEED_STORAGE_PATH": "storage", "SEED_CACHE_PATH": "cache", "SEED_LOG_PATH": "seed.jsonl"}.items():
        monkeypatch.setenv(key, str(tmp_path / value))
    monkeypatch.setenv("SOCIAL_GENERATION_HOOK_ENABLED", "false")
    with factory() as db:
        db.add(Country(id=1, iso_code="KEN", name="Kenya", currency="KES", timezone="Africa/Nairobi", default_locale="en"))
        db.flush()
        db.add_all([
            Entity(id=1, country_id=1, type=EntityType.NATIONAL, canonical_name="National Government of Kenya", slug="kenya"),
            Entity(id=2, country_id=1, type=EntityType.COUNTY, canonical_name="Kisumu", slug="kisumu-county", meta={}),
            Entity(id=3, country_id=1, type=EntityType.COUNTY, canonical_name="Kiambu", slug="kiambu-county", meta={}),
            FiscalPeriod(id=1, country_id=1, label="FY2025/26", start_date=datetime(2025, 7, 1), end_date=DAY),
            SourceDocument(id=1, country_id=1, publisher="Made up", title="A report", url="https://example.invalid/a.pdf",
                           fetch_date=DAY, doc_type=DocumentType.REPORT)])
        db.commit()
        for table in ("entities", "fiscal_periods", "source_documents"):
            db.execute(text(f"SELECT setval(pg_get_serial_sequence('{table}', 'id'), 100)"))
        db.commit()
    load_builtin_domains()
    handlers = dict(registries.REGISTRY._handlers)
    try:
        yield SimpleNamespace(engine=engine, session=factory, url=url)
    finally:
        registries.REGISTRY._handlers.clear()
        registries.REGISTRY._handlers.update(handlers)
        engine.dispose()
        with admin.connect() as c:
            c.execute(text(f'DROP DATABASE "{name}" WITH (FORCE)'))
        admin.dispose()


def ask(pg, monkeypatch, source, kind="try", of=None, **more):
    """What the server writes before it asks GitHub, and what GitHub then hands to the load."""
    run_id = str(uuid4())
    with pg.session() as db:
        assert add_run(db, **{"id": run_id, "source": source, "kind": kind, "of_run": of, "asked_by": "owner",
                              "asked_at": datetime.now(timezone.utc), "release_sha": SHA, **more})
    for key, value in {"SEED_PLAN_ADMIN_RUN": run_id, "SEED_PLAN_DOMAIN": source, "GITHUB_SHA": SHA,
                       "SEED_PLAN_DRY_RUN": "true" if kind == "try" else "false", "GITHUB_RUN_ID": str(GITHUB_RUN)}.items():
        monkeypatch.setenv(key, value)
    return run_id


def row(pg, run_id):
    with pg.session() as db:
        return read_run(db, run_id)


def go(pg, monkeypatch, source, kind="try", of=None, **more):
    """The whole run, from being asked for to its result. GitHub is then done with it."""
    run_id = ask(pg, monkeypatch, source, kind, of, **more)
    assert admin_run.main(["--admit"]) == 0
    code = admin_run.main(["--execute", "seed", "--domain", source, "--dry-run" if kind == "try" else "--no-dry-run"])
    with pg.session() as db:
        change_run(db, run_id, over_at=datetime.now(timezone.utc))
    return code, row(pg, run_id)


def from_them(source):
    mark_live(source, detail="A made-up report")


def reads(monkeypatch, source, write, processed=2, errors=(), metadata=None, came=from_them):
    """Stand in for the source's own reader. ``write`` puts in the session what its report says."""
    def handler(session, settings, context):
        came(source)
        write(session)
        return DomainRunResult(domain=source, dry_run=context.dry_run, started_at=datetime.now(timezone.utc),
                               items_processed=processed, errors=list(errors), metadata=dict(metadata or {}))
    registries.REGISTRY._handlers[source] = handler


# ── Every source: a figure changed, one added, and the same again ────────────

def _first(db, model):
    return db.query(model).order_by(model.id).first()


def _change(model, field, value, added):
    def write(session):
        setattr(_first(session, model), field, value)
        session.add(added())
    return write


def _loan(lender, owed, kind, entity=1):
    return Loan(entity_id=entity, lender=lender, principal=owed, outstanding=owed, issue_date=DAY, currency="KES",
                debt_category=kind, source_document_id=1)


def _question(asked, right="A"):
    return QuickQuestion(question_text=asked, correct_answer=right, option_a="1", option_b="2", option_c="3", option_d="4",
                         category=QuestionCategory.BUDGET_BASICS, is_active=True)


def _budget(entity, category, budget):
    return BudgetLine(entity_id=entity, period_id=1, category=category, allocated_amount=budget, currency="KES",
                      source_document_id=1)


def _forecast(code, value):
    return ImfWeoObservation(country_code="KEN", indicator=code, year=2026, value=value, is_projection=True, vintage=DAY)


def _project(name, cost):
    return {"schema": 2, "source": {"as_of": "2026-06-30"}, "rows": [{"project_name": name, "estimated_value_kes": cost}]}


#: source: (what is held, what its report does to it, the one that changes as the page shows it)
HELD = {
    "counties_budget": (lambda: [_budget(2, "Health", 10)], _change(BudgetLine, "allocated_amount", 12, lambda: _budget(3, "Roads", 5)),
                        ("Kisumu", "Health", "2025/26", "Budget", "KES", "10.00", "12.00")),
    "national_budget": (lambda: [_budget(1, "Health", 10)], _change(BudgetLine, "allocated_amount", 12, lambda: _budget(1, "Roads", 5)),
                        ("National Government of Kenya", "Health", "2025/26", "Budget", "KES", "10.00", "12.00")),
    "economic_indicators": (
        lambda: [EconomicIndicator(indicator_type="inflation_rate_12m", indicator_date=DAY, value=4, unit="percent")],
        _change(EconomicIndicator, "value", 5, lambda: EconomicIndicator(
            indicator_type="inflation_rate_12m", indicator_date=datetime(2026, 7, 31), value=6, unit="percent")),
        ("Kenya", "Inflation over 12 months", "June 2026", "Figure", "percent", "4.00", "5.00")),
    "county_officials": (
        lambda: [], lambda session: [setattr(session.get(Entity, 2), "meta", {"governor": "B"}),
                                     setattr(session.get(Entity, 3), "meta", {"governor": "C"})],
        ("Kisumu", "Governor", None, "Governor", None, "A", "B")),
    "national_debt": (lambda: [_loan("World Bank", 10, None)], _change(Loan, "outstanding", 12, lambda: _loan("IMF", 5, None)),
                      ("National Government of Kenya", "World Bank", "June 2026", "Owed", "KES", "10.00", "12.00")),
    "pending_bills": (
        lambda: [_loan("Unpaid", 10, DebtCategory.PENDING_BILLS)],
        _change(Loan, "outstanding", 12, lambda: _loan("Unpaid, Kisumu", 5, DebtCategory.PENDING_BILLS, 2)),
        ("National Government of Kenya", "Unpaid", None, "Owed", "KES", "10.00", "12.00")),
    "debt_timeline": (
        lambda: [DebtTimeline(year=2024, external=1, domestic=2, total=3)],
        _change(DebtTimeline, "total", 4, lambda: DebtTimeline(year=2025, external=1, domestic=2, total=3)),
        ("Kenya", "Debt", "2024", "Owed in all", "KES", "3.00", "4.00")),
    "fiscal_summary": (
        lambda: [FiscalSummary(fiscal_year="FY2025/26", total_revenue=3)],
        _change(FiscalSummary, "total_revenue", 4, lambda: FiscalSummary(fiscal_year="FY2026/27", total_revenue=3)),
        ("Kenya", "Budget totals", "2025/26", "Income", "KES", "3.00", "4.00")),
    "revenue_by_source": (
        lambda: [RevenueBySource(fiscal_year="FY2025/26", revenue_type="VAT", amount_billion_kes=3)],
        _change(RevenueBySource, "amount_billion_kes", 4,
                lambda: RevenueBySource(fiscal_year="FY2025/26", revenue_type="Excise", amount_billion_kes=3)),
        ("Kenya", "VAT", "2025/26", "Collected", "KES billion", "3.00", "4.00")),
    "learning_hub": (lambda: [_question("What is a budget?")],
                     _change(QuickQuestion, "correct_answer", "B", lambda: _question("What is an audit?")),
                     ("Learn", "What is a budget?", None, "Right answer", None, "A", "B")),
    "national_gdp": (
        lambda: [GDPData(year=2024, gdp_value=3, currency="KES")],
        _change(GDPData, "gdp_value", 4, lambda: PovertyIndex(year=2024, poverty_headcount_rate=30)),
        ("Kenya", "Size of the economy", "2024", "Size", "KES", "3.00", "4.00")),
    "imf_weo": (lambda: [_forecast("NGDPD", 3)], _change(ImfWeoObservation, "value", 4, lambda: _forecast("NGDP_RPCH", 5)),
                ("Kenya", "Size of the economy", "2026", "Figure", "USD billion", "3", "4")),
}
HELD["population"] = (
    lambda: [PopulationData(year=2019, total_population=47_000_000)],
    _change(PopulationData, "total_population", 48_000_000, lambda: PopulationData(year=2020, total_population=49_000_000)),
    ("Kenya", "People", "2019", "All", "people", "47000000", "48000000"))


@pytest.fixture(autouse=True)
def no_census(monkeypatch):
    """The census has its own test below. It is never downloaded here."""
    from seeding.domains.population import census_counties

    monkeypatch.setattr(census_counties, "load_census_population", lambda *_, **__: census_counties.CensusLoadStats())


def hold(pg, source):
    with pg.session() as db:
        db.add_all(HELD[source][0]())
        if source == "county_officials":
            db.get(Entity, 2).meta = {"governor": "A"}
        db.commit()


def figures(pg, source):
    with pg.session() as db:
        return run_figures.READERS[source](db)


@pytest.mark.parametrize("source", sorted(HELD))
def test_a_try_says_what_would_change_and_a_load_saves_exactly_that(pg, monkeypatch, source):
    _, report, (place, what, period, label, unit, old, new) = HELD[source]
    hold(pg, source)
    reads(monkeypatch, source, report)
    before = figures(pg, source)

    code, tried = go(pg, monkeypatch, source)
    assert (code, tried["state"], tried["reason"], tried["github_run_id"]) == (0, "finished", None, GITHUB_RUN)
    result = tried["result"]
    assert (result["read"], result["same"], result["would_change"], result["refused"]) == (2, 0, 2, 0)
    assert result["counts"] == {"changed": 1, "added": 1, "gone": 0} and result["cant_tell"] is None
    changed, added = result["changes"]
    assert (changed["kind"], changed["place"], changed["what"], changed["period"]) == ("changed", place, what, period)
    part = next(part for part in changed["parts"] if part["label"] == label)
    assert (part["unit"], float(part["old"]) if unit else part["old"]) == (unit, float(old) if unit else old)
    assert (float(part["new"]) if unit else part["new"]) == (float(new) if unit else new)
    assert added["kind"] == "added" and all(part["old"] is None for part in added["parts"])
    assert figures(pg, source) == before, "a try changed a figure"

    code, loaded = go(pg, monkeypatch, source, "load", tried["id"])
    assert (code, loaded["state"]) == (0, "finished")
    assert loaded["changes_sha256"] == tried["changes_sha256"] and loaded["result"]["changes"] == result["changes"]
    after = figures(pg, source)
    assert len(after) == len(before) + 1
    with pg.session() as db:
        jobs = db.query(IngestionJob).filter(IngestionJob.domain == source).order_by(IngestionJob.id).all()
        assert [job.dry_run for job in jobs] == [True, False]
        assert [job.meta["admin_run_id"] for job in jobs] == [tried["id"], loaded["id"]]


def test_the_sources_with_a_reader_and_the_ones_seen_as_they_are_written_are_all_of_them():
    assert set(run_figures.READERS) - {"stalled_projects"} == set(HELD)
    assert set(HELD) | admin_run.SEEN_WHERE_WRITTEN | admin_run.CANT_TELL == set(ADMIN_SOURCES)


def test_the_same_report_again_changes_nothing(pg, monkeypatch):
    hold(pg, "debt_timeline")
    reads(monkeypatch, "debt_timeline", lambda session: None, processed=1)
    result = go(pg, monkeypatch, "debt_timeline")[1]["result"]
    assert (result["report"], result["read"], result["same"], result["would_change"]) == ("2024", 1, 1, 0)


def test_a_figure_that_goes_is_counted(pg, monkeypatch):
    hold(pg, "national_debt")
    reads(monkeypatch, "national_debt", lambda session: session.delete(_first(session, Loan)), processed=1)
    result = go(pg, monkeypatch, "national_debt")[1]["result"]
    assert result["counts"] == {"changed": 0, "added": 0, "gone": 1}
    assert result["changes"][0]["kind"] == "gone" and result["changes"][0]["parts"][0] == {
        "label": "Owed", "unit": "KES", "old": "10.00", "new": None}


# ── What isn't saved ─────────────────────────────────────────────────────────

def test_a_load_saves_nothing_when_the_report_changed_since_the_try(pg, monkeypatch):
    hold(pg, "debt_timeline")
    reads(monkeypatch, "debt_timeline", HELD["debt_timeline"][1])
    before, tried = figures(pg, "debt_timeline"), go(pg, monkeypatch, "debt_timeline")[1]
    reads(monkeypatch, "debt_timeline", lambda session: setattr(_first(session, DebtTimeline), "total", 9))
    code, loaded = go(pg, monkeypatch, "debt_timeline", "load", tried["id"])
    assert code == 1 and (loaded["state"], loaded["reason"], loaded["result"]) == ("failed", {"code": "report_changed"}, None)
    assert figures(pg, "debt_timeline") == before


def test_a_read_that_breaks_keeps_every_figure_and_no_raw_words(pg, monkeypatch):
    hold(pg, "debt_timeline")

    def breaks(session):
        _first(session, DebtTimeline).total = 9
        raise RuntimeError("postgresql://user:secret@host")
    before = figures(pg, "debt_timeline")
    reads(monkeypatch, "debt_timeline", breaks)
    code, tried = go(pg, monkeypatch, "debt_timeline")
    assert (code, tried["state"], tried["result"]) == (1, "failed", None) and tried["job_id"]
    assert "secret" not in json.dumps(tried, default=str)
    assert figures(pg, "debt_timeline") == before


def test_a_report_we_refused_part_of_says_how_much(pg, monkeypatch):
    hold(pg, "debt_timeline")
    reads(monkeypatch, "debt_timeline", lambda session: None, processed=3, errors=["one row"])
    result = go(pg, monkeypatch, "debt_timeline")[1]["result"]
    assert (result["read"], result["refused"], result["same"]) == (3, 1, None), "the same can't be told"


def our_own_copy(source):
    mark_fixture(source, reason="pdf_download_timeout")


def their_site_was_down(source):
    mark_partial(source, reason="one_part_unavailable")
    record_no_answer(source, kind="HTTP 503")


@pytest.mark.parametrize(("came", "why"), [(our_own_copy, "unknown"), (their_site_was_down, "publisher_down")])
@pytest.mark.parametrize("errors", [(), ("one part was not read",)])
@pytest.mark.parametrize("differs", [False, True])
def test_a_try_that_never_saw_their_report_is_failed_as_in_a_night(pg, monkeypatch, came, why, differs, errors):
    """No change then doesn't mean that the report hasn't changed, and a change is only our own old copy."""
    hold(pg, "debt_timeline")
    before = figures(pg, "debt_timeline")
    reads(monkeypatch, "debt_timeline", HELD["debt_timeline"][1] if differs else lambda session: None, came=came,
          errors=errors)
    tried = go(pg, monkeypatch, "debt_timeline")[1]
    assert (tried["state"], tried["result"], tried["changes_sha256"]) == ("failed", None, None), tried
    with pg.session() as db:
        job = db.get(IngestionJob, tried["job_id"])
        night = judge("debt_timeline", status=job.status.value, errors=job.errors, meta=job.meta, minutes=0)
        assert night[0] != "loaded" and night[1]["code"] == why
        assert admin_runs._why(db, tried) == night[1], "a run and a night say the same of one record"
        with pytest.raises(admin_runs.Refused, match="try_first"):
            admin_runs._may_be_loaded(tried, "debt_timeline", None, datetime.now(timezone.utc))
    assert figures(pg, "debt_timeline") == before


@pytest.mark.parametrize(("came", "why"), [(our_own_copy, "unknown"), (their_site_was_down, "publisher_down")])
def test_a_load_saves_nothing_when_their_site_went_down_after_the_try(pg, monkeypatch, came, why):
    """Our own copy can hold the very figures of the try."""
    hold(pg, "debt_timeline")
    before = everything(pg)
    reads(monkeypatch, "debt_timeline", HELD["debt_timeline"][1])
    tried = go(pg, monkeypatch, "debt_timeline")[1]
    reads(monkeypatch, "debt_timeline", HELD["debt_timeline"][1], came=came)
    loaded = go(pg, monkeypatch, "debt_timeline", "load", tried["id"])[1]
    assert (loaded["state"], loaded["reason"], loaded["result"]) == ("failed", {"code": why}, None), loaded
    with pg.session() as db:
        assert admin_runs._why(db, loaded)["text"] == NIGHT_REASONS[why], "in the night's own words"
    assert everything(pg) == before


def test_a_report_read_and_partly_refused_still_shows_what_would_change(pg, monkeypatch):
    hold(pg, "debt_timeline")
    reads(monkeypatch, "debt_timeline", HELD["debt_timeline"][1], errors=["one row"])
    tried = go(pg, monkeypatch, "debt_timeline")[1]
    assert (tried["state"], tried["result"]["would_change"], tried["result"]["refused"]) == ("finished", 2, 1)
    assert go(pg, monkeypatch, "debt_timeline", "load", tried["id"])[1]["state"] == "finished"


def test_the_questions_have_no_publisher_so_our_own_are_the_real_ones(pg, monkeypatch):
    hold(pg, "learning_hub")
    reads(monkeypatch, "learning_hub", HELD["learning_hub"][1],
          came=lambda source: mark_fixture(source, reason="no_live_source"))
    assert load(pg, monkeypatch, "learning_hub")["result"]["would_change"] == 2


def test_nothing_read_is_not_a_result(pg, monkeypatch):
    hold(pg, "debt_timeline")
    reads(monkeypatch, "debt_timeline", lambda session: None, processed=0, errors=["the site was silent"])
    assert go(pg, monkeypatch, "debt_timeline")[1]["state"] == "failed"


def test_the_audit_findings_can_be_tried_but_not_loaded(pg, monkeypatch):
    plan = {"mode": "discovery_only", "extraction": "not_requested", "publication": "not_requested"}
    reads(monkeypatch, "audits", lambda session: None, processed=0, metadata={"dry_run_plan": plan})
    tried = go(pg, monkeypatch, "audits")[1]
    assert tried["state"] == "finished" and tried["changes_sha256"] is None
    assert tried["result"]["cant_tell"] == "plan_only" and tried["result"]["would_change"] is None
    reads(monkeypatch, "audits", lambda session: pytest.fail("the findings were read"), processed=0)
    loaded = go(pg, monkeypatch, "audits", "load", tried["id"])[1]
    assert (loaded["state"], loaded["reason"]) == ("failed", {"code": "cant_tell_changes"})


def test_a_handed_in_file_is_refused_until_there_is_a_place_for_it(pg, monkeypatch):
    reads(monkeypatch, "debt_timeline", lambda session: pytest.fail("it was read anyway"))
    run = go(pg, monkeypatch, "debt_timeline", file_sha256="b" * 64)[1]
    assert (run["state"], run["reason"]) == ("failed", {"code": "file_not_ready"})


# ── Who may begin ────────────────────────────────────────────────────────────

@pytest.mark.parametrize("changed", [
    pytest.param({"SEED_PLAN_DOMAIN": "audits"}, id="another source"),
    pytest.param({"SEED_PLAN_DRY_RUN": "false"}, id="a load in place of a try"),
    pytest.param({"GITHUB_SHA": "b" * 40}, id="another release"),
    pytest.param({"SEED_PLAN_ADMIN_RUN": "7d8f2a10-3b5c-4e6f-8a9b-0c1d2e3f4a5b"}, id="an id we never made"),
    pytest.param({"SEED_PLAN_ADMIN_RUN": "' OR 1=1"}, id="not an id"),
    pytest.param({"GITHUB_RUN_ID": ""}, id="no run of GitHub's"),
])
def test_github_is_refused_what_the_server_didnt_ask_for(pg, monkeypatch, changed):
    run_id = ask(pg, monkeypatch, "debt_timeline")
    for key, value in changed.items():
        monkeypatch.setenv(key, value)
    assert admin_run.main(["--admit"]) != 0
    assert row(pg, run_id)["state"] == "asked"


@pytest.mark.parametrize("given", [
    pytest.param({"asked_at": datetime.now(timezone.utc) - timedelta(hours=1)}, id="long ago"),
    pytest.param({"github_run_id": 999}, id="another run of GitHub's"),
])
def test_a_run_asked_for_otherwise_doesnt_begin(pg, monkeypatch, given):
    ask(pg, monkeypatch, "debt_timeline", **given)
    assert admin_run.main(["--admit"]) == 1


def test_a_run_we_gave_up_can_never_begin(pg, monkeypatch):
    run_id = ask(pg, monkeypatch, "debt_timeline")
    with pg.session() as db:
        assert change_run(db, run_id, only_from=("asked",), state="not_started", over_at=datetime.now(timezone.utc))
    assert admin_run.main(["--admit"]) == 1
    assert admin_run.main(["--execute", "seed", "--domain", "debt_timeline", "--dry-run"]) == 2
    with pg.engine.connect() as c:
        assert not c.scalar(text("SELECT count(*) FROM ingestion_jobs"))


def test_only_one_run_is_open_at_a_time_whatever_its_source(pg, monkeypatch):
    first = ask(pg, monkeypatch, "debt_timeline")
    with pg.session() as db:
        again = {"kind": "try", "asked_by": "owner", "asked_at": datetime.now(timezone.utc), "release_sha": SHA}
        assert not add_run(db, id=str(uuid4()), source="audits", **again)
        assert open_run(db)["id"] == first
        change_run(db, first, over_at=datetime.now(timezone.utc))
        assert add_run(db, id=str(uuid4()), source="audits", **again)


# ── The sources whose own writer is different in a try ───────────────────────

def test_a_try_of_the_unpaid_bills_writes_them_to_compare(pg, monkeypatch):
    """Its writer only counts in a try, so the try would have said that nothing changes."""
    from seeding.domains import pending_bills
    from seeding.domains.pending_bills.fetcher import county_payables_payload
    from seeding.pdf_parsers import KENYAN_COUNTIES

    with pg.session() as db:
        db.query(Entity).filter(Entity.type == EntityType.COUNTY).delete()
        db.add_all(Entity(country_id=1, type=EntityType.COUNTY, canonical_name=f"{name} County", slug=name.lower()) for name in KENYAN_COUNTIES)
        db.commit()
    entries = [{"county": name, "status": "reported", "withheld_reason": None, "total_millions": "1.5",
                "executive_millions": "1.5", "assembly_millions": "0", "executive_status": "reported",
                "assembly_status": "reported", "as_at": "2026-06-30", "fiscal_year": "FY 2025/26", "table": "Table 2.10",
                "page": 51} for name in KENYAN_COUNTIES]
    payload = county_payables_payload(entries, "https://cob.go.ke/download/cbirr/?wpdmdl=1")
    monkeypatch.setattr(pending_bills, "_seed_national", lambda *_: (0, 0, 0))
    # The proof that the PDF is the publisher's has its own tests, on the real files.
    monkeypatch.setattr(pending_bills.writer, "require_stock_acquisition", lambda *_, **__: ("2026-06-30", "d" * 64))
    monkeypatch.setattr(pending_bills.fetcher, "fetch_county_payables_payload", lambda *_, **__: payload)
    tried = go(pg, monkeypatch, "pending_bills")[1]
    result = tried["result"]
    assert (result["read"], result["would_change"], result["counts"]["added"]) == (47, 47, 47), tried
    assert result["changes"][0]["parts"] == [{"label": "Owed", "unit": "KES", "old": None, "new": "1500000.00"}]
    assert not figures(pg, "pending_bills")


def test_a_try_of_the_imf_forecasts_writes_them_to_compare(pg, monkeypatch):
    from seeding.domains import imf_weo

    values = {"GGXWDG_NGDP": 67.3, "GGXCNL_NGDP": -5.7, "NGDPD": 119.3, "NGDP_RPCH": 4.6}

    def fetch(client, settings):
        mark_live("imf_weo", detail="made up")
        return {code: {"values": {code: {"KEN": {"2024": value}}}} for code, value in values.items()}
    monkeypatch.setattr(imf_weo.fetcher, "fetch_imf_weo", fetch)
    tried = go(pg, monkeypatch, "imf_weo")[1]
    assert (tried["result"]["read"], tried["result"]["counts"]["added"], tried["result"]["report"]) == (4, 4, None), tried
    assert not figures(pg, "imf_weo")


def test_a_try_of_the_county_budgets_counts_the_made_up_rows_that_go(pg, monkeypatch):
    from seeding.domains import counties_budget
    from seeding.domains.counties_budget.formula_rows import SHARES

    with pg.session() as db:
        db.add_all(_budget(2, name, 1_000_000 * share) for name, share in SHARES.items())
        db.commit()
    monkeypatch.setattr(counties_budget.fetcher, "fetch_budget_payload", lambda *_: [])
    monkeypatch.setattr(counties_budget.parser, "parse_budget_payload", lambda _: [])
    monkeypatch.setattr(counties_budget.writer, "persist_budget_records", lambda *_: SimpleNamespace(
        errors=[], processed=1, created=0, updated=0, skipped=0, superseded=0, qualification=None))
    tried = go(pg, monkeypatch, "counties_budget")[1]
    assert tried["result"]["counts"] == {"changed": 0, "added": 0, "gone": len(SHARES)}, tried
    assert len(figures(pg, "counties_budget")) == len(SHARES)


def test_a_try_of_the_population_reads_the_census_too(pg, monkeypatch):
    from seeding.domains.population import census_counties

    def census(session, client, settings, *, country_id):
        session.add(PopulationData(entity_id=2, year=2019, total_population=1_155_574))
        return census_counties.CensusLoadStats(processed=1, created=1)
    monkeypatch.setattr(census_counties, "load_census_population", census)
    reads(monkeypatch, "population", lambda session: None, processed=3)
    tried = go(pg, monkeypatch, "population")[1]
    assert (tried["result"]["read"], tried["result"]["would_change"]) == (4, 1), tried
    assert tried["result"]["changes"][0]["place"] == "Kisumu" and not figures(pg, "population")


def _stalled(monkeypatch, cost):
    from seeding.domains.stalled_projects import fetcher

    edition = {"url": "https://example.invalid/cob.pdf", "sha256": "c" * 64, "title": "Made up", "as_of": "2026-06-30",
               "fiscal_year": "FY2025/26", "period": "annual"}
    county = {"county": "Kisumu", "reconciliation": {"rows": 1}, "tables": [
        {"caption": "Table", "rows": [{"project_name": "A market", "source_page": 7, "estimated_value_kes": cost}]}]}

    def fetch(settings, client):
        mark_live("stalled_projects", detail="made up")
        return SimpleNamespace(ok=True, counties=[county], edition=edition, listing_newest=None, error=None)
    monkeypatch.setattr(fetcher, "fetch", fetch)


def test_the_stalled_projects_are_compared_before_their_writer_saves(pg, monkeypatch):
    _stalled(monkeypatch, 100)
    tried = go(pg, monkeypatch, "stalled_projects")[1]
    assert (tried["result"]["read"], tried["result"]["counts"]["added"], tried["result"]["report"]) == (1, 1, "June 2026"), tried
    assert not figures(pg, "stalled_projects")
    _stalled(monkeypatch, 200)
    refused = go(pg, monkeypatch, "stalled_projects", "load", tried["id"])[1]
    assert refused["reason"] == {"code": "report_changed"} and not figures(pg, "stalled_projects")
    _stalled(monkeypatch, 100)
    assert go(pg, monkeypatch, "stalled_projects", "load", tried["id"])[1]["state"] == "finished"
    assert [figure.what for figure in figures(pg, "stalled_projects").values()] == ["A market"]
    assert go(pg, monkeypatch, "stalled_projects")[1]["result"]["would_change"] == 0


# ── The two that are normally off, as GitHub starts them, on the publishers' own files ──

@pytest.mark.parametrize(("source", "fixture", "switch", "total"), [
    ("cra", "batch11_native_sources_fixture", "BATCH11_NATIVE_FIXTURE", 4),
    ("opendata", "b17_opendata_fixture", "B17_OPENDATA_FIXTURE", 2125),
])
def test_cra_and_opendata_are_turned_on_for_that_run_alone(pg, monkeypatch, tmp_path, source, fixture, switch, total):
    with pg.engine.begin() as c:
        c.execute(text("CREATE TABLE batch11_control(mode text); INSERT INTO batch11_control VALUES ('normal');"
                       "CREATE TABLE batch11_markers(stage text,claim_id uuid,command_id uuid)"))

    def plan(kind, of=None):
        run_id = ask(pg, monkeypatch, source, kind, of)
        env = {**command_environment(pg.url), switch: "true", "SEED_PLAN_EVENT": "workflow_dispatch",
               "PYTHONPATH": os.pathsep.join(str(BACKEND / part) for part in (f"tests/{fixture}", "tests", "")),
               "SUPABASE_URL": "https://owned.invalid", "SUPABASE_KEY": "inert", "SUPABASE_JWT_SECRET": "inert-only",
               **{key: os.environ[key] for key in ("SEED_PLAN_ADMIN_RUN", "SEED_PLAN_DOMAIN", "SEED_PLAN_DRY_RUN", "GITHUB_SHA",
                                                   "GITHUB_RUN_ID", "SEED_STORAGE_PATH", "SEED_CACHE_PATH", "SEED_LOG_PATH")}}
        for module, argument in (("seeding.admin_run", "--admit"), ("seeding.source_plan", "--execute")):
            done = subprocess.run([sys.executable, "-m", module, argument], cwd=BACKEND, env=env, capture_output=True,
                                  text=True, timeout=90)
            assert done.returncode == 0, done.stdout[-2000:] + done.stderr[-2000:]
        with pg.session() as db:
            change_run(db, run_id, over_at=datetime.now(timezone.utc))
        return row(pg, run_id)

    tried = plan("try")
    assert (tried["state"], tried["result"]["read"], tried["result"]["would_change"]) == ("finished", total, total)
    assert len(tried["result"]["changes"]) == min(total, 200) and tried["result"]["files"][0]["url"].startswith("https://")
    with pg.engine.connect() as c:
        assert not c.scalar(text("SELECT count(*) FROM extractions"))
    empty = everything(pg)
    loaded = plan("load", tried["id"])
    assert loaded["changes_sha256"] == tried["changes_sha256"]
    again = plan("try")["result"]
    assert (again["read"], again["same"], again["would_change"]) == (total, total, 0)
    back = plan("put_back", loaded["id"])
    assert (back["state"], back["result"]["counts"]["gone"]) == ("finished", total), back
    assert everything(pg) == empty, "the report it had added went too"
    assert not read_switches_of(pg), "the night never reads this one, so there is nothing to switch off"


def test_the_night_still_leaves_them_off():
    from seeding.source_plan import build_plan

    given = dict(event="workflow_dispatch", schedule="", dry_run="true", cra="false", opendata="false", discovery="false")
    with pytest.raises(ValueError):
        build_plan(domain="cra", **given)
    assert build_plan(domain="cra", admin_run=str(uuid4()), **given).domains == ("cra",)
    assert set(build_plan(event="schedule", schedule="0 2 * * 1-6", domain="", dry_run="false", cra="false",
                          opendata="false", discovery="false").domains) == set(LEGACY_DOMAINS)


def test_every_run_kept_is_over(pg, monkeypatch):
    """What the page waits for. A run left open would block every other one."""
    hold(pg, "debt_timeline")
    reads(monkeypatch, "debt_timeline", lambda session: None, processed=1)
    go(pg, monkeypatch, "debt_timeline")
    with pg.engine.connect() as c:
        assert not c.execute(runs.select().where(runs.c.over_at.is_(None))).all()


@pytest.mark.parametrize("stored, shown", [
    ("percent", "percent"), ("index_2010_100", None), ("KES_millions", "KES million"), ("KES_million", "KES million"),
    ("billion_KES", "KES billion"), ("persons", "people"), ("KES", "KES"), (None, None), ("some_new_code", "some new code")])
def test_a_unit_is_said_in_words_and_never_as_it_is_stored(stored, shown):
    assert run_figures.unit_in_words(stored) == shown


# ── The whole load ───────────────────────────────────────────────────────────

def test_the_whole_load_reads_every_source_that_is_on(pg, monkeypatch):
    """Through the night's own command, with one that breaks. Nothing is compared, and nothing is left open."""
    for source in LEGACY_DOMAINS:
        reads(monkeypatch, source, lambda session: None, processed=1)

    def broken(session, settings, context):
        raise RuntimeError("postgresql://secret")
    registries.REGISTRY._handlers["pending_bills"] = broken
    run_id = ask(pg, monkeypatch, "all", "load")
    assert admin_run.main(["--admit"]) == 0
    on = [source for source in LEGACY_DOMAINS if source != "audits"]
    command = ["--execute", "seed", *(word for source in on for word in ("--domain", source)), "--fair-progress", "--no-dry-run"]
    assert admin_run.main(command) == 1, "the night's own answer when one fails"
    done = row(pg, run_id)
    assert (done["state"], done["result"], done["reason"], done["job_id"]) == ("finished", None, None, None), done
    with pg.session() as db:
        kept = {job.domain: job.status.value for job in db.query(IngestionJob)}
        assert set(kept) == set(on) and kept["pending_bills"] == "failed"
        assert db.query(IngestionJob).first().meta["execution_plan"]["planned_domains"] == on


def test_a_whole_load_that_never_got_going_is_failed(pg, monkeypatch):
    run_id = ask(pg, monkeypatch, "all", "load")
    assert admin_run.main(["--admit"]) == 0
    monkeypatch.setattr(cli, "main", lambda command: 1)
    assert admin_run.main(["--execute", "seed", "--no-dry-run"]) == 1
    assert (row(pg, run_id)["state"], row(pg, run_id)["reason"]) == ("failed", {"code": "not_read"})


def test_the_database_takes_a_load_without_a_try_only_for_the_whole_load(pg):
    from sqlalchemy.exc import IntegrityError

    given = {"kind": "load", "asked_by": "owner", "asked_at": datetime.now(timezone.utc), "release_sha": SHA, "state": "asked"}
    with pg.engine.connect() as c:
        with pytest.raises(IntegrityError):
            c.execute(runs.insert().values(id=str(uuid4()), source="audits", **given))
        c.rollback()
        c.execute(runs.insert().values(id=str(uuid4()), source="all", **given))
        c.rollback()


def test_the_plan_of_the_whole_load_is_the_nights():
    from seeding.source_plan import build_plan

    given = dict(event="workflow_dispatch", schedule="", domain="all", cra="true", opendata="true", discovery="false",
                 admin_run=str(uuid4()))
    plan = build_plan(dry_run="false", switched_off="audits", **given)
    assert plan.domains == tuple(source for source in LEGACY_DOMAINS if source != "audits") and not plan.bootstrap
    assert build_plan(dry_run="false", **given).argv[-2:] == ["--fair-progress", "--no-dry-run"]
    with pytest.raises(ValueError):
        build_plan(dry_run="true", **given)
    with pytest.raises(ValueError):
        build_plan(dry_run="false", audits_review="oag-2542-20261026", **given)


# ── Putting the old figures back ─────────────────────────────────────────────

def everything(pg):
    """Every row of every table with figures, whole."""
    with pg.engine.connect() as c:
        return {table: dict(c.execute(text(f"SELECT id, to_jsonb(t)::text FROM {table} t")).all()) for table in old_figures.KEPT}


def read_switches_of(pg):
    with pg.session() as db:
        return [(row["source"], row["read_nightly"], row["changed_by"]) for row in read_switches(db)]


def load(pg, monkeypatch, source, report=None):
    """Tried, then loaded."""
    if report:
        reads(monkeypatch, source, report)
    tried = go(pg, monkeypatch, source)[1]
    loaded = go(pg, monkeypatch, source, "load", tried["id"])[1]
    assert loaded["state"] == "finished", loaded
    return loaded


@pytest.mark.parametrize("source", sorted(HELD))
def test_the_old_figures_go_back_exactly_and_the_night_stops_reading_it(pg, monkeypatch, source):
    hold(pg, source)
    before = everything(pg)
    loaded = load(pg, monkeypatch, source, HELD[source][1])
    assert everything(pg) != before and set(loaded["kept"]) == {"figures", "changes"}

    code, back = go(pg, monkeypatch, source, "put_back", loaded["id"])
    assert (code, back["state"], back["reason"]) == (0, "finished", None), back
    assert everything(pg) == before
    assert back["result"]["counts"] == {"changed": 1, "added": 0, "gone": 1} and back["result"]["would_change"] == 2
    assert [back["result"][name] for name in ("report", "read", "same", "cant_tell")] == [None] * 4, "nothing was read"
    first = lambda run: {part["label"]: (part["old"], part["new"]) for part in run["result"]["changes"][0]["parts"]}  # noqa: E731
    assert first(back) == {label: (new, old) for label, (old, new) in first(loaded).items()}, "the same figures, the other way round"
    assert read_switches_of(pg) == [(source, False, "owner")]
    with pg.session() as db:
        job = db.query(IngestionJob).order_by(IngestionJob.id.desc()).first()
        assert old_figures.was_put_back(job) and job.meta["put_back"] == {"run": back["id"], "load": loaded["id"]}


def test_a_figure_that_was_taken_out_comes_back_with_its_report(pg, monkeypatch):
    """The load made a report of its own, moved a figure to it and took another one out."""
    with pg.session() as db:
        db.add_all([DebtTimeline(year=2023, external=1, domestic=2, total=3, source_document_id=1),
                    DebtTimeline(year=2024, external=1, domestic=2, total=3, source_document_id=1)])
        db.commit()

    def report(session):
        document = SourceDocument(country_id=1, publisher="Made up", title="The new one", url="https://example.invalid/b.pdf",
                                  fetch_date=DAY, doc_type=DocumentType.REPORT)
        session.add(document)
        session.flush()
        session.query(DebtTimeline).filter_by(year=2023).delete()
        row = session.query(DebtTimeline).filter_by(year=2024).one()
        row.total, row.source_document_id = 9, document.id
    before = everything(pg)
    loaded = load(pg, monkeypatch, "debt_timeline", report)
    assert go(pg, monkeypatch, "debt_timeline", "put_back", loaded["id"])[1]["state"] == "finished"
    assert everything(pg) == before


def test_a_report_something_else_now_uses_stays(pg, monkeypatch):
    def report(session):
        session.add(SourceDocument(id=50, country_id=1, publisher="Made up", title="Shared", url="https://example.invalid/c.pdf",
                                   fetch_date=DAY, doc_type=DocumentType.REPORT))
        session.flush()
        session.add(DebtTimeline(year=2025, external=1, domestic=2, total=3, source_document_id=50))
    loaded = load(pg, monkeypatch, "debt_timeline", report)
    with pg.session() as db:
        db.add(FiscalSummary(fiscal_year="FY2025/26", total_revenue=3, source_document_id=50))
        db.commit()
    assert go(pg, monkeypatch, "debt_timeline", "put_back", loaded["id"])[1]["state"] == "finished"
    assert not figures(pg, "debt_timeline") and len(figures(pg, "fiscal_summary")) == 1
    assert 50 in everything(pg)["source_documents"]


def test_what_other_sources_know_about_a_county_stays_as_it_is_now(pg, monkeypatch):
    with pg.session() as db:
        db.get(Entity, 2).meta = {"governor": "A", "county_code": 42}
        db.commit()

    def report(session):
        session.get(Entity, 2).meta = {"governor": "B", "county_code": 42, "deputy_governor": "D"}
    loaded = load(pg, monkeypatch, "county_officials", report)
    with pg.session() as db:  # another source, since then
        kisumu = db.get(Entity, 2)
        kisumu.meta = {**kisumu.meta, "stalled_projects": {"rows": [1]}, "county_code": 43}
        db.commit()
    assert go(pg, monkeypatch, "county_officials", "put_back", loaded["id"])[1]["state"] == "finished"
    with pg.session() as db:
        assert db.get(Entity, 2).meta == {"governor": "A", "county_code": 43, "stalled_projects": {"rows": [1]}}


def _nothing_went_back(pg, monkeypatch, source, loaded, code="changed_since"):
    now = everything(pg)
    code_out, back = go(pg, monkeypatch, source, "put_back", loaded["id"])
    assert (back["state"], back["reason"], back["result"]) == ("failed", {"code": code}, None), back
    assert code_out == 1 and everything(pg) == now and not [row for row in read_switches_of(pg) if row[0] == source]


def test_figures_that_changed_again_since_are_left_alone(pg, monkeypatch):
    hold(pg, "debt_timeline")
    loaded = load(pg, monkeypatch, "debt_timeline", HELD["debt_timeline"][1])
    with pg.session() as db:  # the next night found a new report
        db.add(DebtTimeline(year=2026, external=1, domestic=2, total=3))
        db.commit()
    _nothing_went_back(pg, monkeypatch, "debt_timeline", loaded)


def test_the_same_report_read_again_by_the_night_doesnt_stand_in_the_way(pg, monkeypatch):
    hold(pg, "debt_timeline")
    before = figures(pg, "debt_timeline")
    loaded = load(pg, monkeypatch, "debt_timeline", HELD["debt_timeline"][1])
    with pg.session() as db:
        db.get(SourceDocument, 1).last_seen_at = datetime(2027, 1, 2)
        db.commit()
    assert go(pg, monkeypatch, "debt_timeline", "put_back", loaded["id"])[1]["state"] == "finished"
    assert figures(pg, "debt_timeline") == before


def test_rows_the_night_wrote_anew_are_left_alone(pg, monkeypatch):
    """The same figures in new rows. The old rows can't be told apart from them, so nothing goes back."""
    hold(pg, "debt_timeline")
    loaded = load(pg, monkeypatch, "debt_timeline", HELD["debt_timeline"][1])
    with pg.engine.begin() as c:
        c.execute(text("UPDATE debt_timeline SET id = id + 1000"))
    _nothing_went_back(pg, monkeypatch, "debt_timeline", loaded)


def test_a_report_it_renamed_that_is_gone_now_stops_it_too(pg, monkeypatch):
    """No figure shows it, so the figures alone would say that all is well."""
    hold(pg, "debt_timeline")
    with pg.session() as db:
        db.add(SourceDocument(id=51, country_id=1, publisher="Made up", title="Old name", url="https://example.invalid/d.pdf",
                              fetch_date=DAY, doc_type=DocumentType.REPORT))
        db.commit()

    def report(session):
        HELD["debt_timeline"][1](session)
        session.get(SourceDocument, 51).title = "New name"
    loaded = load(pg, monkeypatch, "debt_timeline", report)
    with pg.engine.begin() as c:
        c.execute(text("DELETE FROM source_documents WHERE id = 51"))
    _nothing_went_back(pg, monkeypatch, "debt_timeline", loaded)


def test_a_question_readers_have_answered_is_not_taken_out(pg, monkeypatch):
    loaded = load(pg, monkeypatch, "learning_hub", lambda session: session.add(_question("A new one?")))
    with pg.engine.begin() as c:
        c.execute(text("INSERT INTO users (id, email, hashed_password, roles, is_active) VALUES (1, 'a', 'b', '[]', true)")
                  if "hashed_password" in {column for column, in c.execute(text(
                      "SELECT column_name FROM information_schema.columns WHERE table_name = 'users'"))} else
                  text("INSERT INTO users (id, email, password_hash, display_name) VALUES (1, 'a', 'b', 'c')"))
        c.execute(text("INSERT INTO user_question_answers (user_id, question_id, selected_answer, is_correct) "
                       "SELECT 1, id, 'A', true FROM quick_questions"))
    _nothing_went_back(pg, monkeypatch, "learning_hub", loaded)


def test_a_load_whose_old_figures_cant_be_kept_is_not_saved(pg, monkeypatch):
    """It wrote in a table nobody told us about. The page promised a way back, so nothing is saved."""
    with pg.engine.begin() as c:
        c.execute(text("CREATE TABLE somewhere_new (id integer primary key)"))
    hold(pg, "debt_timeline")
    reads(monkeypatch, "debt_timeline", HELD["debt_timeline"][1])
    tried = go(pg, monkeypatch, "debt_timeline")[1]
    before = everything(pg)

    def report(session):
        HELD["debt_timeline"][1](session)
        session.execute(text("INSERT INTO somewhere_new VALUES (1)"))
    reads(monkeypatch, "debt_timeline", report)
    code, loaded = go(pg, monkeypatch, "debt_timeline", "load", tried["id"])
    assert (code, loaded["state"], loaded["reason"], loaded["kept"]) == (1, "failed", {"code": "old_not_kept"}, None)
    assert everything(pg) == before


def test_the_last_two_sources_stay_on_so_nothing_goes_back(pg, monkeypatch):
    hold(pg, "debt_timeline")
    loaded = load(pg, monkeypatch, "debt_timeline", HELD["debt_timeline"][1])
    with pg.session() as db:
        for source in [one for one in LEGACY_DOMAINS if one not in ("debt_timeline", "audits")]:
            add_switch(db, source, False, by="owner", at=datetime.now(timezone.utc))
    _nothing_went_back(pg, monkeypatch, "debt_timeline", loaded, "last_ones")


def test_one_that_is_already_off_is_not_switched_again(pg, monkeypatch):
    hold(pg, "debt_timeline")
    with pg.session() as db:
        add_switch(db, "debt_timeline", False, by="owner", at=datetime.now(timezone.utc))
    loaded = load(pg, monkeypatch, "debt_timeline", HELD["debt_timeline"][1])
    assert go(pg, monkeypatch, "debt_timeline", "put_back", loaded["id"])[1]["state"] == "finished"
    assert len(read_switches_of(pg)) == 1


def test_a_try_and_another_sources_load_cant_be_put_back(pg, monkeypatch):
    hold(pg, "debt_timeline")
    loaded = load(pg, monkeypatch, "debt_timeline", HELD["debt_timeline"][1])
    for source, of in (("debt_timeline", loaded["of_run"]), ("fiscal_summary", loaded["id"])):
        run_id = ask(pg, monkeypatch, source, "put_back", of)
        assert admin_run.main(["--admit"]) == 0
        assert admin_run.main(["--execute", "seed", "--domain", source, "--no-dry-run"]) == 2
        with pg.session() as db:
            change_run(db, run_id, over_at=datetime.now(timezone.utc))


def test_the_stalled_projects_go_back_though_their_writer_saves_by_itself(pg, monkeypatch):
    _stalled(monkeypatch, 100)
    load(pg, monkeypatch, "stalled_projects")
    before = everything(pg)
    _stalled(monkeypatch, 200)
    loaded = load(pg, monkeypatch, "stalled_projects")
    assert everything(pg) != before
    assert go(pg, monkeypatch, "stalled_projects", "put_back", loaded["id"])[1]["state"] == "finished"
    assert everything(pg) == before


def test_no_source_writes_where_old_figures_arent_kept():
    """Every table the sources' own code names is kept. If one turns up that isn't, its load stops by itself."""
    from pathlib import Path

    import models

    code = "".join(path.read_text() for folder in ("seeding/domains", "seeding/extractors") for path in Path(folder).rglob("*.py")
                   if "audits" not in path.parts)
    named = {model.__tablename__ for name, model in vars(models).items()
             if isinstance(model, type) and hasattr(model, "__tablename__") and re.search(rf"\b{name}\b(?!-)", code)}
    assert len(named) > 10 and not named - set(old_figures.KEPT) - set(old_figures._NOTES), named


def test_every_table_with_figures_is_known():
    """A new table has to be put in one list or the other before a load may write in it."""
    from models import Base

    known = set(old_figures.KEPT) | set(old_figures._NOTES)
    readers = {"users", "watchlist_items", "data_alerts", "newsletter_subscribers", "annotations", "user_question_answers"}
    left = {name for name in Base.metadata.tables if not name.startswith(old_figures._NOTES_BEGIN)} - known - readers
    assert not left, left
