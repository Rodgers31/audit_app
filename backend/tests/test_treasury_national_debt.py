"""Controls for publisher scope, coverage and immutable Treasury receipts."""

from copy import deepcopy

import pytest

from seeding.treasury_national_debt import TreasuryEditionRefused, parse_monthly, parse_quarterly
from services.treasury_national_debt import AS_OF, MONTHLY, PARSER, SCOPE, exact_acquisition, read_receipt


@pytest.fixture
def monthly_text():
    return (
        "THE NATIONAL TREASURY PUBLIC DEBT BULLETIN SEPTEMBER 2026",
        "2. Public Debt Stock As at the end of September 2026, total public debt stood at Ksh 13,532.78 billion. "
        "In nominal terms. Domestic debt stock amounted to Ksh 7,784.63 billion. External debt stock was Ksh "
        "5,748.16 billion. Composition of Public and Publicly Guaranteed Debt (September 2026)",
        "Annex III: Stock of Domestic Debt as at the End of September 2026 in Ksh (Millions)\n"
        "Aug-26 Sep-26 Difference\nTOTALS 7,668,390.01 7,784,628.30 116,238.29\nSource: National Treasury",
        "Annex 11: Stock of Public and Publicly Guaranteed External Debt by Source as at the End of September 2026 "
        "in Ksh (Millions)\nAugust 2026 September 2026\nCENTRAL GOVERNMENT+ 5,799,127.38 5,748,155.45 (50,971.93)\n"
        "GUARANTEED TOTAL DEBT",
    )


@pytest.fixture
def quarterly_text():
    return (
        "The National Treasury and Economic Planning Financial Year 2026/2027 "
        "Period Ending 30th September, 2026 November 2026, Edition",
        "Total public and publicly guaranteed debt stock as at end of 30th September, 2026\n"
        "Table 11: Kenya’s Public and Publicly Guaranteed Debt, September, 2024 to September, 2026 (KSh. Millions)\n"
        "* Provisional Source of Data: National Treasury",
        "Sep-26*\n",
        "SUB — TOTAL EXTERNAL 5,793,666 5,748,155\nSUB-TOTAL DOMESTIC 7,327,202 7,784,628\n"
        "GRAND TOTAL GROSS 13,120,868 13,532,784\nGRAND TOTAL NET 12,650,249 12,973,453",
    )


def test_bulletin_and_qebr_preserve_both_printed_precisions(monthly_text, quarterly_text):
    month = parse_monthly(*monthly_text)
    assert (month["total_debt_kes"], month["domestic_debt_kes"], month["external_debt_kes"]) == (
        13_532_780_000_000, 7_784_630_000_000, 5_748_160_000_000,
    )
    assert month["component_rounding_difference_kes"] == month["precision_kes"] == 10_000_000
    assert month["annex"]["component_total_kes"] == 13_532_783_750_000
    quarter = parse_quarterly(*quarterly_text, month)
    assert quarter["total_debt_kes"] == 13_532_784_000_000
    assert quarter["component_rounding_difference_kes"] == -1_000_000
    assert quarter["precision_kes"] == 1_000_000
    assert quarter["review_status"] == "provisional"
    assert month["as_of"] == quarter["as_of"] == AS_OF
    assert month["scope"] == quarter["scope"] == SCOPE


@pytest.mark.parametrize(
    ("index", "old", "new"),
    [
        (0, "SEPTEMBER", "AUGUST"),
        (1, "billion", "million"),
        (1, "In nominal terms", "In present value terms"),
        (1, "13,532.78", "13,532.79"),
        (1, "5,748.16 billion", "—"),
        (2, "(Millions)", "(Billions)"),
        (3, "GUARANTEED TOTAL DEBT", "CENTRAL GOVERNMENT TOTAL DEBT"),
    ],
)
def test_monthly_refuses_wrong_edition_units_scope_or_unreconciled_points(monthly_text, index, old, new):
    changed = list(monthly_text)
    changed[index] = changed[index].replace(old, new)
    with pytest.raises(TreasuryEditionRefused):
        parse_monthly(*changed)


@pytest.mark.parametrize(
    ("index", "old", "new"),
    [
        (1, "* Provisional", ""),
        (2, "Sep-26*", "Jun-26*"),
        (3, "13,532,784", "13,532,783"),
        (3, "5,748,155", "5,748,156"),
        (3, "GRAND TOTAL GROSS", "GRAND TOTAL NET"),
        (3, "7,784,628", "-"),
    ],
)
def test_qebr_refuses_wrong_column_status_net_or_rounded_values(monthly_text, quarterly_text, index, old, new):
    changed = list(quarterly_text)
    changed[index] = changed[index].replace(old, new)
    with pytest.raises(TreasuryEditionRefused):
        parse_quarterly(*changed, parse_monthly(*monthly_text))


def test_exact_acquisition_withholds_changed_origin_older_or_incomplete_receipt():
    receipt = {
        "source_kind": "pdf", "status": 200, "byte_size": MONTHLY.size, "digest": MONTHLY.digest,
        "request_url": MONTHLY.url, "response_url": MONTHLY.url,
        "request": {"method": "GET", "url": MONTHLY.url},
        "byte_check": {"status": "matched", "sha256": MONTHLY.digest}, "storage_key": MONTHLY.digest,
        "parser_version": PARSER, "observations": [{"as_of": AS_OF}],
    }
    assert exact_acquisition(receipt, MONTHLY)
    assert read_receipt(receipt, MONTHLY) is None
    for replacement in (
        {"status": 206},
        {"response_url": MONTHLY.url.replace("September", "August")},
        {"byte_size": MONTHLY.size - 1},
        {"storage_key": None},
    ):
        assert not exact_acquisition({**receipt, **replacement}, MONTHLY)
    wrong_request = deepcopy(receipt)
    wrong_request["request"]["method"] = "HEAD"
    assert not exact_acquisition(wrong_request, MONTHLY)
