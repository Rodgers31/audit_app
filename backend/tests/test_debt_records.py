"""The debt and budget records the pages draw from: every figure adds up and has a page."""
import copy
import json

import pytest

BASE = "/api/v1/debt/records"


def get(client, path):
    response = client.get(path)
    assert response.status_code == 200, f"{path}: {response.status_code}"
    return response.json()


def sources(value):
    """Every source block anywhere in an answer."""
    if isinstance(value, dict):
        if {"publisher", "page", "link"} <= value.keys():
            yield value
        for child in value.values():
            yield from sources(child)
    elif isinstance(value, list):
        for child in value:
            yield from sources(child)


def test_three_years_of_debt_payments_are_published(client):
    body = get(client, f"{BASE}/payments")
    years = {row["year"]: row for row in body["years"]}
    # Annual Public Debt Report 2025/26, Table 4, PDF p.34.
    assert (years["2023/24"]["total_kes"], years["2023/24"]["pct_of_revenue"]) == (1_580_766_000_000, 69.1)
    assert (years["2024/25"]["total_kes"], years["2024/25"]["pct_of_revenue"]) == (1_722_104_000_000, 71.2)
    assert (years["2025/26"]["total_kes"], years["2025/26"]["pct_of_revenue"]) == (1_872_138_000_000, 72.3)
    assert [years[y]["left_of_100"] for y in ("2022/23", "2023/24", "2024/25", "2025/26")] == [41, 31, 29, 28]
    assert years["2025/26"]["status"] == "early"
    assert body["note"] == "Domestic Principal excludes Treasury Bills Redemptions"
    assert body["sources"]["table"]["page"] == 34 and body["sources"]["revenue_and_note"]["page"] == 35
    # The plan includes 200B of Treasury bills, so it must not sit in the same list.
    assert "2026/27" not in years
    assert body["planned"]["comparable_with_years"] is False


def test_the_legal_limit_is_compared_on_the_law_s_own_basis(client):
    limit = get(client, BASE)["limit"]
    assert (limit["kenya_pct"], limit["limit_pct"], limit["limit_with_margin_pct"]) == (66.9, 55, 60)
    assert limit["above_limit"] is True and limit["above_margin"] is True
    assert limit["basis"] == "present_value" and limit["as_of"] == "2026-09-30"
    assert limit["sources"]["kenya"]["page"] == 1 and limit["sources"]["margin"]["page"] == 21
    # Debt report p.22 quotes section 50(2A): "shall not exceed fifty-five percent ... in present value terms".
    assert limit["sources"]["limit"]["page"] == 22


def test_every_lender_adds_up_to_the_total(client):
    body = get(client, f"{BASE}/lenders")
    for side in ("home", "abroad"):
        block = body[side]
        # Treasury prints two decimals of a million: its rows may miss its own total by KES 10,000.
        assert abs(sum(row["amount_kes"] for row in block["lenders"]) - block["total_kes"]) <= 10_000
        assert abs(sum(group["amount_kes"] for group in block["groups"]) - block["total_kes"]) <= 10_000
        named = [key for group in block["groups"] for key in group["lenders"]]
        assert sorted(named) == sorted(row["key"] for row in block["lenders"])
    assert body["home"]["total_kes"] + body["abroad"]["total_kes"] == body["total_kes"] == 13_532_783_750_000
    assert not [r for r in body["home"]["lenders"] + body["abroad"]["lenders"] if "unclassified" in r["name"].lower()]
    total = get(client, BASE)["total"]
    assert abs(total["amount_kes"] - body["total_kes"]) < 10_000_000  # printed to 0.01B on page 1


def test_interest_on_bonds_and_bills(client):
    interest = get(client, BASE)["interest"]
    assert (interest["bonds_kes"], interest["bills_kes"]) == (754_945_000_000, 98_265_000_000)
    assert interest["year"] == "2025/26" and interest["source"]["page"] == 49


def test_bond_repayments_cover_treasury_s_whole_table(client):
    body = get(client, f"{BASE}/bonds")
    assert body["total_kes"] == 5_983_234_210_444 and body["bond_count"] == 63
    for name in ("years", "printed_years"):
        assert sum(row["amount_kes"] for row in body[name]) == body["total_kes"]
    printed = {row["year"]: row["amount_kes"] for row in body["printed_years"]}
    assert round(printed[2033] / 1e9, 1) == 651.4
    # Three bonds are listed under the year of their first instalment.
    assert body["largest_years"] == [2028, 2032, 2033]
    assert body["printed_largest_years"] == [2033, 2028, 2032]
    assert {c["issue"]: (c["printed_year"], c["last_payment_year"]) for c in body["corrections"]} == {
        "IFB1/2023/7": (2026, 2030), "IFB1/2021/021": (2031, 2042), "IFB1/2023/017": (2033, 2040)}
    assert body["table_date"] is None and body["table_date_absent_reason"]


def test_share_per_person_and_household_names_its_years(client):
    share = get(client, BASE)["share"]
    assert share["per_person_kes"] == round(13_532_780_000_000 / 57_532_493)
    assert share["per_household_kes"] == round(13_532_780_000_000 / 57_532_493 * 3.9)
    assert (share["population_year"], share["household_size"], share["household_size_year"]) == (2025, 3.9, 2019)
    assert share["then"]["as_of"] == "2013-06-30" and share["then"]["population_year"] == 2013
    assert share["times_then"] == pytest.approx(share["per_person_kes"] / share["then"]["per_person_kes"], abs=0.05)


