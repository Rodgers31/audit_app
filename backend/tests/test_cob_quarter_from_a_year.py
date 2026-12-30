"""The county budget fetcher knows a quarter from a year (issue #1324, B1).

On 21 December 2026 the Controller of Budget posted its report on the first
quarter of FY2026/27. The fetcher took the newest link on the listing, found
no yearly table in it, and fell back to a fixture that had been worked out by
formula. The newest full year was one line further down the same page.
"""

from types import SimpleNamespace

import pytest

from seeding.cob_cbirr import REPORTS_LISTING_URL, full_year_links
from seeding.domains.counties_budget import fetcher

BASE = "https://cob.go.ke/download/county-governments-budget-implementation-review-report-"
QUARTER = f"{BASE}first-quarter-of-fy-2026-27-october-2026/?wpdmdl=16495"
YEAR = f"{BASE}for-the-financial-year-2025-26/?wpdmdl=16482"
NINE_MONTHS = f"{BASE}for-the-first-nine-months-of-fy-2025-26/?wpdmdl=16378"
YEAR_BEFORE = f"{BASE}fy-2024-25/?wpdmdl=16263"


def _page(*urls):
    return "".join(
        f"""<a class='wpdm-download-link' href='#' onclick="location.href='{u}';return false;">Download</a>"""
        for u in urls
    )


def _client(pages):
    def get(url, **_):
        if url not in pages:
            raise ConnectionError(url)
        return SimpleNamespace(text=pages[url])

    return SimpleNamespace(get=get)


SETTINGS = SimpleNamespace(counties_budget_cob_reports_url=None)
OLD_PAGE = "https://cob.go.ke/publications/consolidated-county-budget-implementation-review-reports/"


@pytest.mark.parametrize("page", [REPORTS_LISTING_URL, OLD_PAGE])
def test_a_newer_quarter_does_not_push_out_the_newest_full_year(page):
    client = _client({page: _page(QUARTER, YEAR, NINE_MONTHS, YEAR_BEFORE)})
    assert fetcher._discover_latest_county_birr_via_html(client, SETTINGS) == YEAR


def test_an_old_year_uploaded_again_is_not_the_newest_year():
    again = f"{BASE}fy-2024-25/?wpdmdl=16600"
    client = _client({REPORTS_LISTING_URL: _page(again, QUARTER, YEAR)})
    assert fetcher._discover_latest_county_birr_via_html(client, SETTINGS) == YEAR


def test_a_listing_with_no_full_year_still_gives_its_newest_part_year():
    """Its cover names the part, so its rows are filed as that part, not a year."""
    client = _client({REPORTS_LISTING_URL: _page(NINE_MONTHS, QUARTER)})
    assert fetcher._discover_latest_county_birr_via_html(client, SETTINGS) == QUARTER


def test_the_media_feed_prefers_a_full_year_too():
    items = [
        {"date": "2026-12-21", "slug": "q", "title": {"rendered": "County Budget Implementation Review Report "
         "first quarter FY 2026-27"}, "source_url": "https://cob.go.ke/a/county-birr-first-quarter-2026-27.pdf"},
        {"date": "2026-09-25", "slug": "y", "title": {"rendered": "County Budget Implementation Review Report "
         "FY 2025-26"}, "source_url": "https://cob.go.ke/a/county-birr-2025-26.pdf"},
    ]
    client = SimpleNamespace(
        get=lambda *a, **k: SimpleNamespace(json=lambda: items),
        head=lambda *a, **k: SimpleNamespace(status_code=200),
    )
    found = fetcher._discover_latest_county_birr_via_wp_api(client, SimpleNamespace())
    assert found == "https://cob.go.ke/a/county-birr-2025-26.pdf"


@pytest.mark.parametrize("words", ["first-three-months", "first-quarter", "first-half", "half-year",
                                   "first-six-months", "first-nine-months"])
def test_every_name_for_part_of_a_year_is_known(words):
    part = f"{BASE}{words}-of-fy-2027-28/?wpdmdl=17000"
    assert full_year_links(_page(part, YEAR)) == [YEAR]


def test_the_report_cover_for_three_months_has_its_own_period():
    from seeding.cob_report_scope import COB_PERIOD_DESCRIPTORS

    assert ("FIRST THREE MONTHS", "Q1", 9) in COB_PERIOD_DESCRIPTORS
