"""Operator preflight and provenance-only repair for the seven FY2025/26 CoB rows.

No network, default database, transaction commit or entry point is provided.
The operator supplies the exact publisher PDF, an authorized Session and,
for registration, an intact acquisition from the configured receipt store.
"""

from decimal import Decimal
from hashlib import sha256
import json
from pathlib import Path

from sqlalchemy import select

from models import BudgetLine, Country, Entity, EntityType, FiscalPeriod, SourceDocument
from seeding.domains.counties_budget.fetcher import convert_county_pdf_records
from seeding.parse_cache import content_digest, fresh_parse_matches, parse_with_cache
from seeding.pdf_evidence import bind_pdf_evidence
from seeding.pdf_parsers import (
    CoBQuarterlyReportParser, KENYAN_COUNTIES, _county_key, extract_all_tables,
    flatten_grouped_headers, parse_currency,
)
from services.figure_qualification import _evidence_entries, qualify_rows
from services.publishers import is_controller_of_budget
from services.response_receipts import acquisition_is_intact, copy_receipt

SOURCE_ID = 2566
SOURCE_URL = (
    "https://cob.go.ke/download/county-governments-budget-implementation-review-report-"
    "for-the-financial-year-2025-26/?wpdmdl=16482"
)
ARTIFACT_SHA256 = "919930622bc9fbc0c0b5cdcb566219e4f1432e7c9a3329dfd5bb23616cd33c20"
ARTIFACT_BYTES = 53_561_130
PERIOD = "FY2025/26"
TARGETS = {
    4432: (33, "Baringo County"), 4437: (17, "Embu County"),
    4438: (10, "Garissa County"), 4460: (24, "Murang'a County"),
    4467: (22, "Nyeri County"), 4476: (41, "Vihiga County"),
    4477: (11, "Wajir County"),
}
MEASURES = ("allocated_amount", "actual_spent")
BUDGET_HEADER = "Budget Estimates (Kshs.Million Total"
SPENDING_HEADER = "Actual Expenditure (Kshs.Million) Total"
PRINTED = (Decimal("648234.41"), Decimal("496578.37"))
ROW_SUMS = (Decimal("648234.41"), Decimal("496578.36"))


def _parse_table(path):
    tables = [
        flatten_grouped_headers(table)
        for table in extract_all_tables(path, pages=[43, 44])
        if table.table_index == 0
    ]
    if [table.page_number for table in tables] != [43, 44] or any(
        len(table.headers) != 10 or table.headers[3] != BUDGET_HEADER
        or table.headers[6] != SPENDING_HEADER for table in tables
    ):
        raise ValueError("Reviewed CoB table coordinates changed")

    parser = CoBQuarterlyReportParser(path)
    parser.tables = tables
    records = [
        record for table in tables
        for record in parser._rows_from_columns(
            table, category="Total", allocated_col=3, absorbed_col=6, rate_col=9,
        )
    ]
    counties = [_county_key(record["county"]) for record in records]
    printed = [row for table in tables for row in table.rows if row[0] == "Total"]
    if (
        len(counties) != 47 or set(counties) != {_county_key(county) for county in KENYAN_COUNTIES}
        or any(record["fiscal_year"] != "2025/26" or record["quarter"]
               or set(record["_pdf_cells"]) != set(MEASURES) for record in records)
        or len(printed) != 1 or tuple(parse_currency(printed[0][column])[0] for column in (3, 6)) != PRINTED
        or tuple(sum(record[field] for record in records) for field in ("allocated", "absorbed")) != ROW_SUMS
    ):
        raise ValueError("Reviewed CoB annual table coverage or control totals changed")
    return records


def _reviewed_table(pdf_path):
    path = Path(pdf_path)
    if path.stat().st_size != ARTIFACT_BYTES or content_digest(path) != ARTIFACT_SHA256:
        raise ValueError("PDF differs from the reviewed CoB edition")
    table = parse_with_cache(path, cache_dir=path.parent, kind="cob-table-2-5-backfill",
                             parse_fn=lambda: _parse_table(path), enabled=False)
    if not fresh_parse_matches(table, ARTIFACT_SHA256):
        raise ValueError("Reviewed CoB PDF changed while parsing")
    return table


