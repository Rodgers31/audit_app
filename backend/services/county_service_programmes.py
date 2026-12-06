"""Exact, selected county programme examples for public education."""

from models import Country, DocumentStatus, DocumentType, Extraction, SourceDocument
from seeding.county_service_sources import END, NYANDARUA, PARSER, PERIOD, publisher_for, reviewed_nyandarua_manifest
from services.county_identity import OFFICIAL_COUNTY_CODES


def public_county_service_programmes(db):
    edition = NYANDARUA
    candidates = (
        db.query(SourceDocument, Extraction)
        .join(Country, SourceDocument.country_id == Country.id)
        .outerjoin(Extraction, Extraction.source_document_id == SourceDocument.id)
        .filter(Country.iso_code == "KEN", SourceDocument.url == edition.url)
        .limit(2).all()
    )
    counties = []
    if len(candidates) == 1:
        document, extraction = candidates[0]
        observations = _reviewed_rows(document, extraction)
        if observations is not None:
            counties = [{
                "county_code": edition.code,
                "county_name": edition.county,
                "source": {
                    "publisher": publisher_for(edition),
                    "title": edition.title,
                    "url": edition.url,
                    "sha256": edition.sha256,
                },
                "programmes": observations,
            }]
    return {
        "status": "success" if counties else "no_data",
        "coverage": "selected_development_programmes",
        "county_count": len(counties),
        "total_counties": len(OFFICIAL_COUNTY_CODES),
        "period": PERIOD,
        "as_at": END,
        "counties": counties,
    }


def _reviewed_rows(document, extraction):
    edition = NYANDARUA
    if (
        document.title != edition.title or document.publisher != publisher_for(edition)
        or document.status != DocumentStatus.AVAILABLE or document.doc_type != DocumentType.REPORT
        or document.http_status != 200
        or document.meta != {"dataset": "named_county_service_programmes", "artifact_sha256": edition.sha256}
        or extraction is None or extraction.extractor != "pdf-receipt-v1" or extraction.page_number != 22
        or not isinstance(extraction.extracted_json, dict)
    ):
        return None
    receipt = extraction.extracted_json.get("response_receipt")
    if not isinstance(receipt, dict) or not isinstance(receipt.get("byte_check"), dict):
        return None
    if (
        receipt.get("parser_version") != PARSER or receipt.get("source_kind") != "pdf"
        or receipt.get("status") != 200 or receipt.get("request_url") != edition.url
        or receipt.get("response_url") != edition.url or receipt.get("byte_size") != edition.size
        or receipt.get("digest") != edition.sha256 or receipt.get("storage_key") != edition.sha256
        or receipt["byte_check"].get("status") != "matched" or receipt["byte_check"].get("sha256") != edition.sha256
    ):
        return None
    rows = receipt.get("observations")
    return rows if reviewed_nyandarua_manifest(rows) else None
