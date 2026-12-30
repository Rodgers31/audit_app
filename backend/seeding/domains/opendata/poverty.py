"""Retain a single reviewed poverty-report PDF and its county observations."""

from datetime import datetime
from decimal import Decimal
from hashlib import file_digest
from pathlib import Path
import re
from tempfile import TemporaryDirectory

from models import Country, DocumentStatus, DocumentType, Extraction, SourceDocument
from seeding.http_client import SeedingHttpClient
from services.county_identity import OFFICIAL_COUNTY_CODES, official_county_code
from services.knbs_poverty import (
    GINI_NOT_IN_TABLE, METADATA, PARSER, PUBLISHER, SHA256, SIZE, TABLES, TITLE, URL,
    reviewed_observations, reviewed_receipt,
)
from services.response_receipts import acquisition_is_intact, copy_receipt, persist_receipt, receipt_is_sealed, seal_receipt

from . import writer
from .source import OpenDataSourceRefused

_NUMBER = r"[0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?"
_CELL = rf"(?:\({_NUMBER}\)|{_NUMBER}|[–—-])"
_RATE_ROW = re.compile(rf"^(.+?)\s+({_CELL}(?:\s+{_CELL}){{13}})$")
_CHAPTER_ROW = re.compile(rf"^(.+?)\s+({_CELL}(?:\s+{_CELL}){{5}})$")
_AGE_ROW = re.compile(rf"^(.+?)\s+({_CELL}(?:\s+{_CELL}){{14}})$")
_GINI_ROW = re.compile(rf"^(.+?)\s+({_CELL}(?:\s+{_CELL}){{4}})$")
_CHAPTER_TABLES = {
    "overall": ("023", 50, "Table 4.4", "Overall"),
    "food": ("022", 46, "Table 4.3", "Food"),
    "hardcore": ("022", 55, "Table 4.5", "Hardcore"),
}


def _number(cell, *, minimum=0, maximum=100):
    if cell in ("—", "–", "-"):
        return None
    value = Decimal(cell.strip("()").replace(",", ""))
    if not minimum <= value <= maximum:
        raise OpenDataSourceRefused("KNBS poverty value exceeds published units")
    return str(value)


def _thousands(cell):
    value = _number(cell, maximum=100_000)
    if value is not None and "." in value:
        raise OpenDataSourceRefused("KNBS poverty population is not a printed thousands count")
    return int(value) if value is not None else None


def _county_rows(page, pattern):
    for line in page.splitlines():
        match = pattern.fullmatch(line)
        if match:
            label, cells = match.groups()
            if label in ("National", "Rural", "Urban"):
                continue
            code = official_county_code(label)
            if code is None:
                raise OpenDataSourceRefused("KNBS poverty county row identity changed")
            yield code, cells.split()


def _named_rows(text, pattern, name):
    return [match[2].split() for line in text.splitlines()
            if (match := pattern.fullmatch(line)) and match[1] == name]


def _chapter_row(pages, measure):
    code, page, table, heading = _CHAPTER_TABLES[measure]
    text = pages[page]
    label = f"{table}: {heading} poverty rates (individuals) by residence and county, 2022"
    if (label not in text or "Headcount Distribution of Poverty Gap" not in text
            or (measure != "hardcore" and "Poor (‘000)" not in text)):
        raise OpenDataSourceRefused("KNBS chapter table or denominator changed")
    name = OFFICIAL_COUNTY_CODES[code]
    rows = _named_rows(text, _CHAPTER_ROW, name)
    if len(rows) != 1:
        raise OpenDataSourceRefused("KNBS chapter poverty row is missing or ambiguous")
    rate, _, gap, _, population, poor = rows[0]
    item = {"headcount_pct": _number(rate), "headcount_se_pp": None, "people_below_line_thousands": _thousands(poor),
            "table": table, "pdf_page": page}
    if measure == "overall":
        ages = pages[105]
        if (
            "Annex Table E.2: Overall child poverty by age group, residence and county, 2022" not in ages
            or "Residence/ Total population 0-5 Years" not in ages or "(%) Error" not in ages
        ):
            raise OpenDataSourceRefused("KNBS all-ages standard error table changed")
        values = _named_rows(ages, _AGE_ROW, name)
        if len(values) != 1 or values[0][0] != rate or values[0][2] != population:
            raise OpenDataSourceRefused("KNBS Turkana standard error does not match the overall estimate")
        item.update(headcount_se_pp=_number(values[0][1]), gap_pct=_number(gap), gap_se_pp=None,
                    standard_error_source={"table": "Annex Table E.2", "pdf_page": 105})
    return code, _thousands(population), item