def test_the_june_history_really_is_june(client):
    body = get(client, f"{BASE}/history")
    points = {row["year"]: row for row in body["points"]}
    assert list(points) == list(range(2013, 2027))
    assert all(row["as_of"] == f"{year}-06-30" for year, row in points.items())
    # 2.11T and 12.30T are December stocks and must not appear under a June label.
    assert round(points[2013]["total_kes"] / 1e12, 2) == 1.89
    assert round(points[2025]["total_kes"] / 1e12, 2) == 11.81
    # Central Bank Statistical Bulletin, June 2026, PDF p.56.
    assert points[2026]["total_kes"] == 13_097_471_100_000 and points[2026]["source"]["page"] == 56
    assert {row["source"]["publisher"] for row in body["points"]} == {"Central Bank of Kenya"}
    assert body["change"]["amount_kes"] == points[2026]["total_kes"] - points[2025]["total_kes"]
    ratio = {row["year"]: row["pct"] for row in body["economy_share"]["points"]}
    assert (ratio[2023], ratio[2025]) == (73.4, 71.3)


@pytest.mark.parametrize("year,spending,borrowed", [
    ("2026-27", 4_785_200_000_000, 1_111_800_000_000), ("2025-26", 4_484_157_000_000, 1_251_047_000_000),
    ("2024-25", 3_975_938_000_000, 1_034_213_000_000), ("2023-24", 3_605_209_000_000, 818_321_000_000)])
def test_a_year_s_money_in_and_out_adds_up(client, year, spending, borrowed):
    body = get(client, f"/api/v1/fiscal/years/{year}")
    assert body["spending"]["amount_kes"] == spending
    assert body["spending"]["basis"] == "without_old_loans"
    came = {row["key"]: row["amount_kes"] for row in body["comes_from"]}
    went = {row["key"]: row["amount_kes"] for row in body["goes_to"]}
    assert came["borrowing"] == borrowed
    assert sum(went.values()) == spending
    gap = spending - sum(came.values())
    printed = (body["spending"]["unexplained_kes"] or 0) + (body["spending"]["timing_kes"] or 0)
    assert abs(gap - printed) <= 3_000_000
    assert abs(sum(row["amount_kes"] for row in body["taxes"]["rows"]) - came["taxes"]) <= 100_000_000
    assert body["share"]["per_person_kes"] == round(spending / 57_532_493)


def test_the_plan_with_old_loans_says_so(client):
    plan = get(client, "/api/v1/fiscal/years/2026-27")
    assert plan["with_old_loans"]["amount_kes"] == 5_485_680_832_856
    assert plan["with_old_loans"]["basis"] == "with_old_loans"
    # Home draws grants on their own line: 771B and 44B (Budget Summary 2026/27, PDF p.63).
    assert (plan["fees_and_other_income_kes"], plan["grants_kes"]) == (771_100_000_000, 43_600_000_000)
    past = get(client, "/api/v1/fiscal/years/2025-26")
    assert past["with_old_loans"] is None and past["with_old_loans_absent_reason"]
    assert past["spending"]["below_target_kes"] == 172_380_000_000
    assert past["prices"]["thousand_becomes"] == 1064 and plan["prices"]["thousand_becomes"] == 1076


def test_year_list_and_unknown_year(client):
    body = get(client, "/api/v1/fiscal/years")
    assert [row["year"] for row in body["years"]] == ["2026/27", "2025/26", "2024/25", "2023/24"]
    series = [(r["year"], round(r["raised_kes"] / 1e12, 2), round(r["borrowed_kes"] / 1e12, 2))
              for r in body["raised_and_borrowed"]]
    assert series == [("2022/23", 2.04, 0.77), ("2023/24", 2.29, 0.82), ("2024/25", 2.42, 1.03),
                      ("2025/26", 2.59, 1.25), ("2026/27", 2.99, 1.11)]
    assert client.get("/api/v1/fiscal/years/2019-20").status_code == 404


ALL = [BASE, *(f"{BASE}/{p}" for p in ("lenders", "payments", "bonds", "history")), "/api/v1/fiscal/years",
       *(f"/api/v1/fiscal/years/{y}" for y in ("2026-27", "2025-26", "2024-25", "2023-24"))]


@pytest.mark.parametrize("path", ALL)
def test_every_source_opens_its_page_and_says_when_it_was_read(client, path):
    found = list(sources(get(client, path)))
    assert found
    for source in found:
        assert source["publisher"] and source["title"] and source["url"].startswith("https://")
        assert source["last_read_on"]
        assert source["link"] == source["url"] + (f"#page={source['page']}" if source["page"] else "")


def test_a_blocked_page_keeps_its_last_figure_with_the_date(client):
    kept = [c["source"] for c in get(client, f"{BASE}/bonds")["corrections"]] + [get(client, BASE)["risk"]["source"]]
    for source in kept:
        assert source["kept_because"] and source["last_read_on"] < "2026-12-22" and source["as_of"]


def test_a_file_that_does_not_add_up_is_refused():
    from services.fiscal_records import RECORDS_PATH, RecordsError, check_records

    good = json.loads(RECORDS_PATH.read_text())
    check_records(good)
    for change in (lambda d: d["debt"]["lenders"]["home"][0].update(million_kes=1),
                   lambda d: d["debt"]["bonds"]["rows"].pop(),
                   lambda d: d["debt"]["payments"]["years"][4].update(printed_pct=62.3),
                   lambda d: d["years"][1]["goes_to"].update(interest=1),
                   lambda d: d["debt"]["history"]["stock"][3].update(total_million=1),
                   lambda d: d["debt"]["total"]["source"].update(doc="missing")):
        bad = copy.deepcopy(good)
        change(bad)
        with pytest.raises(RecordsError):
            check_records(bad)
