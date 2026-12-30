"""The runner's source diagnostic follows the records it handed to persistence."""
from contextlib import nullcontext

import pytest

from seeding import freshness
from seeding.config import SeedingSettings
from seeding.domains import national_budget
from seeding.domains.national_budget.writer import PersistenceStats
from seeding.types import DomainRunContext

_ANNUAL = "https://cob.go.ke/download/national-government-budget-implementation-review-report-fy-2025-2026/?wpdmdl=16454"
_QUARTER = "https://cob.go.ke/download/national-government-budget-implementation-review-report-first-three-months-fy-2025-2026/?wpdmdl=16327"
_FIXTURE = "file://seeding/real_data/national_budget_execution.json"


@pytest.mark.parametrize(("mode", "edition", "sources", "expected"), [
    ("live", _ANNUAL, [_ANNUAL, _ANNUAL], _ANNUAL),
    ("live", _ANNUAL, [_QUARTER, _ANNUAL], _ANNUAL),
    ("partial", _ANNUAL, [_QUARTER], _QUARTER),
    ("fixture", _ANNUAL, [_ANNUAL], _FIXTURE),
    ("partial", _ANNUAL, [None], None),
    ("live", None, ["https://cob.go.ke.example.invalid/report.pdf"], None),
    ("live", None, [_QUARTER, _ANNUAL], None),
    ("unknown", None, [_ANNUAL], None),
])
def test_runner_reports_the_source_actually_used(monkeypatch, mode, edition, sources, expected):
    def fetch(_client, _settings, **_kwargs):
        if edition:
            freshness.record_publisher_edition("national_budget", dataset="cob-annual", edition="FY 2025/26", url=edition)
        if mode == "live":
            freshness.mark_live("national_budget")
        elif mode == "partial":
            freshness.mark_partial("national_budget", reason="annual_report_not_promoted")
        elif mode == "fixture":
            freshness.mark_fixture("national_budget", reason="live_unavailable")
        return [
            {"entity_slug": "national-government", "start_date": "2025-07-01",
             "end_date": "2026-06-30", "source_url": url}
            for url in sources
        ]

    def persist(_session, records, _settings, _context):
        assert [record.source_url for record in records] == sources
        return PersistenceStats(processed=len(records))

    settings = SeedingSettings(_env_file=None, national_budget_execution_dataset_url=_FIXTURE)
    monkeypatch.setattr(national_budget, "create_http_client", lambda _: nullcontext(object()))
    monkeypatch.setattr(national_budget.fetcher, "fetch_national_budget_payload", fetch)
    monkeypatch.setattr(national_budget.writer, "persist_national_budget_records", persist)
    freshness.reset("national_budget")
    try:
        result = national_budget.run(None, settings, DomainRunContext(None, True))
        assert result.items_processed == len(sources)
        assert result.metadata.get("source_url") == expected
    finally:
        freshness.reset("national_budget")
