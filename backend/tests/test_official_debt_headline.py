"""A public headline needs the observed stock, period and immutable report."""
from copy import deepcopy

import pytest

from services.national_debt_headline import cbk_june_observation


def verified_stock():
    # These are the printed June row in CBK Table 4.1.3, in raw KES.
    cells = {"total": 13_097_471_100_000, "external": 5_770_269_000_000, "domestic": 7_327_202_100_000}
    return {
        **cells, "year": 2026, "unit": "KES", "period": {"stock_as_of_month": "2026-06"},
        "qualifications": {key: {
            "status": "verified", "document_bytes_checked": True, "value_checked": True, "source_kind": "pdf",
            "source_document_id": 2562, "receipt_id": 11579, "publisher": "Central Bank of Kenya",
            "source_url": "https://www.centralbank.go.ke/uploads/statistical_bulletin/75890805_Statistical%20Bulletin%20-%20June%202026.pdf",
            "digest": "1e813b3a6f0009273a3bd9cf904e2fdf6e91cdd56425d16b2bd0d0cea8c707cd",
            "locator": {"page": 56, "cell": f"2026-06 / {key}", "table": "4.1.3 Deficit Financing and Public Debt"},
        } for key in cells},
    }


def test_cbk_stock_uses_the_reported_month_amount_and_working_pdf():
    row = verified_stock()
    result = cbk_june_observation(row)
    assert result["as_of"] == "2026-06-30"
    assert result["scope"] == "gross_public_and_publicly_guaranteed_debt"
    assert result["total_debt_kes"] == row["total"]
    assert result["domestic_debt_kes"] + result["external_debt_kes"] == row["total"]
    assert result["source"]["url"].endswith("/documents/75890805_Statistical-Bulletin-June-2026.pdf")
    assert result["source"]["page"] == 56
    assert result["review_status"] == "provisional"
    assert result["component_rounding_difference_kes"] == 0


@pytest.mark.parametrize("mutation", [
    {"status": "qualified"}, {"document_bytes_checked": False}, {"value_checked": False},
    {"publisher": "World Bank"}, {"source_url": "https://example.org/bulletin.pdf"}, {"digest": "a" * 64},
    {"locator": {"page": 57, "cell": "2026-06 / total", "table": "4.1.3 Deficit Financing and Public Debt"}},
])
def test_unconfirmed_total_has_no_headline(mutation):
    row = verified_stock()
    row["qualifications"]["total"].update(mutation)
    assert cbk_june_observation(row) is None


def test_period_units_component_membership_and_rounding():
    row = verified_stock()
    for key, bad in (("year", 2025), ("unit", "million_KES"), ("period", {"stock_as_of_month": "2026-05"}),
                     ("domestic", 8_000_000_000_000), ("total", float("nan"))):
        assert cbk_june_observation({**row, key: bad}) is None
    mixed = deepcopy(row)
    mixed["qualifications"]["domestic"]["receipt_id"] += 1
    result = cbk_june_observation(mixed)
    assert result["total_debt_kes"] == row["total"]
    assert result["domestic_debt_kes"] is result["external_debt_kes"] is None


def test_empty_timeline_does_not_substitute_the_loan_register(client, db_session):
    import main
    main.clear_all_caches()
    response = client.get("/api/v1/debt/headline")
    assert response.status_code == 200
    assert response.json() == {"status": "no_data", "observation": None}


def test_newly_registered_stock_and_db_unavailability_are_visible_immediately(client, monkeypatch):
    from sqlalchemy.exc import OperationalError
    from services import national_debt_headline as reader

    path = "/api/v1/debt/headline"
    registered = {"as_of": "2026-09-30"}
    answers = iter([None, registered])

    def read(_db):
        return next(answers)

    monkeypatch.setattr(reader, "national_debt_headline", read)
    assert client.get(path).json() == {"status": "no_data", "observation": None}
    response = client.get(path)
    assert response.json() == {"status": "success", "observation": registered}
    assert response.headers["cache-control"] == "no-store"

    def database_offline(_db):
        raise OperationalError("read", {}, RuntimeError("unavailable"))

    monkeypatch.setattr(reader, "national_debt_headline", database_offline)
    assert client.get(path).status_code == 503
