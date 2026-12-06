"""Acquire named county programme evidence without writing sector totals."""

import argparse
from datetime import datetime
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from seeding.config import get_settings
from seeding.county_service_sources import (
    EDITIONS, MAKUENI_CBROP, NYANDARUA, NYERI, PARSER, PUBLISHED_EDITIONS, PUBLISHED_SEARCH_PAGES,
    acquire, publisher_for, reviewed_public_receipt,
)
from seeding.http_client import SeedingHttpClient
from services.receipt_store import LocalReceiptStore, configured_receipt_store
from services.response_receipts import persist_receipt, receipt_is_sealed


def register(session, entries):
    from models import Country, DocumentStatus, DocumentType, Extraction, SourceDocument

    if tuple(edition for edition, _ in entries) not in (EDITIONS, *((edition,) for edition in PUBLISHED_EDITIONS)):
        raise ValueError("Expected the complete reviewed county service edition inventory or one published county example")
    ids = []
    with session.begin_nested():
        kenya = session.query(Country).filter_by(iso_code="KEN").with_for_update().one()
        for edition, receipt in entries:
            if (not receipt_is_sealed(receipt) or receipt.get("digest") != edition.sha256
                    or receipt.get("parser_version") != PARSER or receipt.get("request_url") != edition.url
                    or receipt.get("response_url") != edition.url or receipt.get("status") != 200
                    or receipt.get("byte_check", {}).get("status") != "matched"):
                raise ValueError("Unverified county service receipt")
            public_example = edition in PUBLISHED_EDITIONS
            if public_example and not reviewed_public_receipt(edition, receipt):
                raise ValueError(f"The selected {edition.county} receipt differs from the approved edition or manifest")
            publisher = publisher_for(edition)
            metadata = {"dataset": "named_county_service_programmes", "artifact_sha256": edition.sha256}
            documents = session.query(SourceDocument).filter_by(url=edition.url).all()
            if len(documents) > 1:
                raise ValueError("Ambiguous stored county service document")
            if documents:
                document = documents[0]
                if (document.country_id != kenya.id or document.publisher != publisher
                        or document.title != edition.title or document.doc_type != DocumentType.REPORT
                        or document.meta != metadata or document.http_status != 200
                        or document.status != DocumentStatus.AVAILABLE):
                    raise ValueError("Conflicting stored county service edition")
            else:
                acquired = datetime.fromisoformat(receipt["acquired_at"])
                document = SourceDocument(
                    country_id=kenya.id, publisher=publisher, title=edition.title, url=edition.url,
                    doc_type=DocumentType.REPORT, status=DocumentStatus.AVAILABLE,
                    fetch_date=acquired, last_seen_at=acquired, last_verified_at=acquired,
                    content_type=receipt["content_type"], http_status=200, meta=metadata,
                )
                session.add(document)
                session.flush()
            rows = session.query(Extraction).filter_by(source_document_id=document.id).all()
            if len(rows) > 1:
                raise ValueError("Ambiguous stored county service extraction")
            extraction = rows[0] if rows else persist_receipt(
                session, document, receipt, extractor="pdf-receipt-v1",
                page_number=receipt["observations"][0]["locator"]["page"],
            )
            payload = extraction.extracted_json
            retained = payload.get("response_receipt") if isinstance(payload, dict) else None
            if extraction.extractor != "pdf-receipt-v1" or not isinstance(retained, dict):
                raise ValueError("Conflicting stored county service extraction")
            if public_example:
                matches = extraction.page_number == PUBLISHED_SEARCH_PAGES[edition] and reviewed_public_receipt(edition, retained)
            else:
                matches = (retained.get("byte_check", {}).get("status") == "matched"
                           and all(retained.get(key) == receipt[key] for key in ("digest", "observations", "parser_version")))
            if not matches:
                raise ValueError("Conflicting stored county service extraction")
            ids.append({"source_document_id": document.id, "extraction_id": extraction.id, "created": not rows})
    return ids


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    storage = parser.add_mutually_exclusive_group(required=True)
    storage.add_argument("--receipt-dir", type=Path)
    storage.add_argument("--configured-receipt-store", action="store_true")
    examples = parser.add_mutually_exclusive_group()
    examples.add_argument("--nyandarua", action="store_const", dest="example", const=NYANDARUA,
                          help="Scope the operation to the selected Nyandarua development rows")
    examples.add_argument("--nyeri", action="store_const", dest="example", const=NYERI,
                          help="Scope the operation to the three approved Nyeri CBROP rows")
    examples.add_argument("--makueni", action="store_const", dest="example", const=MAKUENI_CBROP,
                          help="Scope the operation to three selected Makueni CBROP Table 7 rows")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args(argv)
    settings = get_settings()
    store = (configured_receipt_store(settings) if args.configured_receipt_store
             else LocalReceiptStore(args.receipt_dir))
    with TemporaryDirectory() as directory, SeedingHttpClient(settings, receipt_store=store) as client:
        entries = list(acquire(client, Path(directory), (args.example,) if args.example else EDITIONS))
    result = {
        "mode": "apply" if args.apply else "preview",
        "sources": [
            {"title": edition.title, "url": edition.url, "sha256": edition.sha256,
             "observations": receipt["observations"]}
            for edition, receipt in entries
        ],
    }
    if args.apply:
        from database import SessionLocal

        with SessionLocal.begin() as session:
            result["registered_editions"] = register(session, entries)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
