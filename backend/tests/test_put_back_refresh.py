"""Old figures that were put back: the checks let their pages refresh, and nobody calls it a read."""
import json
from datetime import datetime

import pytest

from refresh_eligibility_fixture import execution_fixture, needs_fixture
from seeding.current_run import classify, plan_identity
from seeding.nightly_checks.check_sources_read_this_week import was_read
from seeding.refresh_completion import required_refresh_failures
from seeding.source_plan import ADMIN_SOURCES, SourcePlan
from seeding.staleness import check_ingestion_freshness, hollow_run_findings
from test_refresh_eligibility import preflight, selected

RUN, LOAD = "7d8f2a10-3b5c-4e6f-8a9b-0c1d2e3f4a5b", "11111111-3b5c-4e6f-8a9b-0c1d2e3f4a5b"
SOURCES = [source for source in ADMIN_SOURCES if source != "audits"]


def went_back(source, **changed):
    jobs, _, context = execution_fixture()
    plan = SourcePlan((source,), False, False)
    context.update(planned_identity=plan_identity(plan), admin_run=RUN)
    job = jobs[0]
    job.domain, job.items_processed, job.items_updated, job.items_created = source, 3, 2, 0
    job.meta = {"source_mode": "unknown", "put_back": {"run": RUN, "load": LOAD}, "admin_run_id": RUN,
                "execution_plan": {"planned_domains": [source], "execution_order": [source]}}
    for name, value in changed.items():
        if name in ("status", "errors", "items_processed", "dry_run"):
            setattr(job, name, value)
        elif name == "admin_run":
            context["admin_run"] = value
        else:
            job.meta[name] = value
    return job, plan, context


def refresh_for(report, plan):
    needs = needs_fixture()
    needs["source_plan"]["outputs"].update(domains=json.dumps(list(plan.domains)), plan_sha256=report["plan_sha256"])
    needs["seed"]["result"] = "success"
    needs["seed"]["outputs"].update(report=json.dumps(report), plan_sha256=report["plan_sha256"], classification="complete")
    return needs


@pytest.mark.parametrize("source", SOURCES)
def test_the_pages_are_refreshed_after_old_figures_go_back(source):
    job, plan, context = went_back(source)
    report = classify([job], plan, context)
    assert (report["classification"], report["cache_eligible"], report["refusals"]) == ("complete", True, [])
    assert report["jobs"][0]["put_back"] is True and report["jobs"][0]["required_completion"] == "not_required"
    assert selected(refresh_for(report, plan))
    assert not hollow_run_findings([job]) and not required_refresh_failures([job])


@pytest.mark.parametrize("source", ["pending_bills", "debt_timeline"])
@pytest.mark.parametrize("changed", [
    {"status": "failed"}, {"errors": ["no"]}, {"items_processed": 0}, {"admin_run": LOAD}, {"admin_run": None},
    {"put_back": True}, {"put_back": {"run": RUN}}, {"put_back": {"run": RUN, "load": "x"}},
    {"put_back": {"run": RUN, "load": LOAD, "more": 1}}, {"source_mode": "refused"}])
def test_nothing_else_gets_by_with_that_note(source, changed):
    job, plan, context = went_back(source, **changed)
    assert classify([job], plan, context)["cache_eligible"] is False


def test_it_isnt_believed_beside_other_sources():
    job, _, context = went_back("debt_timeline")
    plan = SourcePlan(("debt_timeline", "imf_weo"), False, False)
    context["planned_identity"] = plan_identity(plan)
    job.meta["execution_plan"] = {"planned_domains": list(plan.domains), "execution_order": list(plan.domains)}
    assert "source_mode_refused" in classify([job], plan, context)["refusals"]


@pytest.mark.parametrize("forged", [{"put_back": False}, {"source_mode": "refused"}, {"error_count": 1}, {"processed": 0},
                                    {"required_completion": "incomplete"}, {"status": "completed_with_errors"}])
def test_the_last_gate_reads_it_strictly_too(forged):
    job, plan, context = went_back("debt_timeline")
    report = classify([job], plan, context)
    report["jobs"][0].update(forged)
    assert preflight(refresh_for(report, plan)).returncode != 0


def test_a_note_without_the_flag_is_refused():
    job, plan, context = went_back("debt_timeline")
    report = classify([job], plan, context)
    del report["jobs"][0]["put_back"]
    assert preflight(refresh_for(report, plan)).returncode != 0


def test_it_never_counts_as_reading_the_source():
    job, _, _ = went_back("debt_timeline")
    assert not was_read(job.meta, "completed", "debt_timeline")

    class Jobs:
        def __init__(self, rows): self.rows = rows
        def query(self, *_): return self
        def filter(self, *_): return self
        def all(self): return self.rows
    job.started_at = datetime(2027, 1, 2)
    finding, = check_ingestion_freshness(Jobs([job]), domains=["debt_timeline"])
    assert "no run recorded" in finding.message
