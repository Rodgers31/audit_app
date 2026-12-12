"""The exact KNBS 2022 county poverty and consumption distribution edition."""

from hashlib import sha256
import json

from models import Country, DocumentStatus, DocumentType, EntityType, Extraction, SourceDocument
from services.county_identity import OFFICIAL_COUNTY_CODES, official_county_code

URL = "https://www.knbs.or.ke/wp-content/uploads/2024/10/The-Kenya-Poverty-Report-2022.pdf"
REPORT_URL = "https://www.knbs.or.ke/reports/kenya-poverty-report-2022/"
SHA256 = "89bd399537c87627ca4134232be9a4c838024e40cd45c7a469f082e73b247f44"
SIZE = 4_301_681
MANIFEST_SHA256 = "3ece072dcbcf877ed88f3b610111e2a6fa8c9c15e45f66fb4d8cec17b61d1aad"
TITLE = "Kenya Poverty Report 2022"
PUBLISHER = "Kenya National Bureau of Statistics"
PARSER = "knbs-poverty-2022-county-annex-v1"
REFERENCE_YEAR = 2022
PUBLICATION_YEAR = 2024
GINI_NOT_IN_TABLE = "028"  # Elgeyo/Marakwet
TABLES = {
    "overall": ("Annex Table A1", (84, 85), "Overall poverty rates (individuals)"),
    "food": ("Annex Table B1", (90, 91), "Food poverty rates (individuals)"),
    "hardcore": ("Annex Table C1", (96, 97), "Hardcore poverty rates (individual)"),
}
METADATA = {"sha256": SHA256, "reference_year": REFERENCE_YEAR, "publication_year": PUBLICATION_YEAR,
            "dataset": PARSER, "report_url": REPORT_URL}


def reviewed_observations(observations):
    if not isinstance(observations, list) or len(observations) != len(OFFICIAL_COUNTY_CODES):
        return False
    payload = json.dumps(observations, sort_keys=True, separators=(",", ":")).encode()
    return sha256(payload).hexdigest() == MANIFEST_SHA256


def reviewed_receipt(receipt):
    if not isinstance(receipt, dict) or not isinstance(receipt.get("byte_check"), dict):
        return False
    check = receipt["byte_check"]
    return (
        receipt.get("status") == 200 and receipt.get("source_kind") == "pdf"
        and receipt.get("digest") == SHA256 and receipt.get("byte_size") == SIZE
        and receipt.get("parser_version") == PARSER
        and receipt.get("request_url") == receipt.get("response_url") == URL
        and check.get("status") == "matched" and check.get("sha256") == SHA256
        and reviewed_observations(receipt.get("observations"))
    )


def county_poverty_contexts(session, entities):
    """Look up one receipt for a single-country detail or comparison cohort."""
    country_ids = {entity.country_id for entity in entities if entity.type == EntityType.COUNTY}
    if len(country_ids) != 1:
        return {}
    (country_id,) = country_ids
    rows = (
        session.query(SourceDocument.meta, Extraction.id, Extraction.extracted_json)
        .join(Extraction, Extraction.source_document_id == SourceDocument.id)
        .join(Country, SourceDocument.country_id == Country.id)
        .filter(
            Country.iso_code == "KEN", Country.id == country_id, SourceDocument.url == URL,
            SourceDocument.publisher == PUBLISHER, SourceDocument.title == TITLE,
            SourceDocument.doc_type == DocumentType.REPORT, SourceDocument.status == DocumentStatus.AVAILABLE,
            SourceDocument.http_status == 200, Extraction.extractor == "pdf-receipt-v1",
        )
        .limit(2).all()
    )
    if len(rows) != 1:
        return {}
    meta, extraction_id, payload = rows[0]
    receipt = payload.get("response_receipt") if isinstance(payload, dict) else None
    if meta != METADATA or not reviewed_receipt(receipt):
        return {}
    cohorts = {row["county_code"]: row for row in receipt["observations"]}
    source = {"title": TITLE, "publisher": PUBLISHER, "url": URL, "report_url": REPORT_URL,
              "sha256": SHA256, "publication_year": PUBLICATION_YEAR, "extraction_id": extraction_id}
    return {
        entity.id: {**cohorts[code], "reference_year": REFERENCE_YEAR, "population_group": "individuals",
                    "estimate_type": "weighted_household_survey", "vintage": "published_edition", "source": source}
        for entity in entities if entity.type == EntityType.COUNTY
        if (code := official_county_code(entity.canonical_name)) in cohorts
    }
