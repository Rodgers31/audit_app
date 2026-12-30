"""Exact ministerial and 47-county cash execution selection rules."""
from copy import deepcopy
from decimal import Decimal

import pytest

from seeding.domains.national_budget.ministerial_annex import parse_ministerial_annex
from seeding.pdf_parsers import CountyTableIncomplete, KENYAN_COUNTIES, _check_county_coverage, _execution_cell


def _annex():
    # The 10 labels and exact printed raw-KES cells transcribed from Annex XI,
    # PDF p.425, of the FY2025/26 CoB national annual report (SHA f99ec299…).
    labels_and_cells = [
        ("Agriculture,\nRural and Ur-\nban Development", "117,409,445,526", "103,982,369,979"),
        ("Energy, Infra-\nstructure and ICT", "608,173,170,231", "546,851,358,171"),
        ("General Eco-\nnomics and Commercial Affairs (GECA)", "74,942,459,319", "62,385,616,079"),
        ("Health", "164,919,354,943", "157,195,325,916"),
        ("Education", "757,496,906,213", "745,441,618,170"),
        ("Governance, Justice, Law and Order (GJLOS)", "328,205,478,104", "322,252,251,805"),
        ("Public Administration and International Relations (PAIR)", "377,500,261,940", "346,561,722,391"),
        ("National Security", "291,400,712,378", "289,733,214,864"),
        ("Social Protection, Culture and Recreation", "96,350,917,549", "91,574,624,503"),
        ("Environment Protection, Water and Natural Resources", "115,349,892,099", "105,037,155,112"),
        ("MDAs Total", "2,931,748,598,302", "2,771,015,256,990"),
    ]
    table = [
        ["MINISTERIAL BUDGET PERFORMANCE BY SECTOR", None, None, None, None, None, None],
        ["Sector", "Revised Gross Estimates (Kshs.)", "Net Estimates (Kshs.)",
         "Exchequer Issues (Kshs.)", "Expenditure (Kshs.)", "%", "%"],
    ]
    table.extend([[sector, gross, "1", "2", spent, None, None] for sector, gross, spent in labels_and_cells])
    return [{"page": 425, "text": "Annex XI: MDAs Expenditure by Sector\n", "tables": [table]}]


def test_raw_shillings_and_publisher_aggregate_match_exactly():
    observed = parse_ministerial_annex(_annex())
    assert observed.gross == Decimal("2931748598302")
    assert observed.expenditure == Decimal("2771015256990")
    assert observed.amounts["Public Administration and International Relations"][1] == Decimal("346561722391")
    assert observed.locator("MDAs Total", "Expenditure")["page"] == 425


@pytest.mark.parametrize("invalid", ("missing", "duplicate", "wrong_spending"))
def test_known_annex_layout_refuses_incomplete_or_wrong_cells(invalid):
    pages = deepcopy(_annex())
    table = pages[0]["tables"][0]
    if invalid == "missing":
        del table[4]
    elif invalid == "duplicate":
        table[4][0] = table[3][0]
    else:
        table[4][4] = table[4][3]
    with pytest.raises(ValueError, match="CoB ministerial annex"):
        parse_ministerial_annex(pages)


def _county_cells():
    return [{"county": name, "category": "Total", "allocated": Decimal("6.00"),
             "absorbed": Decimal(0) if index == 0 else Decimal("4.00")}
            for index, name in enumerate(KENYAN_COUNTIES)]


def test_consolidated_county_both_totals_allow_only_published_precision():
    entries = _county_cells()
    _check_county_coverage(entries, ["Total", "282.00", "184.01"], "official.pdf", 1, expenditure_col=2)
    with pytest.raises(CountyTableIncomplete, match="absorbed does not reconcile"):
        _check_county_coverage(entries, ["Total", "282.00", "186.01"], "official.pdf", 1, expenditure_col=2)


def test_county_expenditure_dashes_remain_absent_and_duplicate_rejects():
    assert _execution_cell("0.00") == Decimal(0)
    assert _execution_cell("-") is None
    assert _execution_cell("") is None
    entries = _county_cells()
    entries[0]["absorbed"] = None
    with pytest.raises(CountyTableIncomplete, match="absorbed cells are incomplete"):
        _check_county_coverage(entries, ["Total", "282.00", "184.00"], "official.pdf", 1, expenditure_col=2)
    entries.append(entries[0])
    with pytest.raises(CountyTableIncomplete, match="one Total per county"):
        _check_county_coverage(entries, ["Total", "282.00", "184.00"], "official.pdf", 1, expenditure_col=2)
