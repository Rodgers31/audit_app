"""Preview or explicitly register the reviewed December 2025 Nandi receipt."""

import argparse
from datetime import datetime
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from sqlalchemy import text

from models import Country, DocumentStatus, DocumentType, SourceDocument
from seeding.config import get_settings
from seeding.domains.pending_bills.nandi_history import acquire
from seeding.http_client import SeedingHttpClient
from services.nandi_pending_bills_history import (
    COUNTY_CODE, EXTRACTOR, METADATA, PAGE, PUBLISHER, TITLE, URL,
    NandiHistoryRefused, read_receipt, registered_history,
)
from services.county_identity import resolve_official_county_entity
from services.receipt_store import LocalReceiptStore, configured_receipt_store
from services.response_receipts import persist_receipt, promote_sealed_receipt, receipt_is_sealed


def register(session, receipt, *, apply=False, custody=None):
    if not receipt_is_sealed(receipt) or (observation := read_receipt(receipt)) is None:
        raise NandiHistoryRefused("A sealed acquisition from the reviewed Nandi edition is required")
    if apply and custody is None:
        raise NandiHistoryRefused("Apply requires an explicit receipt custody target")
    with session.begin_nested():
        if apply:
            if session.scalar(text("SHOW transaction_isolation")) != "read committed":
                raise NandiHistoryRefused("Nandi registration requires PostgreSQL READ COMMITTED")
            if not session.scalar(text("SELECT pg_try_advisory_xact_lock(hashtext(:source))"), {"source": URL}):
                raise NandiHistoryRefused("Nandi source registration is already running")
        county = resolve_official_county_entity(session, COUNTY_CODE)
        if county is None or session.query(Country).filter_by(iso_code="KEN").one().id != county.country_id:
            raise NandiHistoryRefused("The official Nandi reporting entity is missing or ambiguous")
        existing = registered_history(session)
        if existing is not None:
            return {"disposition": "unchanged", "source_document_id": existing[1], "extraction_id": existing[2]}
        if not apply:
            return {"disposition": "would_insert", "source_document_id": None, "extraction_id": None}
        try:
            receipt = promote_sealed_receipt(receipt, custody())
        except (OSError, ValueError) as exc:
            raise NandiHistoryRefused("Nandi custody promotion did not retain the verified original") from exc
        if read_receipt(receipt) != observation:
            raise NandiHistoryRefused("Promoted Nandi evidence differs from the reviewed observation")
        acquired = datetime.fromisoformat(receipt["acquired_at"])
        document = SourceDocument(
            country_id=county.country_id, url=URL, title=TITLE, publisher=PUBLISHER,
            doc_type=DocumentType.REPORT, status=DocumentStatus.AVAILABLE, meta=METADATA,
            http_status=200, content_type=receipt["content_type"], fetch_date=acquired,
            last_seen_at=acquired, last_verified_at=acquired,
        )
        session.add(document)
        session.flush()
        extraction = persist_receipt(session, document, receipt, extractor=EXTRACTOR, page_number=PAGE)
        session.execute(text("SET CONSTRAINTS ALL IMMEDIATE"))
        if registered_history(session) != (observation, document.id, extraction.id):
            raise NandiHistoryRefused("Stored Nandi evidence did not match the approved observation")
        return {"disposition": "inserted", "source_document_id": document.id, "extraction_id": extraction.id}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    store = parser.add_mutually_exclusive_group()
    store.add_argument("--receipt-dir", type=Path)
    store.add_argument("--configured-receipt-store", action="store_true")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--preflight", action="store_true", help="Read the target database without applying changes")
    mode.add_argument("--apply", action="store_true", help="Register the exact receipt on the configured target")
    args = parser.parse_args(argv)
    if args.apply and not (args.receipt_dir or args.configured_receipt_store):
        parser.error("--apply requires --receipt-dir or --configured-receipt-store")
    settings = get_settings()

    def destination():
        if args.configured_receipt_store:
            return configured_receipt_store(settings)
        return LocalReceiptStore(args.receipt_dir)

    with TemporaryDirectory() as directory:
        scratch = Path(directory)
        with SeedingHttpClient(settings, receipt_store=LocalReceiptStore(scratch / "receipts")) as client:
            receipt = acquire(client, scratch)
        result = {"observation": read_receipt(receipt), "registration": None}
        if args.preflight or args.apply:
            from database import SessionLocal

            with SessionLocal.begin() as session:
                if args.preflight:
                    session.execute(text("SET TRANSACTION READ ONLY"))
                result["registration"] = register(session, receipt, apply=args.apply, custody=destination)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
