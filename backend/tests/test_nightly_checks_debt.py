"""The two nightly checks on debt, Treasury and population figures."""
from datetime import date

import httpx
import pytest

from seeding.nightly_checks import Gap
from seeding.nightly_checks import check_newest_edition as editions
from seeding.nightly_checks import check_one_number as numbers


def page(*names):
    return "".join(f'<a href="/sites/default/files/x/{name}">report</a>' for name in names)


CURRENT = {
    "monthly-bulletins": page("September%202026%20Monthly%20Bulletin.pdf", "August%202026%20Monthly%20Bulletin.pdf"),
    "annual-debt-management-reports-0": page("Annual%20Public%20Debt%20Report%202025-2026.pdf"),
    "budget-review-and-outlook-paper": page("2026%20Budget%20Review%20and%20Outlook%20Paper....pdf",
                                            "Draft-2027-Budget-Review-and-Outlook-Paper.pdf"),
    "budget-summary-revenue-expenditure": page("Budget%20Summary%20for%20the%20FY%202026_27%20Budget.pdf"),
    "cpi-and-inflation-rates": "Kenya Consumer Price Indices and Inflation Rates - November 2026",
    "SP.POP.TOTL": '[{"lastupdated":"2026-12-16"},[{"date":"2025","value":57532493},{"date":"2024","value":1}]]',
}


@pytest.fixture()
def publishers(monkeypatch):
    pages = dict(CURRENT)

    def read(url):
        text = next(text for key, text in pages.items() if key in url)
        if isinstance(text, Exception):
            raise text
        return text

    monkeypatch.setattr(editions, "_read", read)
    monkeypatch.setattr(editions, "discover_cbk_bulletin",
                        lambda: "https://centralbank.go.ke/wp-content/uploads/documents/1_Statistical-Bulletin-June-2026.pdf")
    return pages


def test_nothing_to_say_when_every_edition_is_the_newest(publishers):
    assert editions.run(None) == []


@pytest.mark.parametrize("key,listing,words", [
    ("monthly-bulletins", page("October%202026%20Monthly%20Bulletin.pdf"), ("October 2026", "September 2026")),
    ("annual-debt-management-reports-0", page("Annual-Public-Debt-Report-2026-2027.pdf"), ("2026/27", "2025/26")),
    ("budget-review-and-outlook-paper", page("2027-Budget-Review-and-Outlook-Paper.pdf"), ("2027", "2026")),
    ("cpi-and-inflation-rates", "Inflation Rates - December 2026", ("December 2026", "November 2026")),
    ("SP.POP.TOTL", '[{},[{"date":"2026","value":58000000}]]', ("2026", "2025")),
])
def test_a_newer_edition_is_named_beside_ours(publishers, key, listing, words):
    publishers[key] = listing
    problems = editions.run(None)
    assert len(problems) == 1 and all(word in problems[0] for word in words)


@pytest.mark.parametrize("broken", ["<html>moved</html>", OSError("no route")])
def test_a_list_we_cannot_read_is_a_problem_not_a_pass(publishers, broken):
    publishers["monthly-bulletins"] = broken
    problems = editions.run(None)
    assert len(problems) == 1 and "can't tell" in problems[0] and not isinstance(problems[0], Gap)


@pytest.mark.parametrize("code,gap", [(502, True), (403, True), (404, False)])
def test_only_a_site_that_did_not_serve_us_makes_a_list_a_gap(publishers, code, gap):
    """Treasury's site has answered 502 since 24 December 2026."""
    request = httpx.Request("GET", "https://www.treasury.go.ke/monthly-bulletins")
    publishers["monthly-bulletins"] = httpx.HTTPStatusError(
        "", request=request, response=httpx.Response(code, request=request))
    [found] = editions.run(None)
    assert isinstance(found, Gap) is gap and "September 2026 is still the newest" in found


@pytest.fixture()
def stored(monkeypatch):
    """What the database holds when it agrees with the reports."""
    values = {
        "headline": {"as_of": "2026-09-30", "total_debt_kes": 13_532_780_000_000,
                     "domestic_debt_kes": 7_784_630_000_000},
        "june": 13_097_471_100_000, "loans": 12_996_438_428_526, "population": (57_532_493, 2025),
        "ratios": {2023: 73.4, 2025: 71.3},
        "fiscal": [("2024/25", "Preliminary", "total_revenue", 2_420_200_000_000),
                   ("2026/27", "Approved", "total_borrowing", 1_111_800_000_000),
                   ("2025/26", "Supplementary I", "total_revenue", 2_784_400_000_000)],
    }
    for name in values:
        monkeypatch.setattr(numbers, f"_stored_{name}", lambda session, name=name: values[name])
    return values


def test_agreeing_figures_pass(stored):
    # The 2025/26 plan differs from the 2025/26 result, and is labelled as a plan.
    assert numbers.run(None) == []


@pytest.mark.parametrize("name,value,words", [
    ("headline", {"as_of": "2026-09-30", "total_debt_kes": 13_632_780_000_000, "domestic_debt_kes": None}, "debt total"),
    ("headline", None, "no published debt total"),
    ("june", 12_300_629_600_000, "June 2026"),
    ("loans", 9_000_000_000_000, "list of loans"),
    ("population", (47_564_296, 2019), "population"),
    ("ratios", {2023: 74.1, 2025: 70.0}, "2023"),
    ("fiscal", [("2024/25", "Actual", "total_revenue", 2_784_400_000_000)], "2024/25"),
])
def test_a_figure_that_disagrees_is_named(stored, name, value, words):
    stored[name] = value
    problems = numbers.run(None)
    assert problems and any(words in problem for problem in problems)


def test_the_stored_readers_run_on_an_empty_database(db_session):
    problems = numbers.run(db_session)
    assert any("no published debt total" in problem for problem in problems)


def test_edition_dates():
    assert editions.month_key("29 September 2026 Monthly") == (2026, 9)
    assert editions.month_key("no month here") is None
    assert date(*editions.month_key("June 2026"), 1) == date(2026, 6, 1)
