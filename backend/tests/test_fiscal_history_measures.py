from dataclasses import replace
from decimal import Decimal
from hashlib import sha256

import httpx
import pytest

from seeding.domains.fiscal_summary import history_measure_writer, history_measures
from seeding.domains.fiscal_summary.history_measures import (
    BUDGETS, TREASURY_EDITION, _observation, read_original_budget, read_paid_debt_service,
)
from seeding.domains.fiscal_summary.history_measure_writer import _register_observation, register_history
from seeding.domains.fiscal_summary import treasury_plan_editions as plans
from models import FiscalSummary
from seeding.config import SeedingSettings
from seeding.http_client import SeedingHttpClient
from services.receipt_store import LocalReceiptStore
from services.response_receipts import capture_response, copy_receipt, seal_receipt
from services.fiscal_qualification import VERSION, measure_evidence, qualify_measure

DEBT_COVER = "ANNUAL PUBLIC DEBT MANAGEMENT REPORT\n2025/2026"
DEBT_PAGE = """Table 4: Trend in Public Debt Service (FY 2021/22 – FY 2025/26) (KSh Million)
FY FY 2022/23 FY2023/24 FY 2024/25 FY 2025/26*
2021/22
Total Debt Service 30 39 100 170 0
External Debt Service 10 13 40 25 0
External Principal 6 6 14 10 0
External Interest 4 7 26 15 0
Domestic Debt 20 26 60 145 0
Domestic Interest 10 13 25 65 0
Domestic Principal 10 13 35 80 0
Total interest 14 20 51 80 0
Memorandum items
Total Debt Service 180 180 180 180 180"""
DEBT_NOTES = "*Domestic Principal excludes Treasury Bills Redemptions"
GROSS_COVER = "NATIONAL GOVERNMENT BUDGET IMPLEMENTATION REVIEW REPORT\nFY 2022/23"
GROSS_PAGE = """Table 3.1: Overall Budget Performance
First Three Months FY 2022/23 First Three Months FY 2021/22
Gross Net esti-
(Kshs. Bn) (%) (Kshs. Bn) %
Recurrent 6.01 6.00
: MDAs 2.01 2.00
: CFS 4.00 4.00
Develop-
2.10 1.09
ment
NG Total 8.11 7.09
Counties 90.01 77.81
Grand Total 98.12 84.90"""


def test_original_budget_reads_national_gross_excluding_counties():
    year = "FY 2022/23"
    observation = _observation(read_original_budget(year, GROSS_COVER, GROSS_PAGE), BUDGETS[year])
    assert observation["raw_value"] == "8.11"
    assert observation["raw_unit"] == "billion_KES"
    assert observation["value"] == "8110000000"
    assert observation["identity"]["dimensions"] == {"vintage": "Approved"}
    assert observation["locator"]["page"] == 36


@pytest.mark.parametrize(("cover", "page"), [
    (GROSS_COVER.replace("2022/23", "2021/22"), GROSS_PAGE),
    (GROSS_COVER, GROSS_PAGE.replace("FY 2022/23", "FY 2023/24")),
    (GROSS_COVER, GROSS_PAGE.replace("Kshs. Bn", "Kshs. Millions")),
    (GROSS_COVER, GROSS_PAGE.replace("Gross Net esti-", "Net esti- Gross")),
    (GROSS_COVER, GROSS_PAGE.replace("NG Total 8.11", "NG Total 98.12")),
])
def test_original_budget_refuses_wrong_period_units_and_totals(cover, page):
    with pytest.raises(ValueError):
        read_original_budget("FY 2022/23", cover, page)


