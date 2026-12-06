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


@pytest.fixture
def nyandarua_pages():
    def row(column, label, budget, spent):
        cells = [""] * 24
        cells[column], cells[column + 6], cells[column + 12] = label, budget, spent
        return cells

    summary = ["Development", None, None, "3,437,087,858", None, None, "1,814,667,438"]
    executive = row(4, "", "3,437,087,858", "1,814,667,438")
    executive[1] = "Grand Total"
    health = row(3, "Infrastructure and\nEquipment", "164,361,448", "155,289,832")
    education = row(4, "ECDE", "74,099,220", "35,795,680")
    roads = row(3, "Transport (Including\nfuel level, General\nAdministration &\nSupport Services)", "930,988,321", "705,280,766")
    label = "Sub-Programme Approved Estimates Actual Expenditure as of 30th June, 2026"

    def page(visible, tables=()):
        return SimpleNamespace(extract_text=lambda: visible, extract_tables=lambda: tables)

    return {
        1: page("County Government of Nyandarua\n2025/26 FY Fourth Quarter Budget Implementation Report\n"
                "Implementation status as at 30th June 2026"),
        19: page("Table 9: summary of expenditures\nExpenditure in Kes.\n"
                 "Table 10: Budget Execution By Programmes and Sub-Programmes Report As At 30th June 2026 (Fy 2025-26)\n"
                 "Recurrent Development Recurrent Development", [[summary]]),
        22: page(label, [[health, education]]),
        24: page(label, [[roads, executive]]),
    }


def test_nyandarua_reads_one_complete_development_example_per_service(nyandarua_pages):
    from seeding.county_service_sources import _nyandarua, reviewed_nyandarua_manifest

    rows = _nyandarua(nyandarua_pages)
    assert reviewed_nyandarua_manifest(rows)
    assert [row["service"] for row in rows] == ["health", "education", "roads"]
    assert {row["actual_basis"] for row in rows} == {"county_reported_development"}
    assert [row["locator"]["page"] for row in rows] == [22, 22, 24]
    assert [row["actual_expenditure_kes"] for row in rows] == [155_289_832, 35_795_680, 705_280_766]


def test_nyandarua_preserves_printed_zero_and_refuses_missing_or_wrong_period(nyandarua_pages):
    from seeding.county_service_sources import _nyandarua, reviewed_nyandarua_manifest

    table = nyandarua_pages[22].extract_tables()[0]
    table[1][16] = "0"
    mutated = _nyandarua(nyandarua_pages)
    assert mutated[1]["actual_expenditure_kes"] == 0
    assert not reviewed_nyandarua_manifest(mutated)

    table[1][16] = "-"
    with pytest.raises(ValueError, match="missing or malformed"):
        _nyandarua(nyandarua_pages)

    table[1][16] = "35,795,680"
    nyandarua_pages[22].extract_text = lambda: "Sub-Programme Approved Estimates Actual Expenditure as of 31st March, 2026"
    with pytest.raises(ValueError, match="period, column, units or basis changed"):
        _nyandarua(nyandarua_pages)


def test_nyandarua_refuses_development_columns_that_do_not_reconcile(nyandarua_pages):
    from seeding.county_service_sources import _nyandarua

    nyandarua_pages[24].extract_tables()[0][1][16] = "1,814,667,437"
    with pytest.raises(ValueError, match="development columns disagree"):
        _nyandarua(nyandarua_pages)