def read_pages(pages):
    counties = {code: {"county_code": code} for code in OFFICIAL_COUNTY_CODES}
    for measure, (table, numbers, title) in TABLES.items():
        seen = set()
        for page in numbers:
            text = pages[page]
            if (
                f"{table}: {title} by residence and county , 2022" not in text
                or "Contribution to Poverty" not in text or "Rate (%)" not in text
                or "Gap (%)" not in text or "Population" not in text or "('000)" not in text
            ):
                raise OpenDataSourceRefused("KNBS poverty edition, denominator or table columns changed")
            for code, cells in _county_rows(text, _RATE_ROW):
                if code in seen:
                    raise OpenDataSourceRefused("KNBS poverty county row is duplicated")
                seen.add(code)
                count = _thousands(cells[13])
                population = _thousands(cells[12])
                if count is not None and population is not None and count > population:
                    raise OpenDataSourceRefused("KNBS poverty count exceeds its population denominator")
                item = {"headcount_pct": _number(cells[0]), "headcount_se_pp": _number(cells[1]),
                        "people_below_line_thousands": count, "table": table, "pdf_page": page}
                county = counties[code]
                if measure == "overall":
                    county["survey_population_thousands"] = population
                    item.update(gap_pct=_number(cells[2]), gap_se_pp=_number(cells[3]))
                elif county["survey_population_thousands"] != population:
                    raise OpenDataSourceRefused("KNBS poverty tables disagree on county population")
                county[measure] = item
        omitted, population, item = _chapter_row(pages, measure)
        if seen != set(counties) - {omitted}:
            raise OpenDataSourceRefused("KNBS poverty does not cover the reviewed 47-county cohort")
        county = counties[omitted]
        if measure == "overall":
            county["survey_population_thousands"] = population
        elif county["survey_population_thousands"] != population:
            raise OpenDataSourceRefused("KNBS chapter and annex county populations disagree")
        county[measure] = item

    page = pages[59]
    if "Table 4.6: Gini index, 2015/16 - 2022" not in page or "2015/16 2019 2020 2021 2022" not in page:
        raise OpenDataSourceRefused("KNBS consumption distribution table or years changed")
    seen = set()
    for code, cells in _county_rows(page, _GINI_ROW):
        if code in seen:
            raise OpenDataSourceRefused("KNBS consumption distribution county is duplicated")
        seen.add(code)
        counties[code]["consumption_gini"] = {"index_0_100": _number(cells[-1]), "table": "Table 4.6", "pdf_page": 59}
    if seen != set(counties) - {GINI_NOT_IN_TABLE}:
        raise OpenDataSourceRefused("KNBS consumption distribution coverage changed")
    counties[GINI_NOT_IN_TABLE]["consumption_gini"] = None
    return list(counties.values())


def _annex_text(page):
    from pdfplumber.utils import extract_text

    # The six annex tables are printed sideways on portrait PDF pages.
    # Rotate the table glyphs, leaving the portrait report footer out.
    chars = [
        {**char, "upright": True, "x0": page.height - char["bottom"], "x1": page.height - char["top"],
         "top": char["x0"], "bottom": char["x1"], "doctop": char["x0"]}
        for char in page.chars if not char["upright"]
    ]
    return extract_text(chars, x_tolerance=2, y_tolerance=2)


