"""Exact CoB bytes and a synthetic HTTP envelope on owned PostgreSQL storage."""

from datetime import datetime
from decimal import Decimal
import os
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import create_engine, func, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from models import BudgetLine, Country, DocumentType, Entity, EntityType, Extraction, FiscalPeriod, SourceDocument
from scripts import cob_county_total_backfill as repair
from seeding.pdf_parsers import _county_key
from services.figure_qualification import qualify_rows
from services.receipt_store import LocalReceiptStore
from services.response_receipts import capture_local_bytes, capture_response


@pytest.fixture()
def owned_pg():
    raw_url = os.environ.get("AUDIT_TEST_POSTGRES_URL")
    pdf_path = os.environ.get("AUDIT_COB_TABLE_2_5_PDF")
    if not raw_url or not pdf_path:
        pytest.skip("Requires disposable PostgreSQL and the reviewed CoB PDF")
    url = make_url(raw_url)
    if url.host not in ("127.0.0.1", "localhost", "::1"):
        raise ValueError("Test registration refuses a non-loopback PostgreSQL database")
    admin = create_engine(url)
    schema = "cob_cell_backfill_" + uuid4().hex
    with admin.begin() as connection:
        connection.exec_driver_sql(f"CREATE SCHEMA {schema}")
    test_engine = create_engine(url, connect_args={"options": "-csearch_path=" + schema})
    try:
        for model in (Country, Entity, FiscalPeriod, SourceDocument, Extraction, BudgetLine):
            model.__table__.create(test_engine)
        yield test_engine, Path(pdf_path)
    finally:
        test_engine.dispose()
        with admin.begin() as connection:
            connection.exec_driver_sql(f"DROP SCHEMA {schema} CASCADE")
        admin.dispose()


def test_exact_publisher_cells_register_only_seven_and_retry_without_writes(owned_pg, tmp_path):
    engine, pdf = owned_pg
    table = repair._reviewed_table(pdf)
    by_county = {_county_key(row["county"]): row for row in table}
    stamp = datetime(2026, 11, 22)
    with Session(engine) as db, db.begin():
        db.add(Country(id=1, iso_code="KEN", name="Kenya", currency="KES", timezone="Africa/Nairobi", default_locale="en"))
        db.flush()
        db.add(FiscalPeriod(id=1, country_id=1, label=repair.PERIOD,
                            start_date=datetime(2025, 7, 1), end_date=datetime(2026, 6, 30)))
        db.add(SourceDocument(id=repair.SOURCE_ID, country_id=1, publisher="Office of the Controller of Budget (OCOB)",
                              title="County Governments Budget Implementation Review FY2025/26", url=repair.SOURCE_URL,
                              fetch_date=stamp, doc_type=DocumentType.REPORT, meta={"sha256": repair.ARTIFACT_SHA256}))
        db.flush()
        for row_id, (entity_id, county) in {**repair.TARGETS, 4433: (39, "Bomet County")}.items():
            info = by_county[_county_key(county.removesuffix(" County"))]
            db.add(Entity(id=entity_id, country_id=1, type=EntityType.COUNTY, canonical_name=county,
                          slug=f"fixture-county-{entity_id}"))
            db.flush()
            db.add(BudgetLine(id=row_id, entity_id=entity_id, period_id=1, category="Total", currency="KES",
                              allocated_amount=info["allocated"] * 1_000_000, actual_spent=info["absorbed"] * 1_000_000,
                              source_document_id=repair.SOURCE_ID, source_hash=f"{row_id:064}", publishable=False,
                              provenance=[{"existing_legacy_evidence": True}]))

    read_only = engine.execution_options(isolation_level="REPEATABLE READ", postgresql_readonly=True)
    with Session(read_only) as db:
        assert db.scalar(text("SHOW transaction_read_only")) == "on"
        plan = repair.preflight(db, pdf)
    assert plan["pending"] == list(repair.TARGETS)
    assert plan["manifest"]["county_sums_millions"] == ["648234.41", "496578.36"]
    assert plan["manifest"]["printed_totals_millions"] == ["648234.41", "496578.37"]

    body = pdf.read_bytes()
    store = LocalReceiptStore(tmp_path / "verified-local-bytes")
    response = httpx.Response(200, request=httpx.Request("GET", repair.SOURCE_URL),
                              content=body, headers={"content-type": "application/pdf"})
    receipt = capture_response(response, store, source_kind="pdf")
    retained_only = capture_local_bytes(body, store, url=repair.SOURCE_URL)
    approved = plan["manifest_sha256"]

    with Session(engine) as db, db.begin():
        with pytest.raises(ValueError, match="differs from the approved manifest"):
            repair.register(db, pdf, receipt=receipt, approved_manifest_sha256="0" * 64)
        with pytest.raises(ValueError, match="complete retained HTTP acquisition"):
            repair.register(db, pdf, receipt=retained_only, approved_manifest_sha256=approved)
        assert db.scalar(select(func.count()).select_from(Extraction)) == 0
        assert repair.register(db, pdf, receipt=receipt, approved_manifest_sha256=approved) == list(repair.TARGETS)

    with Session(engine) as db, db.begin():
        assert repair.register(db, pdf, receipt=None, approved_manifest_sha256=approved) == []
        assert db.scalar(select(func.count()).select_from(Extraction)) == 1
        after = repair.preflight(db, pdf)
        assert after["pending"] == []
        assert after["manifest_sha256"] == approved
        rows = db.scalars(select(BudgetLine).order_by(BudgetLine.id)).all()
        proofs = qualify_rows(db, "budget_lines", rows)
        for row in rows:
            assert row.source_document_id == repair.SOURCE_ID and not row.publishable
            assert row.source_hash == f"{row.id:064}"
            if row.id == 4433:
                assert row.provenance == [{"existing_legacy_evidence": True}]
                assert row.allocated_amount == Decimal("10853280000.00")
                assert row.actual_spent == Decimal("8718280000.00")
                continue
            assert len(row.provenance) == 2
            for measure in repair.MEASURES:
                assert proofs[row.id][measure]["status"] == "verified"
                assert proofs[row.id][measure]["document_bytes_checked"]
