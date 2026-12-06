"""Publisher zero, unavailable targets, and lettered grant items (#238/#299)."""

import json
import hashlib
from decimal import Decimal
from pathlib import Path

import pytest
from models import BudgetLine, Entity, EntityType
from seeding.config import SeedingSettings
from services.receipt_store import configured_receipt_store
from seeding.domains.counties_budget import parser, writer
from seeding.pdf_parsers import (
    ExtractedTable,
    county_revenue_receipts,
    group_revenue_tables_by_county,
)
from seeding.types import DomainRunContext
from test_cbirr_report_period import CACHED_NAME, _execution_rows, _fetch, _settings


def _payload(**changes):
    return [{
        "entity_slug": "nairobi-county", "entity": "Nairobi County",
        "period_label": "2025/26", "start_date": "2025-07-01",
        "end_date": "2026-06-30", "category": "Revenue Receipts",
        "subcategory": "Total", "allocated_amount": 200, "actual_amount": 100,
        "source_url": "https://cob.go.ke/report.pdf", "data_quality": "official",
        **changes,
    }]


@pytest.mark.parametrize("field,attr", [
    ("allocated_amount", "allocated_amount"), ("actual_amount", "actual_amount"),
    ("committed_amount", "committed_amount"),
])
def test_printed_zero_survives_normalization(field, attr):
    record = parser.parse_budget_payload(_payload(**{field: 0}))[0]
    assert getattr(record, attr) == Decimal(0)


def test_canonical_zero_and_absence_do_not_take_alias_values():
    record = parser.parse_budget_payload(_payload(
        allocated_amount=None, allocated=999, actual_amount=0, actual_spent=777,
    ))[0]
    assert record.allocated_amount is None
    assert record.actual_amount == 0


@pytest.mark.parametrize(
    ("fields", "expected"),
    [
        ({"released": "1,000", "exchequer_releases": 2000}, None),
        ({"exchequer_releases": 2000}, None),
        ({"committed_amount": None, "released": 99}, None),
        ({"committed_amount": 0, "released": 99}, Decimal(0)),
        ({"committed": "725.50", "exchequer_releases": 99}, Decimal("725.50")),
    ],
)
def test_commitment_field_keeps_explicit_values_without_aliasing_releases(fields, expected):
    record = parser.parse_budget_payload(_payload(**fields))[0]
    assert record.committed_amount == expected
    assert record.allocated_amount == 200
    assert record.actual_amount == 100


def _read_revenue_with_execution_cohort(tmp_path, allocated, absorbed):
    revenue = {"county": "Nairobi", "category": "Revenue Receipts",
               "subcategory": "Total", "allocated": allocated, "absorbed": absorbed,
               "amounts_in": "kes", "fiscal_year": "2025/26", "quarter": None}
    execution = _execution_rows("1", "1", sub=None)
    income, *_ = _fetch(tmp_path, [revenue, *execution], execution)
    assert income["category"] == "Revenue Receipts"
    pdf = (tmp_path / CACHED_NAME).read_bytes()
    digest = hashlib.sha256(pdf).hexdigest()
    settings = _settings(tmp_path)
    assert configured_receipt_store(settings).read(digest) == pdf
    assert (settings.storage_path / "response-receipts" / digest[:2] / digest).read_bytes() == pdf
    return income


def test_unavailable_pdf_target_preserves_receipts(tmp_path):
    income = _read_revenue_with_execution_cohort(tmp_path, None, Decimal(100))
    assert income["allocated_amount"] is None
    assert income["actual_amount"] == 100


def test_pdf_money_cells_keep_valid_thousands_separators(tmp_path):
    income = _read_revenue_with_execution_cohort(tmp_path, "1,234.50", "1,000")
    assert income["allocated_amount"] == 1234.5
    assert income["actual_amount"] == 1000


def test_source_correction_clears_withdrawn_target(db_session, seed_country, tmp_path):
    db_session.add(Entity(country_id=seed_country.id, type=EntityType.COUNTY,
                          slug="nairobi-county", canonical_name="Nairobi County"))
    db_session.flush()
    settings = SeedingSettings(cache_path=tmp_path)
    context = DomainRunContext(since=None, dry_run=False)
    writer.persist_budget_records(db_session, parser.parse_budget_payload(_payload()), settings, context)
    writer.persist_budget_records(db_session, parser.parse_budget_payload(_payload(allocated_amount=None)), settings, context)
    row = db_session.query(BudgetLine).one()
    assert row.actual_spent == 100
    assert row.allocated_amount is None


