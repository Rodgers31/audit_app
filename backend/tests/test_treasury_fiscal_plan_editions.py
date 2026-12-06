"""Regression coverage through the fiscal writer, receipt registration and reader."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from dataclasses import replace
from datetime import datetime, timezone
from decimal import Decimal
import os
from pathlib import Path

import httpx
import pytest
from sqlalchemy.orm import Session

from models import Base, Country, DocumentType, Extraction, FiscalSummary, SourceDocument
from scripts.register_treasury_fiscal_plans import register
from seeding.config import SeedingSettings
from seeding.domains.fiscal_summary import treasury_plan_editions as plan
from seeding.domains.fiscal_summary.budget_estimates import BudgetEstimates
from seeding.domains.fiscal_summary.fetcher import _apply_budget_estimates, _apply_fiscal_framework
from seeding.domains.fiscal_summary.parser import parse_fiscal_summary_payload
from seeding.domains.fiscal_summary.writer import write_fiscal_summary_records
from seeding.http_client import SeedingHttpClient
from services.fiscal_framework_qualification import bind_framework_evidence
from services.fiscal_qualification import fiscal_values
from services.receipt_store import LocalReceiptStore
from test_fiscal_framework_split import _edition, _payload_as_revenue_step_leaves_it

FY = "FY 2026/27"


def _write(db, payload):
    return write_fiscal_summary_records(db, parse_fiscal_summary_payload(payload), {"source": "fiscal plan writer test"})


def _estimates():
    return BudgetEstimates(
        fiscal_year=FY, voted_current_kes=Decimal(2_078_271_468_734),
        voted_capital_kes=Decimal(844_435_444_450), voted_gross_kes=Decimal(2_922_706_913_184),
        cfs_kes=Decimal(2_562_973_919_672), debt_service_kes=Decimal(2_315_884_392_206),
        debt_redemption_kes=Decimal(1_061_646_782_413), checks=[],
        page_refs={"voted_total": 11, "cfs_summary": 1193}, source_url=plan.ORIGINAL.url,
        source_sha256=plan.ORIGINAL.digest,
    )


@pytest.mark.parametrize("delta", [-17_000_000_000, 17_000_000_000])
def test_writer_retains_original_on_same_identity_overstatement_and_understatement(db_session, seed_country, delta):
    original = _estimates()
    _write(db_session, _apply_budget_estimates({}, original)[0])
    altered = replace(original, voted_gross_kes=original.voted_gross_kes + delta,
                      voted_current_kes=original.voted_current_kes + delta)
    _write(db_session, _apply_budget_estimates({}, altered)[0])
    row = db_session.query(FiscalSummary).filter_by(fiscal_year=FY).one()
    values = fiscal_values(row)
    assert values["appropriated_budget"] == 5_485_700_000_000
    assert values["measure_qualifications"]["appropriated_budget"]["source"]["sha256"] == plan.ORIGINAL.digest
    assert row.meta["debt_redemption_billion"] == 1061.6


@pytest.mark.parametrize("revision", ["wrong_column", "conflicting_edition", "wrong_cells"])
def test_writer_keeps_current_annex_and_its_linked_measures(db_session, seed_country, revision):
    genuine, _ = _apply_fiscal_framework(
        _payload_as_revenue_step_leaves_it(), [(plan.ANNEX.url, _edition())],
    )
    _write(db_session, genuine)
    unsupported = deepcopy(genuine)
    current = next(row for row in unsupported["fiscal_years"] if row["fiscal_year"] == FY)
    framework = current["fiscal_framework"]
    if revision == "wrong_cells":
        # Interest is a component of the recurrent subtotal. A different
        # interest figure still passes the column arithmetic reconciliation.
        framework["interest_payments_billion"] += 0.1
    else:
        key, changed = ("column", "Actual") if revision == "wrong_column" else ("sha256", "a" * 64)
        framework["source"][key] = changed
        for proof in current["fiscal_measure_contract"]["measures"].values():
            proof["source"][key] = changed
            if key == "column":
                proof["vintage"] = changed
    bind_framework_evidence(framework)
    _write(db_session, unsupported)
    row = db_session.query(FiscalSummary).filter_by(fiscal_year=FY).one()
    assert row.meta["fiscal_framework"]["source"]["column"] == "Approved"
    assert row.meta["fiscal_framework"]["source"]["sha256"] == plan.ANNEX.digest
    assert row.meta["fiscal_framework"]["interest_payments_billion"] == 1254.2
    assert fiscal_values(row)["total_borrowing"] == 1_111_800_000_000


@pytest.mark.parametrize("period", ["FY 2025/26", "FY 2027/28"])
def test_writer_refuses_cross_period_replay_on_new_row(db_session, seed_country, period):
    candidate = replace(_estimates(), fiscal_year=period)
    with pytest.raises(ValueError, match="expenditure plan edition"):
        _write(db_session, _apply_budget_estimates({}, candidate)[0])
    assert db_session.query(FiscalSummary).count() == 0


def test_original_publisher_files_register_on_owned_postgres(tmp_path):
    directory = os.environ.get("TREASURY_PLAN_FIXTURE_DIR")
    if not directory:
        pytest.skip("Retrieve the three publisher files listed in the Treasury plan runbook to replay")
    from tests.acceptance_owned_pg import owned_schema

    files = ("fy25-supp1.pdf", "fy26-approved.pdf", "summary-fy26.pdf")
    urls = {document.url: Path(directory) / filename for document, filename in zip(plan.DOCUMENTS, files, strict=True)}
    response = httpx.MockTransport(lambda req: httpx.Response(200, content=urls[str(req.url)].read_bytes()))
    def acquire():
        with SeedingHttpClient(SeedingSettings(), client=httpx.Client(transport=response),
                              receipt_store=LocalReceiptStore(tmp_path / "receipts")) as client:
            return plan.acquire(client, tmp_path)

    receipts = acquire()
    with owned_schema("fiscal_fixture") as (engine, _):
        Base.metadata.create_all(engine)
        with Session(engine) as db, db.begin():
            db.add(Country(iso_code="KEN", name="Kenya", currency="KES", timezone="Africa/Nairobi", default_locale="en"))
            db.flush()
            kenya = db.query(Country).one()
            db.add(SourceDocument(country_id=kenya.id, url=plan.ORIGINAL.url, title="Existing independent index",
                                  publisher=plan.PUBLISHER, doc_type=DocumentType.REPORT,
                                  fetch_date=datetime.now(timezone.utc), meta={"keep": True}))
        with Session(engine) as db, db.begin():
            preview = register(db, receipts)
            assert [entry["state"] for entry in preview] == ["validated"] * 3
            assert db.query(FiscalSummary).count() == db.query(Extraction).count() == 0
            tampered = deepcopy(receipts)
            tampered[0]["observations"][1]["gross_budget_kes"] += 1
            with pytest.raises(ValueError, match="publisher acquisitions"):
                register(db, tampered, apply=True)

        # Fail late at exact byte revalidation for the third receipt. Earlier
        # source rows, extractions and fiscal-year changes must roll back.
        store = receipts[-1]._store
        real_read = store.read
        def refuse_annex(key):
            if key == plan.ANNEX.digest:
                raise ValueError("fixture byte readback failure")
            return real_read(key)
        store.read = refuse_annex
        with Session(engine) as db, db.begin():
            with pytest.raises(ValueError, match="extraction conflicts"):
                register(db, receipts, apply=True)
            assert db.query(FiscalSummary).count() == db.query(Extraction).count() == 0
            assert db.query(SourceDocument).count() == 1
        # The operator retries acquisition after a failed apply. The earlier
        # in-memory capabilities may already be bound to rolled-back IDs.
        receipts = acquire()
        def apply():
            with Session(engine) as db, db.begin():
                return register(db, receipts, apply=True)

        with ThreadPoolExecutor(2) as callers:
            concurrent = list(callers.map(lambda _: apply(), range(2)))
        applied, repeated = sorted(concurrent, key=lambda result: result[0]["state"], reverse=True)
        assert [entry["state"] for entry in applied] == ["registered"] * 3
        assert [entry["state"] for entry in repeated] == ["already_accepted"] * 3
        with Session(engine) as db, db.begin():
            unchanged = register(db, receipts, apply=True)
            assert [entry["state"] for entry in unchanged] == ["already_accepted"] * 3
            assert [entry["extraction_id"] for entry in applied] == [entry["extraction_id"] for entry in unchanged]
            assert db.query(SourceDocument).filter_by(title="Existing independent index").one().meta == {"keep": True}
            rows = [fiscal_values(row) for row in db.query(FiscalSummary).order_by(FiscalSummary.fiscal_year)]
            assert [row["appropriated_budget"] for row in rows] == [4_690_569_079_605, 5_485_680_832_856]
            assert [p["gross_budget_kes"] for p in rows[0]["treasury_plan_editions"]] == [4_690_569_079_605, 5_498_043_196_557]
            assert rows[1]["treasury_plan_editions"][1]["cells_kes"]["expenditure"] == 4_785_200_000_000
            assert rows[1]["treasury_plan_editions"][1]["cells_kes"]["adjustment_to_cash_basis"] == 0

        # An ordinary nightly replay cannot downgrade exact registered
        # precision or discard the independently qualified Annex and ledger.
        with Session(engine) as db, db.begin():
            _write(db, _apply_budget_estimates({}, _estimates())[0])
            row = db.query(FiscalSummary).filter_by(fiscal_year=FY).one()
            assert fiscal_values(row)["appropriated_budget"] == 5_485_680_832_856
            assert len(fiscal_values(row)["treasury_plan_editions"]) == 2
            assert row.meta["fiscal_framework"]["source"]["sha256"] == plan.ANNEX.digest

        # Public edition resolution must use the matching stored extraction,
        # even if a row keeps the earlier accepted association IDs.
        with Session(engine) as db, db.begin():
            extraction = db.get(Extraction, applied[0]["extraction_id"])
            broken = deepcopy(extraction.extracted_json)
            broken["response_receipt"]["observations"].pop()
            extraction.extracted_json = broken
            db.flush()
            row = db.query(FiscalSummary).filter_by(fiscal_year="FY 2025/26").one()
            assert "treasury_plan_editions" not in fiscal_values(row)
            with pytest.raises(ValueError, match="extraction conflicts"):
                register(db, receipts, apply=True)
