"""Preview or register the two immutable September 2026 Treasury stock receipts."""

import argparse
from datetime import datetime
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from models import Country, DocumentStatus, DocumentType, Extraction, SourceDocument
from seeding.config import get_settings
from seeding.http_client import SeedingHttpClient
from seeding.treasury_national_debt import TreasuryEditionRefused, acquire
from services.receipt_store import LocalReceiptStore, configured_receipt_store
from services.response_receipts import persist_receipt, receipt_is_sealed
from services.treasury_national_debt import (
    EDITIONS, EXTRACTOR, PUBLISHER, latest_treasury_observation, observation_from_receipt, read_receipt,
)


def _validate_document(document, edition, country_id):
    if (
        document.country_id != country_id or document.publisher != PUBLISHER or document.title != edition.title
        or document.doc_type != DocumentType.REPORT or document.status != DocumentStatus.AVAILABLE
        or document.http_status != 200 or document.meta != edition.metadata
    ):
        raise TreasuryEditionRefused("An existing document conflicts with the reviewed Treasury edition")


def _existing(session, edition, country_id):
    documents = session.query(SourceDocument).filter_by(url=edition.url).limit(2).all()
    if len(documents) > 1:
        raise TreasuryEditionRefused("The reviewed Treasury document is ambiguous")
    if not documents:
        return None
    document = documents[0]
    _validate_document(document, edition, country_id)
    rows = session.query(Extraction).filter_by(source_document_id=document.id).limit(2).all()
    if len(rows) != 1:
        raise TreasuryEditionRefused("The existing Treasury document lacks one verified extraction")
    (row,) = rows
    if (
        row.extractor != EXTRACTOR or row.page_number != edition.page or not isinstance(row.extracted_json, dict)
        or read_receipt(row.extracted_json.get("response_receipt"), edition) is None
    ):
        raise TreasuryEditionRefused("An existing extraction conflicts with the reviewed Treasury edition")
    return document.id, row.id


def _insert(session, edition, receipt, country_id):
    acquired = datetime.fromisoformat(receipt["acquired_at"])
    document = SourceDocument(
        country_id=country_id, publisher=PUBLISHER, title=edition.title, url=edition.url,
        doc_type=DocumentType.REPORT, status=DocumentStatus.AVAILABLE,
        content_type=receipt["content_type"], http_status=200, meta=edition.metadata,
        fetch_date=acquired, last_seen_at=acquired, last_verified_at=acquired,
    )
    session.add(document)
    session.flush()
    extraction = persist_receipt(session, document, receipt, extractor=EXTRACTOR, page_number=edition.page)
    return document.id, extraction.id


def _lock_country(session):
    # Country serializes cooperating registrations. A fresh statement snapshot
    # after that lock is essential because the source URLs have no unique key.
    if session.scalar(text("SHOW transaction_isolation")) != "read committed":
        raise TreasuryEditionRefused("Treasury registration requires a PostgreSQL READ COMMITTED transaction")
    original = session.scalar(text("SHOW lock_timeout"))
    session.execute(text("""
        SELECT set_config('lock_timeout', CASE WHEN setting::bigint = 0 THEN '2000'
            ELSE LEAST(setting::bigint, 2000)::text END, true)
        FROM pg_settings WHERE name = 'lock_timeout'
    """))
    try:
        country = session.query(Country).filter_by(iso_code="KEN").with_for_update(key_share=True).one()
    except OperationalError as error:
        if getattr(error.orig, "sqlstate", None) == "55P03" or getattr(error.orig, "pgcode", None) == "55P03":
            raise TreasuryEditionRefused("Treasury registration is busy; retry after the holder finishes") from error
        raise
    session.execute(text("SELECT set_config('lock_timeout', :original, true)"), {"original": original})
    return country.id


def register(session, receipts, *, apply=False):
    """Preflight or insert only these editions, without changing previous acquisitions."""
    if len(receipts) != len(EDITIONS) or any(
        not receipt_is_sealed(receipt) or read_receipt(receipt, edition) is None
        for edition, receipt in zip(EDITIONS, receipts, strict=True)
    ):
        raise TreasuryEditionRefused("Both sealed Treasury acquisitions are required")
    with session.begin_nested():
        country_id = _lock_country(session) if apply else session.query(Country).filter_by(iso_code="KEN").one().id
        existing = [_existing(session, edition, country_id) for edition in EDITIONS]
        results = []
        for edition, receipt, row in zip(EDITIONS, receipts, existing, strict=True):
            inserted = apply and row is None
            if inserted:
                row = _insert(session, edition, receipt, country_id)
            results.append({
                "url": edition.url, "disposition": "inserted" if inserted else "unchanged" if row else "would_insert",
                "source_document_id": row[0] if row else None, "extraction_id": row[1] if row else None,
            })
        if apply:
            session.execute(text("SET CONSTRAINTS ALL IMMEDIATE"))
            session.expire_all()
            if latest_treasury_observation(session) != observation_from_receipt(receipts[0]):
                raise TreasuryEditionRefused("Stored Treasury evidence disagrees with acquisition; both writes were rolled back")
        return results


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    store_option = parser.add_mutually_exclusive_group(required=True)
    store_option.add_argument("--receipt-dir", type=Path)
    store_option.add_argument("--configured-receipt-store", action="store_true")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--preflight", action="store_true", help="Check the target database without writing rows")
    mode.add_argument("--apply", action="store_true")
    args = parser.parse_args(argv)
    settings = get_settings()
    store = (configured_receipt_store(settings) if args.configured_receipt_store
             else LocalReceiptStore(args.receipt_dir))
    with TemporaryDirectory() as directory, SeedingHttpClient(settings, receipt_store=store) as client:
        receipts = acquire(client, Path(directory))

    output = {"observation": observation_from_receipt(receipts[0]), "registration": None}
    if args.preflight or args.apply:
        from database import SessionLocal

        with SessionLocal.begin() as session:
            output["registration"] = register(session, receipts, apply=args.apply)
    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()
