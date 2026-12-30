from copy import deepcopy

import pytest

from seeding.config import SeedingSettings
from seeding.domains.opendata.poverty import _CHAPTER_TABLES, read_pages
from seeding.domains.opendata.source import OpenDataSourceRefused
from services.county_identity import OFFICIAL_COUNTY_CODES
from services.knbs_poverty import GINI_NOT_IN_TABLE, TABLES


@pytest.fixture
def pages():
    result = {}
    for measure, (table, (first, second), heading) in TABLES.items():
        omitted, chapter_page, chapter_table, chapter_heading = _CHAPTER_TABLES[measure]
        label = f"{table}: {heading} by residence and county , 2022"
        header = "Contribution to Poverty\nRate (%) Gap (%) Population ('000)"
        counties = [(code, name) for code, name in OFFICIAL_COUNTY_CODES.items() if code != omitted]
        for page, subset in ((first, counties[:23]), (second, counties[23:])):
            rows = [f"{name} 30.0 (2.01) 5.0 (0.50) 2.0 (0.10) 1.0 (0.1) 2.0 (0.1) 3.0 (0.1) 100 30"
                    for _, name in subset]
            result[page] = "\n".join([label, header, *rows])
        values = "0.0 0.0 0.0 0.0 100 -" if measure == "hardcore" else "30.0 2.0 5.0 2.0 100 30"
        result[chapter_page] = (
            f"{chapter_table}: {chapter_heading} poverty rates (individuals) by residence and county, 2022\n"
            f"Headcount Distribution of Poverty Gap Poor (‘000)\n{OFFICIAL_COUNTY_CODES[omitted]} {values}"
        )
    result[105] = (
        "Annex Table E.2: Overall child poverty by age group, residence and county, 2022\n"
        "Residence/ Total population 0-5 Years\n(%) Error\n"
        f"{OFFICIAL_COUNTY_CODES['023']} 30.0 2.03 100 " + "1.0 2.0 3 " * 3 + "1.0 2.0 3"
    )
    result[59] = "Table 4.6: Gini index, 2015/16 - 2022\n2015/16 2019 2020 2021 2022\n" + "\n".join(
        f"{name} 30.55 40.21 41.45 19.25 37.55" for code, name in OFFICIAL_COUNTY_CODES.items()
        if code != GINI_NOT_IN_TABLE
    )
    return result


def test_poverty_preserves_printed_zero_missing_count_and_missing_gini(pages):
    counties = {county["county_code"]: county for county in read_pages(pages)}
    assert len(counties) == 47
    assert counties["022"]["hardcore"]["headcount_pct"] == "0.0"
    assert counties["022"]["hardcore"]["people_below_line_thousands"] is None
    assert counties["022"]["hardcore"]["headcount_se_pp"] is None
    assert counties["028"]["consumption_gini"] is None
    assert counties["023"]["overall"]["standard_error_source"]["pdf_page"] == 105
    assert counties["023"]["overall"]["headcount_se_pp"] == "2.03"
    assert counties["023"]["overall"]["gap_se_pp"] is None


@pytest.mark.parametrize("fault", ["household", "period", "substitute", "duplicate", "population", "error_basis"])
def test_changed_county_coverage_or_denominator_is_refused(pages, fault):
    inputs = deepcopy(pages)
    if fault == "household":
        inputs[84] = inputs[84].replace("(individuals)", "(households)")
    elif fault == "period":
        inputs[90] = inputs[90].replace(", 2022", ", 2021")
    elif fault == "substitute":
        inputs[59] += "\nElgeyo Marakwet 30.55 40.21 41.45 19.25 37.55"
    elif fault == "duplicate":
        inputs[85] += "\n" + inputs[84].splitlines()[-1]
    elif fault == "population":
        inputs[55] = inputs[55].replace("100 -", "199 -")
    else:
        inputs[105] = inputs[105].replace("30.0 2.03 100", "33.0 2.03 100")
    with pytest.raises(OpenDataSourceRefused):
        read_pages(inputs)


def test_poverty_option_defaults_off_and_rejects_an_implicit_opt_in():
    assert SeedingSettings().knbs_poverty_context_enabled is False
    with pytest.raises(ValueError, match="requires true or false"):
        SeedingSettings(knbs_poverty_context_enabled="yes")