@pytest.mark.parametrize(("page", "notes"), [
    (DEBT_PAGE.replace("KSh Million", "KSh Billion"), DEBT_NOTES),
    (DEBT_PAGE.replace("FY2023/24", "FY2022/23"), DEBT_NOTES),
    (DEBT_PAGE.replace("Total Debt Service 30 39 100", "Total Debt Service 30 39 90"), DEBT_NOTES),
    (DEBT_PAGE.replace("Domestic Principal 10 13 35", "Domestic Principal 10 13 37"), DEBT_NOTES),
    (DEBT_PAGE.replace("Total Debt Service 30 39 100 170 0", "Total Debt Service 30 39 100 170"), DEBT_NOTES),
    (DEBT_PAGE, ""),
])
def test_paid_service_refuses_incompatible_period_unit_component_or_missing_column(page, notes):
    with pytest.raises(ValueError):
        read_paid_debt_service(DEBT_COVER, page, notes)


def test_acquisition_retains_complete_pdf_with_only_the_three_paid_observations(tmp_path, monkeypatch):
    original = b"%PDF-1.4\nfixture bytes represent the complete source"
    values = read_paid_debt_service(DEBT_COVER, DEBT_PAGE, DEBT_NOTES)
    approved = [_observation(value, TREASURY_EDITION) for value in values[1:]]
    edition = replace(TREASURY_EDITION, sha256=sha256(original).hexdigest(), size=len(original),
                      manifest_sha256=history_measures.manifest_digest(approved))
    monkeypatch.setattr(history_measures, "EDITIONS", (edition,))
    monkeypatch.setattr(history_measures, "TREASURY_EDITION", edition)
    monkeypatch.setattr(history_measures, "_read_pdf", lambda path, edition: values)
    transport = httpx.MockTransport(lambda request: httpx.Response(
        200, content=original, headers={"Content-Type": "application/pdf"},
    ))
    store = LocalReceiptStore(tmp_path / "receipts")
    settings = SeedingSettings(_env_file=None, cache_path=tmp_path / "cache")

    with SeedingHttpClient(settings, client=httpx.Client(transport=transport), receipt_store=store) as client:
        (_, receipt), = history_measures.acquire_history(client, tmp_path)

    assert store.read(receipt["storage_key"]) == original
    assert receipt["digest"] == edition.sha256
    assert [row["identity"]["period"] for row in receipt["observations"]] == [
        "FY 2023/24", "FY 2024/25", "FY 2025/26",
    ]


@pytest.mark.parametrize("changed_field", ["extra observation", "value", "raw_unit", "locator"])
def test_resealed_unapproved_fiscal_history_never_opens_db(tmp_path, monkeypatch, changed_field):
    original = b"%PDF-1.4\nfixture bytes represent the complete source"
    treasury = [_observation(value, TREASURY_EDITION)
                for value in read_paid_debt_service(DEBT_COVER, DEBT_PAGE, DEBT_NOTES)]
    observation_manifest = treasury[1:]
    edition = replace(TREASURY_EDITION, sha256=sha256(original).hexdigest(), size=len(original),
                      manifest_sha256=history_measures.manifest_digest(observation_manifest))
    monkeypatch.setattr(history_measure_writer, "EDITIONS", (edition,))
    response = httpx.Response(200, content=original, request=httpx.Request("GET", edition.url))
    acquisition = capture_response(response, LocalReceiptStore(tmp_path), source_kind="pdf")
    if changed_field == "extra observation":
        observation_manifest.insert(0, treasury[0])
    else:
        observation_manifest[0][changed_field] = "invalid"
    candidate = seal_receipt(copy_receipt(acquisition, parser_version=history_measures.PARSER), observation_manifest)

    with pytest.raises(ValueError, match="Unexpected fiscal history observations"):
        register_history(None, [(edition, candidate)])


def test_paid_zero_is_an_independently_qualified_observation():
    values = read_paid_debt_service(DEBT_COVER, DEBT_PAGE, DEBT_NOTES)
    assert [value.raw for value in values] == [39, 100, 170, 0]
    row = FiscalSummary(fiscal_year="FY2025/26", unit="KES")
    observation = _observation(values[-1], TREASURY_EDITION)
    result = _register_observation(row, TREASURY_EDITION, observation, 10, 20)
    amount, proof, failure = qualify_measure(row, "debt_service_cost")
    assert failure is None
    assert amount == 0
    assert proof["vintage"] == "Actual"
    assert proof["extraction_id"] == 20
    assert result["outcome"] == "qualified"


