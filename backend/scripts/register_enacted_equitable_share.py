"""Register the exact, independently reviewed FY 2026/27 Gazette schedules."""

import argparse
from datetime import datetime, timezone
from hashlib import md5, sha256
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from models import Country, DocumentStatus, DocumentType, Extraction, SourceDocument
from services.enacted_equitable_share import (
    EXTRACTOR, PUBLISHER, SCHEDULES, document_rows, extraction_rows,
)


def verify_schedules(paths: tuple[Path, Path]) -> None:
    for schedule, path in zip(SCHEDULES, paths, strict=True):
        with path.open("rb") as stream:
            payload = stream.read(schedule.size_bytes + 1)
            if (
                len(payload) != schedule.size_bytes
                or not payload.startswith(b"%PDF-")
                or sha256(payload).hexdigest() != schedule.sha256
                or md5(payload, usedforsecurity=False).hexdigest() != schedule.md5
            ):
                raise ValueError(f"Act No. {schedule.number} does not match the reviewed Gazette PDF.")


def register_schedules(session: Session, paths: tuple[Path, Path]) -> int:
    """Register both receipts in the caller's transaction after validating both files."""
    verify_schedules(paths)
    country = session.scalar(select(Country).where(Country.iso_code == "KEN").with_for_update())
    if country is None:
        raise ValueError("The Kenya country row is required.")
    verified_at = datetime.now(timezone.utc)
    added = 0
    for schedule in SCHEDULES:
        documents = document_rows(session, country.id, schedule)
        if documents:
            if len(documents) != 1 or not schedule.matches_document(documents[0]):
                raise ValueError(f"Act No. {schedule.number} conflicts with existing source evidence.")
            document = documents[0]
        else:
            document = SourceDocument(
                country_id=country.id,
                publisher=PUBLISHER,
                title=schedule.title,
                url=schedule.url,
                fetch_date=verified_at,
                last_verified_at=verified_at,
                md5=schedule.md5,
                doc_type=DocumentType.OTHER,
                status=DocumentStatus.AVAILABLE,
                content_type="application/pdf",
                meta=schedule.document_metadata(),
            )
            session.add(document)
            session.flush()

        extractions = extraction_rows(session, document.id)
        if extractions:
            if len(extractions) != 1 or not schedule.matches_extraction(extractions[0]):
                raise ValueError(f"Act No. {schedule.number} conflicts with an existing review.")
            continue
        session.add(Extraction(
            source_document_id=document.id,
            page_number=schedule.physical_page,
            extracted_json=schedule.observation(),
            extractor=EXTRACTOR,
        ))
        added += 1
    session.flush()
    return added


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("division_act", type=Path, help="Local Gazette PDF for Act No. 17")
    parser.add_argument("county_act", type=Path, help="Local Gazette PDF for Act No. 22")
    parser.add_argument("--apply", action="store_true", help="Register both reviewed source receipts")
    args = parser.parse_args(argv)
    paths = (args.division_act, args.county_act)

    try:
        if args.apply:
            from database import SessionLocal

            with SessionLocal.begin() as session:
                added = register_schedules(session, paths)
            print(f"Registered {added} reviewed schedule receipts.")
        else:
            verify_schedules(paths)
            print("Both files match the reviewed Gazette editions.")
    except OSError:
        parser.error("The Gazette PDFs could not be read.")
    except ValueError as exc:
        parser.error(str(exc))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
