"""The rule that says which sum an audit finding disputes.

The fixture holds 77 real findings, each read by a person: 38 dispute one sum,
39 do not. They include the 25 largest county amounts the site published, of
which 22 were background (asset registers, whole-year totals, budgets).
``disputed`` is the person's answer, not the rule's.
"""

import json
from pathlib import Path

import pytest

from services.audit_disputed_amount import COUNTY_CEILING, disputed_amount

CASES = json.loads(
    (Path(__file__).parent / "fixtures" / "audit_disputed_amounts.json").read_text()
)

#: Findings that do dispute a sum where the rule says nothing. That is the
#: allowed way to be wrong; this list may shrink, never hide a wrong amount.
SILENT = {
    "OAG-CV-2022/2023-E26-P542",
    "OAG-CV-2023/2024-E34-P716",
    "OAG-CV-2021/2022-E3-P43",
    "OAG-CV-2024/2025-E11-P266",
    "OAG-BB-2020/2021-V22-P417",
    "OAG-CV-2024/2025-E36-P961",
    "OAG-CV-2021/2022-E22-P468",
    "OAG-CV-2021/2022-E30-P642",
}


def _rule(case):
    amount = disputed_amount(
        case["title"], case["text"], county=case["office"].endswith("County")
    )
    return None if amount is None else float(amount)


def test_the_cases_are_the_ones_the_plan_asked_for():
    given = [case for case in CASES if case["disputed"] is not None]
    assert len(CASES) >= 60 and len(given) >= 30 and len(CASES) - len(given) >= 30
    largest = [case for case in CASES if case["set"] == "largest"]
    assert len(largest) == 25
    assert sum(case["disputed"] is None for case in largest) == 22


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["ref"])
def test_the_rule_never_shows_a_sum_the_auditor_did_not_dispute(case):
    amount = _rule(case)
    if amount is None:
        assert case["disputed"] is None or case["ref"] in SILENT
    else:
        assert amount == case["disputed"]


def test_an_opening_balance_is_not_the_amount():
    assert (
        disputed_amount(
            "Weaknesses in Management of Fixed Assets",
            "Annex 6 of the financial statements reflects Kshs.42,723,737,078 being"
            " total assets owned by the County Executive. However, the County"
            " Executive did not maintain a register of land and buildings.",
            county=True,
        )
        is None
    )


def test_the_part_is_given_and_the_whole_it_sits_in_is_not():
    text = (
        "The statement of receipts and payments reflects use of goods and services"
        " of Kshs.2,131,630,395. The amount includes payments of Kshs.16,525,845"
        " that was not supported with invitation letters. In the circumstances, the"
        " accuracy of the subsistence amounting to Kshs.16,525,845 could not be"
        " confirmed."
    )
    assert disputed_amount("Unsupported Expenditure", text) == 16525845


def test_a_county_amount_above_any_county_budget_is_not_shown():
    text = (
        "Review revealed unsupported payments amounting to Kshs.1,161,493,708,846."
    )
    assert disputed_amount("Unsupported payments", text) > COUNTY_CEILING
    assert disputed_amount("Unsupported payments", text, county=True) is None


def test_two_problems_under_one_number_have_no_single_amount():
    text = (
        "124.1 Unconfirmed Remittance Unsupported deductions of Kshs.1,000,000 were"
        " made. 124.2 Payments to Officer Irregular payments of Kshs.2,000,000 were"
        " made."
    )
    assert disputed_amount("Human Resources", text) is None


@pytest.mark.parametrize("text", [None, "", "No sums here."])
def test_no_sum_no_amount(text):
    assert disputed_amount(None, text) is None


def test_a_sum_printed_with_a_point_for_a_comma_is_not_read_a_thousand_times_too_small():
    """Murang'a, 2020/21, page 186: the two totals differ by 215,871,704, and the
    site showed KES 215,871."""
    text = (
        "Inaccuracies in Compensation of Employees The statement of receipts and payments and as disclosed in"
        " Note 11 to the financial statements reflects compensation of employees expenditure totalling to"
        " Kshs.3,376,207,299. However, the payroll reflects a total expenditure of Kshs.3,592,079,003 resulting"
        " in an unreconciled variance of Kshs.215,871.704. Further, payment vouchers were not provided for audit."
        " In the circumstances, the accuracy and completeness of compensation of employees amounting to"
        " Kshs.3,376,207,299 could not be confirmed."
    )
    title = "Inaccuracies in Compensation of Employees"
    assert disputed_amount(title, text, county=True) is None
    assert float(disputed_amount(title, text.replace("215,871.704", "215,871.70"), county=True)) == 215871.70
