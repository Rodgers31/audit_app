"""Read the document-bound KNBS county product series for one county."""

from hashlib import sha256
import json

from models import Country, DocumentStatus, EntityType, Extraction, SourceDocument
from services.county_identity import OFFICIAL_COUNTY_CODES, official_county_code

URL = "https://www.knbs.or.ke/wp-content/uploads/2025/12/2025-Gross-County-Product.pdf"
REPORT_URL = "https://www.knbs.or.ke/reports/2025-gross-county-product/"
SHA256 = "412af7c153b065b0e94cd74124274b12fade03554ccccad6ee50789b23661c2c"
ARTIFACT_BYTES = 11080945
MANIFEST_SHA256 = "bdefae64ad14b6e9f97451745a7d430f3c00f080eb1869245dfaa896ef61bbbb"
PUBLISHER = "Kenya National Bureau of Statistics"
TITLE = "Gross County Product 2025"
PARSER = "knbs-gcp-2025-table-8-and-10-v1"
YEARS = (2020, 2021, 2022, 2023, 2024)
TABLES = {
    "current_prices": ("Table 8", (32, 33), None),
    "constant_2016_prices": ("Table 10", (44, 45), 2016),
}


def reviewed_observations(observations):
    if not isinstance(observations, list) or len(observations) != len(OFFICIAL_COUNTY_CODES):
        return False
    encoded = json.dumps(observations, sort_keys=True, separators=(",", ":")).encode()
    return sha256(encoded).hexdigest() == MANIFEST_SHA256


def _vintage(year):
    return "provisional" if year == 2024 else "revised"


def county_gcp_context(session, entity):
    return county_gcp_contexts(session, [entity]).get(entity.id)


def county_gcp_contexts(session, entities, *, latest_only=False):
    """Validate the release once for the whole requested Kenyan county cohort."""
    country_ids = {e.country_id for e in entities if e.type == EntityType.COUNTY}
    if len(country_ids) != 1:
        return {}
    country_id = next(iter(country_ids))
    rows = (session.query(Extraction.id, Extraction.extracted_json)
            .join(SourceDocument, Extraction.source_document_id == SourceDocument.id)
            .join(Country, SourceDocument.country_id == Country.id)
            .filter(Country.iso_code == "KEN", Country.id == country_id,
                    SourceDocument.url == URL, SourceDocument.publisher == PUBLISHER,
                    SourceDocument.status == DocumentStatus.AVAILABLE, SourceDocument.http_status == 200,
                    Extraction.extractor == "pdf-receipt-v1")
            .order_by(Extraction.id).limit(2).all())
    if len(rows) != 1:
        return {}
    extraction_id, payload = rows[0]
    receipt = payload.get("response_receipt") if isinstance(payload, dict) else None
    if not isinstance(receipt, dict):
        return {}
    byte_check = receipt.get("byte_check")
    if not isinstance(byte_check, dict):
        return {}
    if not (
        receipt.get("status") == 200 and receipt.get("digest") == SHA256
        and receipt.get("byte_size") == ARTIFACT_BYTES and receipt.get("parser_version") == PARSER
        and receipt.get("request_url") == receipt.get("response_url") == URL
        and byte_check.get("status") == "matched"
        and byte_check.get("sha256") == SHA256
    ):
        return {}
    groups = receipt.get("observations")
    if not reviewed_observations(groups):
        return {}
    by_code = {group["county_code"]: group for group in groups}
    return {
        entity.id: _serialize_county(by_code[code], extraction_id, latest_only=latest_only)
        for entity in entities if entity.type == EntityType.COUNTY
        if (code := official_county_code(entity.canonical_name)) in by_code
    }


def _serialize_county(group, extraction_id, *, latest_only):
    code = group["county_code"]
    periods = []
    for basis, (table, pages, base_year) in TABLES.items():
        item = group.get(basis)
        if not isinstance(item, dict) or item.get("page") not in pages or item.get("table") != table:
            return None
        amounts = item.get("amounts_million")
        if (not isinstance(amounts, list) or len(amounts) != len(YEARS)
                or any(type(amount) is not int or not 0 <= amount < 100_000_000 for amount in amounts)):
            return None
        periods.extend({
            "year": year, "amount_kes": amount * 1_000_000, "price_basis": basis,
            "base_year": base_year, "vintage": _vintage(year), "table": table, "pdf_page": item["page"],
        } for year, amount in zip(YEARS, amounts, strict=True) if not latest_only or year == YEARS[-1])
    return {
        "observations": periods,
        "source": {"title": TITLE, "publisher": PUBLISHER, "url": URL, "report_url": REPORT_URL,
                   "sha256": SHA256, "published_month": "2025-12", "extraction_id": extraction_id},
        "unit": "KES", "precision_kes": 1_000_000, "county_code": code,
    }
