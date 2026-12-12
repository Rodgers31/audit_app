"""Reviewed two-basis GCP tables; separate from the Table 5.13 extraction."""

from datetime import datetime
from hashlib import file_digest
from pathlib import Path
import re
from tempfile import TemporaryDirectory

from models import Country, DocumentStatus, DocumentType, Extraction, SourceDocument
from seeding.http_client import SeedingHttpClient
from services.county_identity import OFFICIAL_COUNTY_CODES, official_county_code
from services.knbs_gcp import ARTIFACT_BYTES, PARSER, PUBLISHER, REPORT_URL, SHA256, TABLES, TITLE, URL, reviewed_observations
from services.response_receipts import acquisition_is_intact, copy_receipt, persist_receipt, receipt_is_sealed, seal_receipt

from . import writer
from .source import OpenDataSourceRefused

_NUM = r"[0-9]{1,3}(?:,[0-9]{3})*"
_ROW = re.compile(rf"^(.+?)\s+({_NUM}(?:\s+{_NUM}){{4}})$")
_HEAD = {
    "current_prices": ("Gross County Product at Current Prices+, 2020–2024", "Current Prices (KSh Million)"),
    "constant_2016_prices": (
        "Gross County Product at Constant 2016 Prices+, 2020–2024",
        "Constant (2016=100) Prices, KSh Million",
    ),
}


def read_pages(pages):
    observations = {code: {"county_code": code, "county_name": label} for code, label in OFFICIAL_COUNTY_CODES.items()}
    differences = {}
    if "* Provisional" not in pages[9] or "+ Revised" not in pages[9]:
        raise OpenDataSourceRefused("KNBS GCP edition status legend changed")
    for basis, (table, page_numbers, _) in TABLES.items():
        title, unit = _HEAD[basis]
        if f"{table}: {title}" not in pages[page_numbers[0]]:
            raise OpenDataSourceRefused("KNBS GCP table or year identity changed")
        seen = set()
        totals = None
        for number in page_numbers:
            page = pages[number]
            if unit not in page or "County 2020 2021 2022 2023 2024*" not in page:
                raise OpenDataSourceRefused("KNBS GCP price basis, units or periods changed")
            page = page.split("County 2020 2021 2022 2023 2024*", 1)[1]
            page = re.sub(r"(?m)^ELGEYO/ (.*)\nMARAKWET$", r"ELGEYO/MARAKWET \1", page)
            for line in page.splitlines():
                matched = _ROW.fullmatch(line)
                if not matched:
                    continue
                label, raw = matched.groups()
                amounts = [int(amount.replace(",", "")) for amount in raw.split()]
                if label == "Total" and totals is None and number == page_numbers[-1]:
                    totals = amounts
                    continue
                code = official_county_code(label)
                if code is None or code in seen:
                    raise OpenDataSourceRefused("KNBS GCP county coverage is unknown or ambiguous")
                seen.add(code)
                observations[code][basis] = {"page": number, "table": table, "amounts_million": amounts}
        if seen != set(OFFICIAL_COUNTY_CODES) or totals is None:
            raise OpenDataSourceRefused("KNBS GCP printed all-county table coverage changed")
        county_sums = [
            sum(group[basis]["amounts_million"][index] for group in observations.values())
            for index in range(len(totals))
        ]
        delta = [county - printed for county, printed in zip(county_sums, totals, strict=True)]
        if any(abs(amount) > (len(seen) + 1) / 2 for amount in delta):
            raise OpenDataSourceRefused("KNBS GCP published totals exceed printed rounding tolerance")
        differences[basis] = {"published_total_million": totals, "county_sum_minus_total_million": delta}
    return list(observations.values()), differences


