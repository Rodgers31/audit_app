"""Preview or retain the two unresolved FY 2024/25 KRA press/infographic comparisons."""

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path

from sqlalchemy import select, text

from models import Country, DocumentType, RevenueBySource, SourceDocument
from seeding.config import get_settings
from seeding.domains.revenue_by_source import historical_annual, writer
from seeding.domains.revenue_by_source.annual_publication import AnnualArtifacts
from seeding.http_client import SeedingHttpClient
from seeding.native_report_authority import lock_native_domain
from services.receipt_store import LocalReceiptStore, configured_receipt_store

PRESS_URL = "https://www.kra.go.ke/news-center/press-release/2235-kra-grows-revenue-by-6-8-despite-tough-economic-environment-4"
INFOGRAPHIC_URL = "https://www.kra.go.ke/images/publications/ANNUAL-REVENUE-PERFORMANCE-FY-2024-25-KRA-Corporate-Colours.pdf"
PERIOD = historical_annual.CONFLICT_PERIOD
PRESS_PARSER = "kra-annual-fy2024-25-press-conflicts-v1"
REPORT_PARSER = "kra-annual-fy2024-25-infographic-conflicts-v1"
PUBLISHER = "Kenya Revenue Authority"
_REVIEW = json.loads(Path(historical_annual.__file__).with_name("kra_fy2024_25_conflicts.json").read_text())


def _parse_press(body):
    return historical_annual._press_observations(body, _REVIEW)


def acquire(client):
    press = historical_annual._acquire(client, PRESS_URL, "text/html", PRESS_PARSER, _parse_press,
                                       max_bytes=2 * 1024 * 1024)
    report = historical_annual._acquire(
        client, INFOGRAPHIC_URL, "application/pdf", REPORT_PARSER,
        lambda body: historical_annual._report_observations(body, _REVIEW),
        max_bytes=_REVIEW["infographic_bytes"],
    )
    return AnnualArtifacts(PERIOD, PRESS_URL, press, report, web_kind="press")


def _checked_comparisons(artifacts):
    if (not isinstance(artifacts, AnnualArtifacts) or artifacts.fiscal_year != PERIOD or artifacts.source_url != PRESS_URL or artifacts.web_kind != "press"
            or artifacts.web.get("parser_version") != PRESS_PARSER
            or artifacts.report is None or artifacts.report.get("parser_version") != REPORT_PARSER):
        raise ValueError("The exact reviewed FY 2024/25 KRA comparison pair is required")
    for receipt, url, media, parse in (
        (artifacts.web, PRESS_URL, "text/html", _parse_press),
        (artifacts.report, INFOGRAPHIC_URL, "application/pdf",
         lambda body: historical_annual._report_observations(body, _REVIEW)),
    ):
        if receipt.get("observations") != parse(historical_annual._body(receipt, url, media)):
            raise ValueError("KRA comparison observations do not match the retained publisher bytes")
    cells = artifacts.comparisons()
    if set(cells) != set(_REVIEW["cells"]) or any(cell["status"] != "disputed" for cell in cells.values()):
        raise ValueError("Both reviewed FY 2024/25 KRA disagreements must be present")
    return cells


def _source(session, country_id, url, title):
    documents = session.scalars(select(SourceDocument).where(
        SourceDocument.url == url,
    ).limit(2).execution_options(populate_existing=True)).all()
    if len(documents) > 1:
        raise ValueError("KRA comparison publisher document is ambiguous")
    if documents:
        document = documents[0]
        if (document.country_id != country_id or document.publisher != PUBLISHER
                or document.doc_type != DocumentType.REPORT):
            raise ValueError("Existing document conflicts with the reviewed KRA publisher")
        return document
    document = SourceDocument(country_id=country_id, url=url, title=title, publisher=PUBLISHER,
                              doc_type=DocumentType.REPORT, fetch_date=datetime.now(timezone.utc))
    session.add(document)
    session.flush()
    return document


def _comparison_receipt(session, source, receipt, *, extractor):
    previous = historical_annual.previous_receipt(session, source.id, receipt, extractor=extractor,
                                                 parse_press=_parse_press)
    if previous:
        return previous
    extraction_id = writer._annual_receipt(session, source, receipt, extractor)
    if extraction_id is None:
        raise ValueError("KRA comparison failed retained receipt readback")
    return extraction_id, receipt["digest"]


def register(session, artifacts, *, apply=False):
    """Preflight publisher receipts or atomically attach disagreements to the two accepted rows."""
    cells = _checked_comparisons(artifacts)
    if not apply:
        return cells
    if session.scalar(text("SHOW transaction_isolation")) != "read committed":
        raise ValueError("KRA comparison registration requires PostgreSQL READ COMMITTED")
    with session.begin_nested():
        lock_native_domain(session, "revenue_by_source")
        country_id = session.scalar(select(Country.id).where(Country.iso_code == "KEN"))
        accepted = writer._accepted_kra_heads(session, {(PERIOD, name) for name in cells})
        if country_id is None or len(accepted) != len(cells) or any(
            head.identity.dimensions["category"] != "tax" for head in accepted.values()
        ):
            raise ValueError("Both existing FY 2024/25 KRA tax heads are required")

        press = _source(session, country_id, PRESS_URL, "KRA Grows Revenue by 6.8% Despite Tough Economic Environment")
        report = _source(session, country_id, INFOGRAPHIC_URL, "KRA Annual Revenue Performance FY 2024/25")
        press_id, press_digest = _comparison_receipt(session, press, artifacts.web,
                                                     extractor=historical_annual.PRESS_EXTRACTOR)
        report_id, _ = _comparison_receipt(session, report, artifacts.report,
                                            extractor=historical_annual.REPORT_EXTRACTOR)
        results = {}
        for name, cell in cells.items():
            row = session.get(RevenueBySource, accepted[(PERIOD, name)].row_id)
            comparison = {
                **cell, "press": {**cell["press"], "sha256": press_digest},
                "press_extraction_id": press_id, "report_extraction_id": report_id,
            }
            previous = row.meta.get("annual_publication")
            if previous == comparison:
                disposition = "unchanged"
            elif previous is None:
                row.meta = {**row.meta, "annual_publication": comparison}
                disposition = "recorded"
            else:
                raise ValueError("An existing FY 2024/25 comparison differs from the reviewed receipts")
            results[name] = {"row_id": row.id, "disposition": disposition, "comparison": comparison}
        session.flush()
        return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    storage = parser.add_mutually_exclusive_group(required=True)
    storage.add_argument("--receipt-dir", type=Path)
    storage.add_argument("--configured-receipt-store", action="store_true")
    parser.add_argument("--apply", action="store_true", help="Attach the evidence to existing accepted KRA rows")
    args = parser.parse_args()
    settings = get_settings()
    store = (configured_receipt_store(settings) if args.configured_receipt_store
             else LocalReceiptStore(args.receipt_dir))
    with SeedingHttpClient(settings, receipt_store=store) as client:
        artifacts = acquire(client)
    if args.apply:
        from database import SessionLocal
        with SessionLocal.begin() as session:
            result = register(session, artifacts, apply=True)
    else:
        result = register(None, artifacts)
    print(json.dumps(result, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
