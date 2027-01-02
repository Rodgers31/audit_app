"""Sources the owner switched off: left out of the night, and never a reason to hold the others back."""
import json
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from seeding import night_switches
from seeding.edition_gates import EDITION_RULES
from seeding.nightly_checks.check_sources_read_this_week import unread_sources
from seeding.run_records import add_switch, metadata, off_at
from seeding.source_plan import LEGACY_DOMAINS, SourcePlan, build_plan, environment_plan
from seeding.staleness import COUNTY_AUDIT_LABEL, FAIL, FISCAL_SPLIT_LABEL, OK, WARN, Finding, excuse_switched_off

NIGHT = dict(event="schedule", schedule="0 2 * * 1-6", domain="", dry_run="false", cra="false", opendata="false", discovery="false")
LONG_AGO = datetime(2026, 12, 1, tzinfo=timezone.utc)


@pytest.fixture
def db(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'switches.db'}").execution_options(
        schema_translate_map={"auditgava_private": None})
    metadata.create_all(engine)
    with sessionmaker(bind=engine)() as session:
        yield session
    engine.dispose()


def test_the_night_leaves_out_what_you_switched_off_and_nothing_else():
    assert build_plan(**NIGHT).domains == LEGACY_DOMAINS
    left = build_plan(**NIGHT, switched_off="audits,imf_weo").domains
    assert set(LEGACY_DOMAINS) - set(left) == {"audits", "imf_weo"}
    assert left == tuple(source for source in LEGACY_DOMAINS if source not in ("audits", "imf_weo"))


@pytest.mark.parametrize("unreadable", ["", "audits,", "audits;imf_weo", "no_such_source", "audits,audits", "audits imf_weo",
                                        "AUDITS", "$(id)", ",".join(LEGACY_DOMAINS), ",".join(LEGACY_DOMAINS[1:])])
def test_a_list_that_cant_be_understood_means_every_source_is_read(unreadable):
    assert build_plan(**NIGHT, switched_off=unreadable).domains == LEGACY_DOMAINS


def test_one_source_read_by_hand_ignores_the_switch():
    by_hand = {**NIGHT, "event": "workflow_dispatch", "schedule": "", "domain": "audits", "dry_run": "true"}
    assert build_plan(**by_hand, switched_off="audits").domains == ("audits",)


def test_every_job_of_the_night_makes_the_same_plan(monkeypatch):
    for key, value in {"SEED_PLAN_EVENT": "schedule", "SEED_PLAN_SCHEDULE": "0 2 * * 1-6", "SEED_PLAN_CRA_ENABLED": "false",
                       "SEED_PLAN_OPENDATA_ENABLED": "false", "SEED_PLAN_DISCOVERY_ENABLED": "false"}.items():
        monkeypatch.setenv(key, value)
    whole = environment_plan()
    monkeypatch.setenv("SEED_PLAN_SWITCHED_OFF", "audits")
    assert isinstance(whole, SourcePlan) and set(whole.domains) - set(environment_plan().domains) == {"audits"}


def test_the_newest_switch_counts(db):
    add_switch(db, "audits", False, by="owner", at=LONG_AGO)
    add_switch(db, "imf_weo", False, by="owner", at=LONG_AGO)
    add_switch(db, "imf_weo", True, by="owner", at=LONG_AGO + timedelta(days=1))
    assert night_switches.switched_off(db) == ("audits",)


def test_a_switch_counts_only_from_when_it_was_made():
    changes = [{"source": "audits", "read_nightly": False, "changed_at": LONG_AGO}]
    assert off_at(changes, LONG_AGO - timedelta(seconds=1)) == frozenset() and off_at(changes, LONG_AGO) == {"audits"}


def test_when_the_table_cant_be_read_every_source_is_read_and_nothing_of_the_callers_is_lost(tmp_path):
    from sqlalchemy import text

    engine = create_engine(f"sqlite:///{tmp_path / 'older.db'}")
    with sessionmaker(bind=engine)() as session:
        session.execute(text("CREATE TABLE kept (n integer)"))
        session.execute(text("INSERT INTO kept VALUES (1)"))
        assert night_switches.switched_off(session) == ()
        assert session.scalar(text("SELECT count(*) FROM kept")) == 1
    engine.dispose()


@pytest.mark.parametrize("broken", [True, False])
def test_the_workflow_gets_one_line_whatever_happens(monkeypatch, capsys, db, broken):
    import database

    add_switch(db, "audits", False, by="owner", at=LONG_AGO)

    def session():
        if broken:
            raise RuntimeError("postgresql://user:secret@host")
        return db
    monkeypatch.setattr(database, "SessionLocal", session)
    assert night_switches.main() == 0
    said = capsys.readouterr()
    assert said.out == ("switched_off=\n" if broken else "switched_off=audits\n") and "secret" not in said.err


# ── The night's own gates ───────────────────────────────────────────────────

def test_old_figures_of_a_switched_off_source_dont_hold_the_pages_back():
    findings = [Finding(FAIL, label, "old") for label in (
        "audits ingestion", "Audit findings", COUNTY_AUDIT_LABEL, "imf_weo ingestion", "stalled_projects edition",
        FISCAL_SPLIT_LABEL, EDITION_RULES[0].label)] + [Finding(OK, "audits ingestion", "fine")]
    assert excuse_switched_off(findings, ()) == findings
    after = excuse_switched_off(findings, ("audits", "stalled_projects"))
    assert [finding.level for finding in after] == [WARN, WARN, WARN, FAIL, WARN, FAIL, FAIL, OK]
    assert after[0].message == "switched off by the owner, figures kept. old"


def test_every_gate_goes_through_it(monkeypatch):
    """The whole record, as the night asks for it."""
    from seeding import edition_gates, staleness

    for name in ("check_table_freshness", "check_series_freshness", "check_county_audit_coverage",
                 "check_stalled_projects_edition", "check_fiscal_split_freshness"):
        monkeypatch.setattr(staleness, name, lambda *_: [])
    monkeypatch.setattr(staleness, "check_ingestion_freshness", lambda *_: [Finding(FAIL, "audits ingestion", "old")])
    monkeypatch.setattr(edition_gates, "check_publisher_editions", lambda *_: [Finding(FAIL, EDITION_RULES[0].label, "old")])
    monkeypatch.setattr(night_switches, "switched_off", lambda session: ("audits", EDITION_RULES[0].domain))
    assert [finding.level for finding in staleness.run_all(SimpleNamespace())] == [WARN, WARN]
    monkeypatch.setattr(night_switches, "switched_off", lambda session: ())
    assert [finding.level for finding in staleness.run_all(SimpleNamespace())] == [FAIL, FAIL]


def test_the_weekly_check_doesnt_ask_about_a_switched_off_source():
    today = date(2027, 1, 1)
    good = {"source_mode": "live", "refresh_completion": {"complete": True}}
    jobs = [(source, datetime(2026, 12, 31), "completed", good) for source in LEGACY_DOMAINS if source != "imf_weo"]
    assert any("imf_weo" in problem for problem in unread_sources(jobs, today))
    assert not any("imf_weo" in problem for problem in unread_sources(jobs, today, ("imf_weo",)))


def test_a_plan_is_still_plain_to_write_down():
    assert json.loads(json.dumps(build_plan(**NIGHT, switched_off="audits").domains))