def _annual_tables():
    data = json.loads((Path(__file__).parent / "fixtures/cbirr_annual_revenue_sections.json").read_text())
    return group_revenue_tables_by_county(
        [ExtractedTable(**t) for t in data["tables"]],
        {int(k): v for k, v in data["captions"].items()},
    )


@pytest.mark.parametrize("county,grants,total", [
    ("Elgeyo Marakwet", "654611899", "8129336090"),
    ("Garissa", "1226402151", "11378721908"),
    ("Nairobi", "223815962", "37917986931"),
    ("Trans Nzoia", "745984665", "10003733417"),
])
def test_lettered_grant_items_stay_inside_their_section(county, grants, total):
    streams, why = county_revenue_receipts(_annual_tables()[county])
    assert why == ""
    assert streams["Additional Allocations"][1] == Decimal(grants)
    assert streams["Total"][1] == Decimal(total)


def test_mombasa_positive_control_keeps_cash_and_accrual_distinct():
    streams, why = county_revenue_receipts(_annual_tables()["Mombasa"])
    assert why == ""
    assert streams["Total"][1] == Decimal("15790774484")
    assert streams["Own Source Revenue"][1] == Decimal("3799700513")
    assert streams["Facility Improvement Financing"][1] == Decimal("2414889970")


def test_publisher_contradiction_still_withheld():
    streams, why = county_revenue_receipts(_annual_tables()["Kwale"])
    assert streams is None
    assert why.startswith("streams_do_not_sum_to_grand_total")


def test_grand_total_split_across_two_label_cells():
    streams, why = county_revenue_receipts(_annual_tables()["Baringo"])
    assert why == ""
    assert streams["Total"][1] == Decimal("9177515820")


def test_explicit_reconciled_zero_total_is_preserved():
    table = ExtractedTable(1, 0, ["No", "Revenue Stream", "Annual Target", "Actual Receipts"], [
        ["A", "Equitable Share", "", ""], ["1", "Equitable Share", "0", "0"],
        ["", "Grand Total", "0", "0"],
    ], (0, 0, 0, 0))
    streams, why = county_revenue_receipts([table])
    assert why == ""
    assert streams["Total"] == (Decimal(0), Decimal(0))


@pytest.mark.parametrize("missing", [".", "-", "–", "", None])
def test_unobserved_grand_total_cannot_become_a_printed_zero(missing):
    table = ExtractedTable(1, 0, ["No", "Revenue Stream", "Annual Target", "Actual Receipts"], [
        ["A", "Equitable Share", "0", "0"],
        ["", "Grand Total", "0", missing],
    ], (0, 0, 0, 0))
    streams, _why = county_revenue_receipts([table])
    assert streams is None


@pytest.mark.parametrize("kind", ["item", "subtotal"])
def test_blank_receipt_cannot_certify_a_stream_in_positive_grand_total(kind):
    rows = [
        ["A", "Equitable Share", "", ""],
        ["1", "Equitable Share", "50", "" if kind == "item" else "50"],
    ]
    if kind == "subtotal":
        rows.append(["", "Sub-Total", "50", ""])
    rows += [
        ["B", "Own Source Revenue", "", ""],
        ["1", "Own Source Revenue", "100", "100"],
        ["", "Grand Total", "100", "100"],
    ]
    table = ExtractedTable(1, 0,
        ["No", "Revenue Stream", "Annual Target", "Actual Receipts"],
        rows, (0, 0, 0, 0))
    streams, _why = county_revenue_receipts([table])
    assert streams is None


def test_printed_nil_heading_supports_blank_subtotal_when_grand_reconciles():
    # Vihiga PDF 864 has a dash on its opening-balance heading, a blank
    # subtotal receipt, and a positive total equal to the other streams.
    table = ExtractedTable(1, 0,
        ["No", "Revenue Stream", "Annual Target", "Actual Receipts"], [
            ["A", "Unspent Balance from FY 2023/24", "21", "-"],
            ["", "Sub-Total", "21", ""],
            ["B", "Equitable Share", "100", "100"],
            ["", "Sub-Total", "100", "100"],
            ["", "Grand Total", "121", "100"],
        ], (0, 0, 0, 0))
    streams, why = county_revenue_receipts([table])
    assert why == ""
    assert streams["Total"][1] == 100
