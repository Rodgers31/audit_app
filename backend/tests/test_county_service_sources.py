from types import SimpleNamespace

import pytest

from scripts.register_county_service_receipts import register
from seeding.county_service_sources import MAKUENI, _mombasa_programme, _observation, _require, _source_amount


def test_explicit_zero_and_precision_are_preserved_but_missing_is_refused():
    assert _source_amount("0") == 0
    assert _source_amount("3,460.16", 1_000_000) == 3_460_160_000
    for missing in (None, "", "–", "-", "not available"):
        with pytest.raises(ValueError, match="missing or malformed"):
            _source_amount(missing)


def test_mombasa_reads_final_approved_and_comparable_actual_for_both_expense_types():
    table = [
        ["Roads Infrastructure Development", None, None, "RECURRENT", None, None,
         "9,999", None, None, "120", None, None, "0", None, None],
        ["", "", "", "", "DEVELOPMENT", "", "", "8,888", "", "", "40", "", "", "20", ""],
    ]
    assert _mombasa_programme(table, "Roads Infrastructure Development") == (120, 40, 0, 20)
    table[-1][-2] = "-"
    with pytest.raises(ValueError, match="missing or malformed"):
        _mombasa_programme(table, "Roads Infrastructure Development")


def test_incompatible_basis_and_unobserved_amount_stay_explicit_in_receipt_shape():
    observation = _observation(
        MAKUENI, "Health Services department", "Table 48", 110, "Budget only",
        None, "no_actual_in_budget_book", totals=(40, None),
        stage="supporting_budget_only", notes="Reviewed budget only.",
    )
    assert observation["actual_expenditure_kes"] is None
    assert observation["as_at"] is None
    assert observation["period"] == "FY 2025/26"
    assert observation["county_code"] == "017"


def test_incomplete_source_inventory_is_rejected_before_writing():
    with pytest.raises(ValueError, match="complete reviewed county service edition inventory"):
        register(None, [(MAKUENI, {})])


@pytest.mark.parametrize("printed", ["FY 2024/25 (Kshs.)", "FY 2025/26 (Kshs. million)"])
def test_changed_period_or_units_are_rejected(printed):
    page = SimpleNamespace(extract_text=lambda: printed)
    with pytest.raises(ValueError, match="period, column, units or basis changed"):
        _require(page, "FY 2025/26 (Kshs.)")
