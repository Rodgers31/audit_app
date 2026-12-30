"""Exact, selected county programme examples for public education."""

from collections import defaultdict

from models import Country, DocumentStatus, DocumentType, Extraction, SourceDocument
from seeding.county_service_sources import (
    END, MAKUENI_CBROP, MAKUENI_PBB, PERIOD, PUBLISHED_EDITIONS, PUBLISHED_SEARCH_PAGES,
    publisher_for, reviewed_public_receipt,
)
from services.county_identity import OFFICIAL_COUNTY_CODES


def public_county_service_programmes(db):
    candidates = defaultdict(list)
    rows = (
        db.query(SourceDocument, Extraction)
        .join(Country, SourceDocument.country_id == Country.id)
        .outerjoin(Extraction, Extraction.source_document_id == SourceDocument.id)
        .filter(Country.iso_code == "KEN", SourceDocument.url.in_([edition.url for edition in PUBLISHED_SEARCH_PAGES]))
        .all()
    )
    for document, extraction in rows:
        candidates[document.url].append((document, extraction))
    def reviewed(edition):
        matches = candidates[edition.url]
        return _reviewed_rows(edition, *matches[0]) if len(matches) == 1 else None

    counties = []
    for edition in PUBLISHED_EDITIONS:
        observations = reviewed(edition)
        if edition == MAKUENI_CBROP and observations is not None:
            observations = _with_makueni_budget_comparison(observations, reviewed(MAKUENI_PBB))
        if observations is None:
            continue
        counties.append({
            "county_code": edition.code,
            "county_name": edition.county,
            "coverage": observations[0]["coverage"],
            "source": {
                "publisher": publisher_for(edition),
                "title": edition.title,
                "url": edition.url,
                "sha256": edition.sha256,
            },
            "programmes": observations,
        })
    return {
        "status": "success" if counties else "no_data",
        "coverage": ("selected_county_programmes" if any(county["coverage"] == "selected_county_programme" for county in counties)
                     else "selected_development_programmes"),
        "county_count": len(counties),
        "total_counties": len(OFFICIAL_COUNTY_CODES),
        "period": PERIOD,
        "as_at": END,
        "counties": counties,
    }


def _with_makueni_budget_comparison(observations, budget_rows):
    if budget_rows is None:
        return None
    health, education, roads = observations
    summary, _, detail = budget_rows
    summary_amount = summary["approved_budget_kes"]
    detail_amount = detail["approved_budget_kes"]
    if summary_amount != roads["approved_budget_kes"] or detail_amount <= summary_amount:
        return None
    comparison = {
        "url": MAKUENI_PBB.url, "sha256": MAKUENI_PBB.sha256,
        "page": detail["locator"]["page"], "table": detail["locator"]["table"],
        "reported_kes": detail_amount, "difference_kes": detail_amount - summary_amount,
    }
    return [health, education, {**roads, "approved_budget_comparison": comparison}]


def _reviewed_rows(edition, document, extraction):
    if (
        document.title != edition.title or document.publisher != publisher_for(edition)
        or document.status != DocumentStatus.AVAILABLE or document.doc_type != DocumentType.REPORT
        or document.http_status != 200
        or document.meta != {"dataset": "named_county_service_programmes", "artifact_sha256": edition.sha256}
        or extraction is None or extraction.extractor != "pdf-receipt-v1"
        or extraction.page_number != PUBLISHED_SEARCH_PAGES[edition]
        or not isinstance(extraction.extracted_json, dict)
    ):
        return None
    receipt = extraction.extracted_json.get("response_receipt")
    return receipt["observations"] if reviewed_public_receipt(edition, receipt) else None
