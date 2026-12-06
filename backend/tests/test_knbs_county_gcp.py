from copy import deepcopy

import pytest

from seeding.config import SeedingSettings
from seeding.domains.opendata.gcp import read_pages
from seeding.domains.opendata.source import OpenDataSourceRefused
from services.county_identity import OFFICIAL_COUNTY_CODES
from services.knbs_gcp import reviewed_observations


def pages():
    rows = [f"{name.upper()} 0 10 20 30 40" for name in OFFICIAL_COUNTY_CODES.values()]
    totals = "Total 0 470 940 1,410 1,880"
    header = "County 2020 2021 2022 2023 2024*"
    nominal = "Current Prices (KSh Million)"
    real = "Constant (2016=100) Prices, KSh Million"
    return {
        9: "* Provisional\n+ Revised",
        32: "\n".join(("Table 8: Gross County Product at Current Prices+, 2020–2024", nominal, header, *rows[:18])),
        33: "\n".join((nominal, header, *rows[18:], totals)),
        44: "\n".join(("Table 10: Gross County Product at Constant 2016 Prices+, 2020–2024", real, header, *rows[:31])),
        45: "\n".join((real, header, *rows[31:], totals)),
    }


def test_zero_is_observed_not_a_missing_cell_and_bases_keep_independent_locators():
    observations, reconciliation = read_pages(pages())
    assert len(observations) == 47
    nairobi = observations[46]
    assert nairobi["county_code"] == "047"
    assert nairobi["current_prices"] == {"page": 33, "table": "Table 8", "amounts_million": [0, 10, 20, 30, 40]}
    assert nairobi["constant_2016_prices"] == {"page": 45, "table": "Table 10", "amounts_million": [0, 10, 20, 30, 40]}
    assert reconciliation["current_prices"]["county_sum_minus_total_million"] == [0, 0, 0, 0, 0]
    assert not reviewed_observations(observations), "synthetic amounts cannot qualify as a reviewed official edition"


@pytest.mark.parametrize(("page", "old", "new"), [
    (9, "* Provisional", "* Final"),
    (32, "2024*", "2025*"),
    (32, "KSh Million", "KSh Billion"),
    (44, "2016=100", "2015=100"),
    (33, "NAIROBI", "UNKNOWN COUNTY"),
    (33, "NAIROBI", "MOMBASA"),
    (33, "NAIROBI 0", "NAIROBI -"),
    (45, "1,880", "1,000"),
])
def test_changed_period_basis_coverage_missing_and_unreconciled_total_are_refused(page, old, new):
    wrong = deepcopy(pages())
    wrong[page] = wrong[page].replace(old, new)
    with pytest.raises(OpenDataSourceRefused):
        read_pages(wrong)


def test_gcp_context_is_default_off_and_only_explicitly_enabled():
    assert SeedingSettings().knbs_gcp_context_enabled is False
    assert SeedingSettings(knbs_gcp_context_enabled=True).knbs_gcp_context_enabled is True
    with pytest.raises(ValueError):
        SeedingSettings(knbs_gcp_context_enabled="yes")
