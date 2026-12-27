"""The night turns red when a source has gone a week without being read, and not before."""
from datetime import date, datetime, timedelta

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from models import Base, IngestionJob, IngestionStatus
from seeding.nightly_checks import check_sources_read_this_week as check
from seeding.publisher_outage import KEY

TODAY = date(2026, 12, 31)
SILENT = {"source_mode": "refused", KEY: [{"kind": "HTTP 502", "error": "listing"}]}
READ = {"source_mode": "live", "refresh_completion": {"complete": True}}


def night(domain, days_ago, meta, status="completed", hour=2):
    day = TODAY - timedelta(days=days_ago)
    return domain, datetime(day.year, day.month, day.day, hour, 14), status, meta


@pytest.fixture(autouse=True)
def only_these_sources(monkeypatch):
    monkeypatch.setattr(check, "LEGACY_DOMAINS", ("stalled_projects", "fiscal_summary"))


def every_night(domain, first, last, meta, **kwargs):
    return [night(domain, n, meta, **kwargs) for n in range(last, first + 1)]


def unread(*jobs, others=("stalled_projects", "fiscal_summary")):
    named = {job[0] for job in jobs}
    healthy = [night(domain, 0, READ) for domain in others if domain not in named]
    return check.unread_sources([*jobs, *healthy], TODAY)


def test_six_days_is_a_gap_and_seven_is_red():
    for days, red in ((6, False), (7, True)):
        found = unread(night("stalled_projects", days, READ, hour=3),
                       *every_night("stalled_projects", days - 1, 0, SILENT, status="completed_with_errors"))
        assert bool(found) is red, days
    assert found == ["stalled_projects was last read in full on 24 December 2026, 7 days ago. "
                     "The site still shows what it held then."]


def test_one_good_read_starts_the_week_again():
    jobs = every_night("stalled_projects", 20, 2, SILENT)
    assert unread(*jobs, night("stalled_projects", 1, READ), night("stalled_projects", 0, SILENT)) == []


@pytest.mark.parametrize("meta,status", [
    (SILENT, "completed_with_errors"),
    ({"source_mode": "partial", KEY: [{"kind": "HTTP 403", "error": None}]}, "completed"),
    ({"source_mode": "fixture"}, "completed_with_errors"),
    ({"source_mode": "unknown"}, "completed"), ({}, "completed"), (None, "completed"),
    (READ, "failed"), (READ, "running"),
], ids=str)
def test_whatever_the_reason_a_week_without_a_read_is_red(meta, status):
    assert unread(night("stalled_projects", 8, READ), *every_night("stalled_projects", 7, 0, meta, status=status))


@pytest.mark.parametrize("meta,red", [
    ({"source_mode": "partial", "refresh_completion": {"complete": False}}, True),
    ({"source_mode": "partial"}, True), (READ, False)])
def test_a_required_source_counts_as_read_only_in_full(meta, red):
    """Treasury: the fiscal summary is partial every night its site is down."""
    assert bool(unread(night("fiscal_summary", 8, READ), *every_night("fiscal_summary", 7, 0, meta))) is red


def test_a_source_that_is_always_short_of_one_part_is_read():
    """Government revenue has been partial for weeks, and it is read every night."""
    assert unread(*every_night("stalled_projects", 30, 0, {"source_mode": "partial"})) == []


def test_a_source_nobody_has_read_or_run_is_red():
    assert unread(others=("fiscal_summary",)) == ["stalled_projects has not been read in the last 45 days."]
    assert unread(*every_night("stalled_projects", 30, 0, SILENT)) == [
        "stalled_projects has not been read in the last 45 days."]


def test_a_sunday_source_must_miss_twice():
    first = [night("opendata", 7, READ), night("opendata", 0, SILENT)]
    assert unread(*first) == []
    assert unread(night("opendata", 14, READ), night("opendata", 7, SILENT), night("opendata", 0, SILENT))


def test_loads_of_our_own_files_are_not_nights():
    start_up = {"source_mode": "fixture", "bootstrap": True}
    assert unread(night("stalled_projects", 1, READ), *every_night("stalled_projects", 1, 0, start_up, hour=20)) == []
    assert unread(night("bootstrap_reference_data", 0, start_up), night("__row_census__", 0, {})) == []


def test_curated_lessons_have_nobody_to_read():
    lessons = {"source_mode": "fixture", "source_fallback_reason": "no_live_source"}
    assert unread(*every_night("learning_hub", 30, 0, lessons)) == []


def test_it_reads_the_real_table(monkeypatch):
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    monkeypatch.setattr(check, "LEGACY_DOMAINS", ("stalled_projects",))
    now = datetime.now()
    with sessionmaker(bind=engine)() as session:
        def job(days, meta, dry_run=False):
            session.add(IngestionJob(domain="stalled_projects", dry_run=dry_run, started_at=now - timedelta(days=days),
                                     status=IngestionStatus.COMPLETED, meta=meta))
            session.flush()
        job(9, READ), job(8, SILENT), job(1, SILENT)
        job(0, READ, dry_run=True)  # A rehearsal wrote nothing.
        assert len(check.run(session)) == 1
        job(0, READ)
        assert check.run(session) == []
    engine.dispose()