def acquire(settings):
    import pdfplumber

    with TemporaryDirectory() as directory, SeedingHttpClient(settings) as client:
        path = Path(directory) / "poverty.pdf"
        client.download_to_file(URL, path, max_seconds=90, max_bytes=SIZE)
        receipt = client.download_receipt(URL)
        with path.open("rb") as stream:
            digest = file_digest(stream, "sha256").hexdigest()
        if (
            digest != SHA256 or not acquisition_is_intact(receipt) or receipt.get("digest") != SHA256
            or receipt.get("byte_size") != SIZE or receipt.get("request_url") != URL
            or receipt.get("response_url") != URL or receipt.get("status") != 200
            or receipt.get("byte_check", {}).get("status") != "matched"
        ):
            raise OpenDataSourceRefused("KNBS poverty reviewed PDF acquisition refused")
        annex_pages = {105, *(page for _, pages, _ in TABLES.values() for page in pages)}
        numbers = {59, *annex_pages, *(page for _, page, _, _ in _CHAPTER_TABLES.values())}
        with pdfplumber.open(path, pages=sorted(numbers)) as pdf:
            pages = {page.page_number: _annex_text(page) if page.page_number in annex_pages else page.extract_text()
                     for page in pdf.pages}
        enriched = seal_receipt(copy_receipt(receipt, parser_version=PARSER), read_pages(pages))
        if not reviewed_observations(enriched["observations"]):
            raise OpenDataSourceRefused("KNBS poverty manifest differs from the reviewed edition")
        return enriched


def persist(session, context, receipt):
    writer.require_ownership(session, context)
    if not receipt_is_sealed(receipt) or not reviewed_receipt(receipt):
        raise OpenDataSourceRefused("KNBS poverty receipt or county manifest changed")
    country = session.query(Country).filter_by(iso_code="KEN").one()
    documents = session.query(SourceDocument).filter_by(url=URL).all()
    if len(documents) > 1:
        raise OpenDataSourceRefused("KNBS poverty duplicate source documents")
    document = documents[0] if documents else None
    if document:
        if (
            document.country_id != country.id or document.publisher != PUBLISHER or document.title != TITLE
            or document.doc_type != DocumentType.REPORT or document.status != DocumentStatus.AVAILABLE
            or document.http_status != 200 or document.meta != METADATA
        ):
            raise OpenDataSourceRefused("KNBS poverty conflicting source edition")
        extractions = session.query(Extraction).filter_by(source_document_id=document.id).all()
        if extractions:
            if len(extractions) == 1:
                extraction = extractions[0]
                kept = extraction.extracted_json
                if (extraction.extractor == "pdf-receipt-v1" and isinstance(kept, dict)
                        and reviewed_receipt(kept.get("response_receipt"))):
                    return {"source_document_id": document.id, "extraction_id": extraction.id, "created": 0}
            raise OpenDataSourceRefused("KNBS poverty conflicting extraction")
    if context.dry_run:
        return {"created": 0, "counties": len(receipt["observations"])}
    if document is None:
        acquired = datetime.fromisoformat(receipt["acquired_at"])
        document = SourceDocument(
            country_id=country.id, publisher=PUBLISHER, title=TITLE, url=URL,
            fetch_date=acquired, last_verified_at=acquired, last_seen_at=acquired,
            doc_type=DocumentType.REPORT, status=DocumentStatus.AVAILABLE, http_status=200,
            content_type=receipt["content_type"], meta=METADATA,
        )
        session.add(document)
        session.flush()
    row = persist_receipt(session, document, receipt, extractor="pdf-receipt-v1", page_number=84)
    if not reviewed_receipt(row.extracted_json.get("response_receipt")):
        raise OpenDataSourceRefused("KNBS poverty retained bytes were not verified")
    return {"source_document_id": document.id, "extraction_id": row.id, "created": 1}
