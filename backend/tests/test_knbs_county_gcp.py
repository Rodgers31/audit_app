from copy import deepcopy
from datetime import datetime, timezone

import pytest

from models import DocumentStatus, DocumentType, Entity, EntityType, Extraction, SourceDocument

from seeding.config import SeedingSettings
from seeding.domains.opendata.gcp import read_pages
from seeding.domains.opendata.source import OpenDataSourceRefused
from services.county_identity import OFFICIAL_COUNTY_CODES
from services.knbs_gcp import ARTIFACT_BYTES, PARSER, PUBLISHER, SHA256, TITLE, URL, reviewed_observations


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


@pytest.mark.parametrize("field", ["response_receipt", "byte_check"])
@pytest.mark.parametrize("malformed", [None, [], "unavailable"])
def test_corrupt_optional_gcp_receipt_keeps_county_routes_available(client, db_session, seed_country,
                                                                   field, malformed):
    db_session.add(Entity(country_id=seed_country.id, type=EntityType.COUNTY,
                          canonical_name="Lamu", slug="lamu"))
    source = SourceDocument(country_id=seed_country.id, publisher=PUBLISHER, title=TITLE, url=URL,
                            fetch_date=datetime.now(timezone.utc), doc_type=DocumentType.REPORT,
                            status=DocumentStatus.AVAILABLE, http_status=200)
    db_session.add(source)
    db_session.flush()
    # Only enough binding metadata to exercise the corrupt shape. No values or
    # fabricated county observation can qualify as the publisher's data.
    receipt = {"status": 200, "digest": SHA256, "byte_size": ARTIFACT_BYTES, "parser_version": PARSER,
               "request_url": URL, "response_url": URL, "byte_check": {"status": "matched", "sha256": SHA256}}
    payload = {"response_receipt": receipt}
    (payload if field == "response_receipt" else receipt)[field] = malformed
    db_session.add(Extraction(source_document_id=source.id, extractor="pdf-receipt-v1",
                              extracted_json=payload))
    db_session.commit()

    listing = client.get("/api/v1/counties?include_gcp=true")
    assert listing.status_code == 200, listing.text
    assert listing.json()[0]["gcp_history"] is None

    profile = client.get("/api/v1/counties/005/comprehensive")
    assert profile.status_code == 200, profile.text
    assert profile.json()["economic_profile"]["gcp_history"] is None