def acquire(settings):
    import pdfplumber

    with TemporaryDirectory() as directory, SeedingHttpClient(settings) as client:
        path = Path(directory) / "gcp.pdf"
        client.download_to_file(URL, path, max_seconds=90, max_bytes=ARTIFACT_BYTES)
        receipt = client.download_receipt(URL)
        with path.open("rb") as stream:
            digest = file_digest(stream, "sha256").hexdigest()
        if (digest != SHA256 or not acquisition_is_intact(receipt)
                or receipt["digest"] != SHA256 or receipt["byte_size"] != ARTIFACT_BYTES
                or receipt["request_url"] != URL or receipt["response_url"] != URL
                or receipt["status"] != 200 or receipt["byte_check"]["status"] != "matched"):
            raise OpenDataSourceRefused("KNBS GCP reviewed PDF acquisition refused")
        with pdfplumber.open(path) as pdf:
            if len(pdf.pages) != 72:
                raise OpenDataSourceRefused("KNBS GCP official edition page count changed")
            pages = {page: pdf.pages[page - 1].extract_text() or "" for page in (9, 32, 33, 44, 45)}
        observations, differences = read_pages(pages)
        if not reviewed_observations(observations):
            raise OpenDataSourceRefused("KNBS GCP extracted manifest differs from the reviewed edition")
        return seal_receipt(copy_receipt(receipt, parser_version=PARSER), observations), differences


def persist(session, context, receipt, differences):
    writer.require_ownership(session, context)
    if (not receipt_is_sealed(receipt) or receipt.get("digest") != SHA256
            or receipt.get("parser_version") != PARSER or receipt.get("response_url") != URL
            or not reviewed_observations(receipt.get("observations"))):
        raise OpenDataSourceRefused("KNBS GCP unsigned or changed receipt")
    k = session.query(Country).filter_by(iso_code="KEN").one()
    documents = session.query(SourceDocument).filter_by(url=URL).all()
    if len(documents) > 1:
        raise OpenDataSourceRefused("KNBS GCP duplicate source documents")
    meta = {"source_sha256": SHA256, "edition": "2025-12", "report_url": REPORT_URL}
    document = documents[0] if documents else None
    if document and (
        document.country_id != k.id or document.publisher != PUBLISHER or document.title != TITLE
        or document.doc_type != DocumentType.REPORT or document.status != DocumentStatus.AVAILABLE
        or document.http_status != 200 or document.meta != meta
    ):
        raise OpenDataSourceRefused("KNBS GCP conflicting source edition")
    if document:
        rows = session.query(Extraction).filter_by(source_document_id=document.id).all()
        if rows:
            if len(rows) == 1:
                row = rows[0]
                saved = row.extracted_json.get("response_receipt", {})
                if (row.extractor == "pdf-receipt-v1" and saved.get("digest") == SHA256
                        and saved.get("parser_version") == PARSER
                        and saved.get("byte_check", {}).get("status") == "matched"
                        and saved.get("observations") == receipt["observations"]):
                    return {"source_document_id": document.id, "extraction_id": row.id,
                            "created": 0, "reconciliation": differences}
            raise OpenDataSourceRefused("KNBS GCP conflicting extraction")
    if context.dry_run:
        return {"created": 0, "reconciliation": differences}
    if not document:
        acquired = datetime.fromisoformat(receipt["acquired_at"])
        document = SourceDocument(
            country_id=k.id, publisher=PUBLISHER, title=TITLE, url=URL, fetch_date=acquired,
            last_verified_at=acquired, last_seen_at=acquired, doc_type=DocumentType.REPORT,
            status=DocumentStatus.AVAILABLE, http_status=200, content_type=receipt["content_type"],
            meta=meta,
        )
        session.add(document)
        session.flush()
    row = persist_receipt(session, document, receipt, extractor="pdf-receipt-v1", page_number=32)
    saved = row.extracted_json.get("response_receipt", {})
    if saved.get("byte_check", {}).get("status") != "matched":
        raise OpenDataSourceRefused("KNBS GCP retained bytes were not verified")
    return {"source_document_id": document.id, "extraction_id": row.id,
            "created": 1, "reconciliation": differences}