def _review(session, table, *, lock=False):
    source_query = (
        select(SourceDocument).join(Country, SourceDocument.country_id == Country.id)
        .where(SourceDocument.id == SOURCE_ID, Country.iso_code == "KEN")
    )
    rows_query = (
        select(BudgetLine, Entity.canonical_name)
        .join(Entity, BudgetLine.entity_id == Entity.id)
        .join(FiscalPeriod, BudgetLine.period_id == FiscalPeriod.id)
        .join(Country, Entity.country_id == Country.id)
        .where(BudgetLine.id.in_(TARGETS), BudgetLine.category == "Total",
               BudgetLine.subcategory.is_(None), BudgetLine.line_type.is_(None), BudgetLine.currency == "KES",
               BudgetLine.source_document_id == SOURCE_ID, Entity.type == EntityType.COUNTY,
               FiscalPeriod.country_id == Entity.country_id, FiscalPeriod.label == PERIOD,
               Country.iso_code == "KEN")
        .order_by(BudgetLine.id)
    )
    if lock:
        source_query = source_query.with_for_update(of=SourceDocument, nowait=True)
        rows_query = rows_query.with_for_update(of=BudgetLine, nowait=True)
    source = session.scalar(source_query.execution_options(populate_existing=True))
    rows = session.execute(rows_query.execution_options(populate_existing=True)).all()
    if (
        source is None or source.url != SOURCE_URL or not is_controller_of_budget(source.publisher)
        or not isinstance(source.meta, dict) or source.meta.get("sha256") != ARTIFACT_SHA256
        or len(rows) != len(TARGETS)
    ):
        raise ValueError("Exact CoB source and all seven reviewed database rows are required")

    by_county = {_county_key(record["county"]): record for record in table}
    proofs = qualify_rows(session, "budget_lines", [row for row, _ in rows], refresh_identity_map=True)
    pending, manifest_rows = [], []
    for row, county in rows:
        record = by_county[_county_key(county.removesuffix(" County"))]
        cells = record["_pdf_cells"]
        values = tuple(Decimal(cells[measure]["raw_value"]) * 1_000_000 for measure in MEASURES)
        if TARGETS[row.id] != (row.entity_id, county) or values != tuple(getattr(row, name) for name in MEASURES):
            raise ValueError(f"Reviewed CoB identity or amount changed on row {row.id}")
        pair = [proofs[row.id][measure] for measure in MEASURES]
        historical = (
            (row.provenance is None or isinstance(row.provenance, (dict, list)))
            and not _evidence_entries(row)
            and all(proof["reason"] == "historical_source_not_value_checked" for proof in pair)
        )
        registered = all(
            proof["status"] == "verified" and proof["source_document_id"] == SOURCE_ID
            and proof["digest"] == ARTIFACT_SHA256 and proof["locator"] == cells[measure]["locator"]
            for measure, proof in zip(MEASURES, pair)
        )
        if historical:
            pending.append((row, county, record))
        elif not registered:
            raise ValueError(f"Existing evidence requires review on row {row.id}")
        manifest_rows.append({
            "record_id": row.id, "entity_id": row.entity_id, "county": county,
            "source_hash": row.source_hash, "allocated_kes": str(values[0]), "spent_kes": str(values[1]),
            "locators": {measure: cells[measure]["locator"] for measure in MEASURES},
        })
    manifest = {"source_document_id": SOURCE_ID, "source_url": SOURCE_URL, "period": PERIOD,
                "artifact_sha256": ARTIFACT_SHA256, "printed_totals_millions": list(map(str, PRINTED)),
                "county_sums_millions": list(map(str, ROW_SUMS)), "rows": manifest_rows}
    digest = sha256(json.dumps(manifest, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    return source, pending, manifest, digest


def preflight(session, pdf_path):
    """Read exact rows and publisher cells inside the operator's transaction."""
    _, pending, manifest, digest = _review(session, _reviewed_table(pdf_path))
    return {"manifest": manifest, "manifest_sha256": digest, "pending": [row.id for row, _, _ in pending]}


def register(session, pdf_path, *, receipt, approved_manifest_sha256):
    """Append certified evidence to the seven observations in one savepoint."""
    table = _reviewed_table(pdf_path)
    with session.begin_nested():
        source, pending, _, digest = _review(session, table, lock=True)
        if digest != approved_manifest_sha256:
            raise ValueError("Current preflight differs from the approved manifest")
        if not pending:
            return []
        if (
            not acquisition_is_intact(receipt) or receipt.get("source_kind") != "pdf"
            or receipt.get("request_url") != SOURCE_URL or receipt.get("response_url") != SOURCE_URL
            or receipt.get("status") != 200 or receipt.get("digest") != ARTIFACT_SHA256
            or str(receipt.get("content_type", "")).split(";", 1)[0].strip().lower() != "application/pdf"
            or receipt.get("byte_check", {}).get("status") != "matched"
            or receipt.get("byte_check", {}).get("sha256") != ARTIFACT_SHA256
        ):
            raise ValueError("A complete retained HTTP acquisition of the reviewed CoB PDF is required")
        local_receipt = copy_receipt(receipt, parser_version="cob-county-table-2-5-backfill-v1")
        converted = convert_county_pdf_records([record for _, _, record in pending], SOURCE_URL,
                                              ARTIFACT_SHA256, receipt=local_receipt)
        for (row, county, _), record in zip(pending, converted, strict=True):
            identity = {
                "entity_id": row.entity_id, "geography": county, "period": PERIOD, "unit": "KES",
                "basis": "actual", "dimensions": {"category": "Total", "subcategory": None,
                                                 "line_type": row.line_type},
            }
            evidence = bind_pdf_evidence(session, source, record["source_evidence"], identity=identity,
                                         values={measure: getattr(row, measure) for measure in MEASURES})
            history = [row.provenance] if isinstance(row.provenance, dict) else row.provenance or []
            row.provenance = [*history, {
                "data_quality": "official", "artifact_sha256": ARTIFACT_SHA256,
                "source_label": "CoB FY2025/26 Table 2.5 historical evidence registration",
                "source_evidence": evidence,
            }]
        session.flush()
        _, remaining, _, after_digest = _review(session, table)
        if remaining or after_digest != digest:
            raise ValueError("Evidence registration did not verify the exact approved rows")
        return [row.id for row, _, _ in pending]