def test_different_qualified_edition_is_preserved():
    value = read_paid_debt_service(DEBT_COVER, DEBT_PAGE, DEBT_NOTES)[1]
    proof = measure_evidence(
        44_000_000, value.period, value.basis, "Preliminary", 1_000_000,
        {"url": "https://treasury.go.ke/previous.pdf", "page": "PDF p.19", "sha256": "b" * 64},
    )
    row = FiscalSummary(fiscal_year=value.period, unit="KES", debt_service_cost=Decimal(44_000_000),
                        meta={"fiscal_measure_contract": {"version": VERSION, "measures": {value.field: proof}}})
    result = _register_observation(row, TREASURY_EDITION, _observation(value, TREASURY_EDITION), 10, 20)
    assert result["outcome"] == "retained_other_qualified_edition"
    assert qualify_measure(row, value.field) == (44_000_000, proof, None)


@pytest.mark.parametrize(("vintage", "extraction_id", "has_edition", "replaced"), [
    ("Approved", 20, True, True),
    ("Approved", 21, True, False),
    ("Approved", 20, False, False),
    ("Actual", 20, True, False),
    ("Preliminary", 20, True, False),
])
def test_only_the_linked_approved_plan_yields_to_the_paid_receipt(
    monkeypatch, vintage, extraction_id, has_edition, replaced,
):
    value = read_paid_debt_service(DEBT_COVER, DEBT_PAGE, DEBT_NOTES)[-1]
    plan = plans.SUPPLEMENT
    source = {"url": plan.url, "sha256": plan.digest, "page": "CFS interest & redemption, PDF p.902"}
    planned_amount = 1_901_389_947_018
    proof = measure_evidence(planned_amount, value.period, value.basis, vintage, 1, source)
    proof.update(source_document_id=10, extraction_id=extraction_id)
    row = FiscalSummary(fiscal_year=value.period, unit="KES", debt_service_cost=planned_amount, meta={
        plans.PLAN_METADATA: {plan.digest: {"source_document_id": 10, "extraction_id": 20}},
        "fiscal_measure_contract": {"version": VERSION, "measures": {value.field: proof}},
        "debt_service_source": source,
    })
    registered = [{"stage": "original_approved", "planned_debt_service_kes": planned_amount,
                   "precision_kes": 1, "locator": {"cfs": 902}, "source": source}]
    monkeypatch.setattr(plans, "valid_stored_editions", lambda row: registered if has_edition else [])

    observation = _observation(value, TREASURY_EDITION)
    result = _register_observation(row, TREASURY_EDITION, observation, 30, 40)
    amount, selected, reason = qualify_measure(row, value.field)
    assert reason is None
    if replaced:
        assert result["outcome"] == "qualified"
        assert (amount, selected["vintage"], selected["extraction_id"]) == (0, "Actual", 40)
        assert row.meta["debt_service_source"] == selected["source"]
        assert _register_observation(row, TREASURY_EDITION, observation, 30, 40)["outcome"] == "already_qualified"
    else:
        assert result["outcome"] == "retained_other_qualified_edition"
        assert (amount, selected) == (planned_amount, proof)
    assert row.meta[plans.PLAN_METADATA] == {plan.digest: {"source_document_id": 10, "extraction_id": 20}}


def test_forged_or_incomplete_inventory_never_opens_db_transaction():
    with pytest.raises(ValueError, match="one receipt for each"):
        register_history(None, [(TREASURY_EDITION, {})])
    with pytest.raises(ValueError, match="Unqualified fiscal history receipt"):
        register_history(None, [(edition, {}) for edition in (*BUDGETS.values(), TREASURY_EDITION)])
