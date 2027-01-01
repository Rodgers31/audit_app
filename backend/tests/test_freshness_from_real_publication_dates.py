"""The site said "Freshness unknown" for every publisher, on every page (#934).

Each date below was read from the publisher and is kept, with where it came
from, in ``data/reference/source_publication_dates.json``. It counts only while
the database holds that very report.
"""

from __future__ import annotations

from datetime import date, datetime, timezone

import pytest
from models import DocumentStatus, SourceDocument

COB = ("https://cob.go.ke/download/county-governments-budget-implementation-review-report-"
       "for-the-financial-year-2025-26/?wpdmdl=16482")
HELD = {
    "COB": ("Office of the Controller of Budget (OCOB)", COB, "2026-12-21"),
    "OAG": ("Office of the Auditor-General", "https://www.oagkenya.go.ke/wp-content/uploads/2026/05/AUDITOR-GENERALS-"
            "REPORT-ON-COUNTY-GOVERNMENTS-COUNTY-EXECUTIVES-2024-2025-1.pdf", "2026-05-22"),
    "KNBS": ("Kenya National Bureau of Statistics", "https://www.knbs.or.ke/wp-content/uploads/2026/11/Kenya-Consumer-"
             "Price-Indices-and-Inflation-Rates-November-2026.pdf", "2026-11-30"),
    "Treasury": ("The National Treasury", "https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/"
                 "September%202026%20Monthly%20Bulletin.pdf", "2026-11-20"),
    "CBK": ("Central Bank of Kenya", "https://centralbank.go.ke/wp-content/uploads/documents/75890805_Statistical-"
            "Bulletin-June-2026.pdf", "2026-12-04"),
    "CRA": ("Commission on Revenue Allocation", "https://cra.go.ke/wp-content/uploads/2026/02/CRA-Recommendation-on-The-"
            "Basis-for-Equitable-Sharing-Of-Revenue-FY-2026-27.pdf", "2026-02-03"),
}


@pytest.fixture()
def answers(client, db_session, seed_country, monkeypatch):
    from cache.invalidation import clear_local_caches
    from cache.redis_cache import cache

    monkeypatch.setattr(cache, "client", None)

    def ask(held):
        for publisher, url, _ in held:
            db_session.add(SourceDocument(
                country_id=seed_country.id, publisher=publisher, title="A report", url=url, doc_type="REPORT",
                fetch_date=datetime(2026, 12, 22, tzinfo=timezone.utc), status=DocumentStatus.AVAILABLE))
        db_session.commit()
        cache._memory_cache.clear()
        clear_local_caches()
        response = client.get("/api/v1/data/freshness")
        assert response.status_code == 200, response.text
        return {row["source"]: row for row in response.json()["sources"]}

    yield ask
    cache._memory_cache.clear()
    clear_local_caches()


@pytest.mark.parametrize("source", HELD)
def test_a_report_we_hold_gives_its_publishers_own_date(answers, source):
    row = answers([HELD[source]])[source]
    assert row["last_updated"] == HELD[source][2]
    assert row["status"] != "unknown"


def test_a_publisher_whose_report_we_do_not_hold_stays_unknown(answers):
    rows = answers([HELD["COB"]])
    assert {s for s, row in rows.items() if row["status"] == "unknown"} == set(HELD) - {"COB"}
    assert all(rows[s]["last_updated"] is None for s in set(HELD) - {"COB"})


def test_another_report_from_the_same_publisher_does_not_borrow_the_date(answers):
    row = answers([("Central Bank of Kenya", "https://centralbank.go.ke/other.pdf", None)])["CBK"]
    assert (row["last_updated"], row["status"]) == (None, "unknown")


def test_every_reviewed_date_says_where_it_came_from():
    from routers.data_freshness import _reviewed_reports

    reports = _reviewed_reports()
    assert {r["source"] for r in reports} == {"OAG", "KNBS", "Treasury", "CBK", "CRA"}
    for report in reports:
        assert date.fromisoformat(report["published"]) <= date(2026, 12, 23)
        assert len(report["date_from"]) > 20 and report["title"]
        assert all(url.startswith("https://") for url in report["urls"])


def test_the_controller_of_budget_says_how_far_its_newest_report_goes(answers):
    """It said no period at all, because its newest figures are not in the database (#934)."""
    row = answers([HELD["COB"]])["COB"]
    assert row["covers_through"] == "2026-09-30"


def test_a_controller_report_we_do_not_serve_gives_no_period(answers):
    row = answers([("Controller of Budget", "https://cob.go.ke/other.pdf", None)])["COB"]
    assert row["covers_through"] is None


def test_a_date_that_is_only_a_files_own_time_is_marked():
    """Pages that must not show one as the day of publication can tell them apart."""
    from routers.data_freshness import _reviewed_reports

    assert {r["source"] for r in _reviewed_reports() if "file last changed" in r["date_from"]} == {
        r["source"] for r in _reviewed_reports() if r.get("only_a_file_time")} == {"Treasury", "CBK"}
