from types import SimpleNamespace

import pytest

from scripts.register_county_service_receipts import register
from seeding.county_service_sources import MAKUENI, _mombasa_programme, _observation, _require, _source_amount


def test_explicit_zero_and_precision_are_preserved_but_missing_is_refused():
    assert _source_amount("0") == 0
    assert _source_amount("3,460.16", 1_000_000) == 3_460_160_000
    for missing in (None, "", "–", "-", "not available"):
        with pytest.raises(ValueError, match="missing or malformed"):
            _source_amount(missing)


def test_mombasa_reads_final_approved_and_comparable_actual_for_both_expense_types():
    table = [
        ["Roads Infrastructure Development", None, None, "RECURRENT", None, None,
         "9,999", None, None, "120", None, None, "0", None, None],
        ["", "", "", "", "DEVELOPMENT", "", "", "8,888", "", "", "40", "", "", "20", ""],
    ]
    assert _mombasa_programme(table, "Roads Infrastructure Development") == (120, 40, 0, 20)
    table[-1][-2] = "-"
    with pytest.raises(ValueError, match="missing or malformed"):
        _mombasa_programme(table, "Roads Infrastructure Development")


def test_incompatible_basis_and_unobserved_amount_stay_explicit_in_receipt_shape():
    observation = _observation(
        MAKUENI, "Health Services department", "Table 48", 110, "Budget only",
        None, "no_actual_in_budget_book", totals=(40, None),
        stage="supporting_budget_only", notes="Reviewed budget only.",
    )
    assert observation["actual_expenditure_kes"] is None
    assert observation["as_at"] is None
    assert observation["period"] == "FY 2025/26"
    assert observation["county_code"] == "017"


def test_incomplete_source_inventory_is_rejected_before_writing():
    with pytest.raises(ValueError, match="complete reviewed county service edition inventory"):
        register(None, [(MAKUENI, {})])


@pytest.mark.parametrize("printed", ["FY 2024/25 (Kshs.)", "FY 2025/26 (Kshs. million)"])
def test_changed_period_or_units_are_rejected(printed):
    page = SimpleNamespace(extract_text=lambda: printed)
    with pytest.raises(ValueError, match="period, column, units or basis changed"):
        _require(page, "FY 2025/26 (Kshs.)")


@pytest.fixture
def nyandarua_pages():
    def row(column, label, budget, spent):
        cells = [""] * 24
        cells[column], cells[column + 6], cells[column + 12] = label, budget, spent
        return cells

    summary = ["Development", None, None, "3,437,087,858", None, None, "1,814,667,438"]
    executive = row(4, "", "3,437,087,858", "1,814,667,438")
    executive[1] = "Grand Total"
    health = row(3, "Infrastructure and\nEquipment", "164,361,448", "155,289,832")
    education = row(4, "ECDE", "74,099,220", "35,795,680")
    roads = row(3, "Transport (Including\nfuel level, General\nAdministration &\nSupport Services)", "930,988,321", "705,280,766")
    label = "Sub-Programme Approved Estimates Actual Expenditure as of 30th June, 2026"

    def page(visible, tables=()):
        return SimpleNamespace(extract_text=lambda: visible, extract_tables=lambda: tables)

    return {
        1: page("County Government of Nyandarua\n2025/26 FY Fourth Quarter Budget Implementation Report\n"
                "Implementation status as at 30th June 2026"),
        19: page("Table 9: summary of expenditures\nExpenditure in Kes.\n"
                 "Table 10: Budget Execution By Programmes and Sub-Programmes Report As At 30th June 2026 (Fy 2025-26)\n"
                 "Recurrent Development Recurrent Development", [[summary]]),
        22: page(label, [[health, education]]),
        24: page(label, [[roads, executive]]),
    }


def test_nyandarua_reads_one_complete_development_example_per_service(nyandarua_pages):
    from seeding.county_service_sources import _nyandarua, reviewed_nyandarua_manifest

    rows = _nyandarua(nyandarua_pages)
    assert reviewed_nyandarua_manifest(rows)
    assert [row["service"] for row in rows] == ["health", "education", "roads"]
    assert {row["actual_basis"] for row in rows} == {"county_reported_development"}
    assert [row["locator"]["page"] for row in rows] == [22, 22, 24]
    assert [row["actual_expenditure_kes"] for row in rows] == [155_289_832, 35_795_680, 705_280_766]


def test_nyandarua_preserves_printed_zero_and_refuses_missing_or_wrong_period(nyandarua_pages):
    from seeding.county_service_sources import _nyandarua, reviewed_nyandarua_manifest

    table = nyandarua_pages[22].extract_tables()[0]
    table[1][16] = "0"
    mutated = _nyandarua(nyandarua_pages)
    assert mutated[1]["actual_expenditure_kes"] == 0
    assert not reviewed_nyandarua_manifest(mutated)

    table[1][16] = "-"
    with pytest.raises(ValueError, match="missing or malformed"):
        _nyandarua(nyandarua_pages)

    table[1][16] = "35,795,680"
    nyandarua_pages[22].extract_text = lambda: "Sub-Programme Approved Estimates Actual Expenditure as of 31st March, 2026"
    with pytest.raises(ValueError, match="period, column, units or basis changed"):
        _nyandarua(nyandarua_pages)


def test_nyandarua_refuses_development_columns_that_do_not_reconcile(nyandarua_pages):
    from seeding.county_service_sources import _nyandarua

    nyandarua_pages[24].extract_tables()[0][1][16] = "1,814,667,437"
    with pytest.raises(ValueError, match="development columns disagree"):
        _nyandarua(nyandarua_pages)


@pytest.fixture
def nyeri_pages():
    from hashlib import file_digest
    import os
    from pathlib import Path

    import pdfplumber

    from seeding.county_service_sources import NYERI

    location = os.environ.get("NYERI_FIXTURE_PDF")
    if not location:
        pytest.skip("Set NYERI_FIXTURE_PDF to the exact approved Nyeri CBROP PDF")
    path = Path(location)
    with path.open("rb") as body:
        assert file_digest(body, "sha256").hexdigest() == NYERI.sha256
    with pdfplumber.open(path) as pdf:
        yield {number: pdf.pages[number - 1] for number in NYERI.pages}


def test_nyeri_keeps_three_disclosed_table_6_rows_and_the_table_5_comparison(nyeri_pages):
    from seeding.county_service_sources import NYERI, _nyeri, reviewed_public_manifest

    rows = _nyeri(nyeri_pages)
    assert reviewed_public_manifest(NYERI, rows)
    assert [row["service"] for row in rows] == ["health", "education", "roads"]
    assert [row["locator"]["page"] for row in rows] == [21, 23, 24]
    assert [row["approved_budget_kes"] for row in rows] == [3_100_995_754, 136_658_365, 440_328_094]
    assert [row["actual_expenditure_kes"] for row in rows] == [3_004_306_202, 37_392_818, 373_314_820]
    assert rows[0]["development_actual_comparison"] == {
        "table": "Table 5", "page": 18, "reported_kes": 248_053_651, "difference_kes": 2,
    }
    assert {row["coverage"] for row in rows} == {"selected_county_programme"}


def test_nyeri_refuses_a_missing_cell_wrong_period_or_changed_comparator(nyeri_pages, monkeypatch):
    from seeding.county_service_sources import _nyeri, _words

    pages = nyeri_pages.copy()
    original = pages[18]
    tables = original.extract_tables()
    comparison = next(row for row in tables[5] if _words(row[0]) == "health services and public health")
    comparison[5] = "248,053,650"
    pages[18] = SimpleNamespace(extract_text=original.extract_text, extract_tables=lambda: tables)
    with pytest.raises(ValueError, match="comparison changed"):
        _nyeri(pages)

    pages = nyeri_pages.copy()
    original = pages[23]
    tables = original.extract_tables()
    ecde = next(row for row in tables[0] if _words(row[3]) == "ecde manage ment")
    ecde[15] = "-"
    pages[23] = SimpleNamespace(extract_text=original.extract_text, extract_tables=lambda: tables)
    with pytest.raises(ValueError, match="missing or malformed"):
        _nyeri(pages)

    with monkeypatch.context() as context:
        context.setattr(nyeri_pages[19], "extract_text", lambda: "Table 6 FY 2024/25")
        with pytest.raises(ValueError, match="period, column, units or basis changed"):
            _nyeri(nyeri_pages)


def test_nyeri_different_pdf_response_cannot_supply_the_approved_manifest(tmp_path):
    import httpx
    from seeding.config import SeedingSettings
    from seeding.county_service_sources import NYERI, acquire
    from seeding.http_client import SeedingHttpClient
    from services.receipt_store import LocalReceiptStore

    returned = b"%PDF-1.7\nDifferent immutable edition\n%%EOF"
    transport = httpx.MockTransport(lambda request: httpx.Response(200, content=returned))
    with SeedingHttpClient(SeedingSettings(), client=httpx.Client(transport=transport),
                           receipt_store=LocalReceiptStore(tmp_path / "receipts")) as client:
        with pytest.raises(ValueError, match="edition authentication failed"):
            list(acquire(client, tmp_path, (NYERI,)))


def test_nyeri_receipt_rejects_draft_locator_even_with_the_reviewed_observations(nyeri_pages):
    from seeding.county_service_sources import NYERI, PARSER, _nyeri, reviewed_public_receipt

    receipt = {
        "parser_version": PARSER,
        "source_kind": "pdf",
        "status": 200,
        "request_url": NYERI.url,
        "response_url": NYERI.url,
        "byte_size": NYERI.size,
        "digest": NYERI.sha256,
        "storage_key": NYERI.sha256,
        "byte_check": {"status": "matched", "sha256": NYERI.sha256},
        "observations": _nyeri(nyeri_pages),
    }
    assert reviewed_public_receipt(NYERI, receipt)
    receipt["response_url"] = (
        "https://www.nyeri.go.ke/wp-content/uploads/2026/07/"
        "Draft-Fourth-Quarter-Budget-Implementation-and-Project-Status-Report-2025-2026.pdf"
    )
    assert not reviewed_public_receipt(NYERI, receipt)


@pytest.fixture
def makueni_cbrop_pages():
    from hashlib import file_digest
    import os
    from pathlib import Path

    import pdfplumber

    from seeding.county_service_sources import MAKUENI_CBROP

    location = os.environ.get("MAKUENI_CBROP_FIXTURE_PDF")
    if not location:
        pytest.skip("Set MAKUENI_CBROP_FIXTURE_PDF to the exact October submission")
    path = Path(location)
    with path.open("rb") as body:
        assert file_digest(body, "sha256").hexdigest() == MAKUENI_CBROP.sha256
    with pdfplumber.open(path) as pdf:
        yield {number: pdf.pages[number - 1] for number in MAKUENI_CBROP.pages}


def test_makueni_cbrop_publishes_three_named_programmes_and_separate_road_comparison(makueni_cbrop_pages):
    from seeding.county_service_sources import MAKUENI_CBROP, _makueni_cbrop, reviewed_public_manifest

    rows = _makueni_cbrop(makueni_cbrop_pages)
    assert reviewed_public_manifest(MAKUENI_CBROP, rows)
    assert [row["published_scope"] for row in rows] == [
        "Preventive and promotive health care services", "Early childhood development education", "Road Transport",
    ]
    assert [row["approved_budget_kes"] for row in rows] == [260_182_627, 210_650_739, 495_409_946]
    assert [row["actual_expenditure_kes"] for row in rows] == [257_298_783, 193_489_165, 394_425_388]
    assert {row["actual_basis"] for row in rows} == {"county_reported"}
    assert {row["as_at"] for row in rows} == {"2026-06-30"}
    assert {(row["locator"]["table"], row["locator"]["page"]) for row in rows} == {("Table 7", 26)}
    assert all("approved_budget_comparison" not in row for row in rows)


def test_makueni_cbrop_refuses_changed_cells_scope_and_receipt_locator(makueni_cbrop_pages):
    from copy import deepcopy

    from seeding.county_service_sources import MAKUENI_CBROP, _makueni_cbrop, _words, reviewed_public_manifest

    rows = _makueni_cbrop(makueni_cbrop_pages)
    altered = deepcopy(rows)
    altered[0]["locator"]["page"] = 29
    assert not reviewed_public_manifest(MAKUENI_CBROP, altered)

    pages = makueni_cbrop_pages.copy()
    original = pages[26]
    tables = original.extract_tables()
    road = next(row for row in tables[0] if _words(row[1]) == "road transport")
    road[16] = "366,704,041"
    pages[26] = SimpleNamespace(extract_text=original.extract_text, extract_tables=lambda: tables)
    assert not reviewed_public_manifest(MAKUENI_CBROP, _makueni_cbrop(pages))

    road[4] = "SP2.1 : Public works"
    with pytest.raises(ValueError, match="programme scope changed"):
        _makueni_cbrop(pages)


def test_makueni_cbrop_refuses_actuals_with_wrong_reporting_date(makueni_cbrop_pages):
    from seeding.county_service_sources import _makueni_cbrop

    pages = makueni_cbrop_pages.copy()
    original = pages[26]
    pages[26] = SimpleNamespace(
        extract_text=lambda: original.extract_text().replace("June 2026", "March 2026"),
        extract_tables=original.extract_tables,
    )
    with pytest.raises(ValueError, match="period, column, units or basis changed"):
        _makueni_cbrop(pages)


@pytest.mark.parametrize("april_response", ["exact", "unavailable", "changed"])
def test_makueni_publication_acquires_and_binds_the_approved_budget_companion(tmp_path, april_response):
    from copy import deepcopy
    import os
    from pathlib import Path

    import httpx

    from seeding.config import SeedingSettings
    from seeding.county_service_sources import (
        MAKUENI_CBROP, MAKUENI_PBB, MAKUENI_PUBLICATION, acquire, reviewed_public_receipt,
    )
    from seeding.http_client import SeedingHttpClient
    from services.county_service_programmes import _with_makueni_budget_comparison
    from services.receipt_store import LocalReceiptStore

    october = os.environ.get("MAKUENI_CBROP_FIXTURE_PDF")
    april = os.environ.get("MAKUENI_PBB_FIXTURE_PDF")
    if not october or not april:
        pytest.skip("Set MAKUENI_CBROP_FIXTURE_PDF and MAKUENI_PBB_FIXTURE_PDF to the two exact PDFs")
    expected = {MAKUENI_CBROP.url: Path(october).read_bytes(), MAKUENI_PBB.url: Path(april).read_bytes()}
    seen = []

    def serve(request):
        url = str(request.url)
        seen.append(url)
        if url == MAKUENI_PBB.url and april_response == "unavailable":
            return httpx.Response(404)
        body = expected[url]
        if url == MAKUENI_PBB.url and april_response == "changed":
            body = body[:-1] + bytes([body[-1] ^ 1])
        return httpx.Response(200, content=body, headers={"Content-Type": "application/pdf"})

    store = LocalReceiptStore(tmp_path / "receipts")
    with SeedingHttpClient(SeedingSettings(), client=httpx.Client(transport=httpx.MockTransport(serve)),
                           receipt_store=store) as client:
        entries = acquire(client, tmp_path, MAKUENI_PUBLICATION)
        october_edition, october_receipt = next(entries)
        assert october_edition == MAKUENI_CBROP and reviewed_public_receipt(october_edition, october_receipt)
        observations = october_receipt["observations"]
        assert _with_makueni_budget_comparison(observations, None) is None
        with pytest.raises(ValueError, match="complete reviewed county service edition inventory"):
            register(None, [(october_edition, october_receipt)])
        if april_response == "unavailable":
            with pytest.raises(httpx.HTTPStatusError):
                next(entries)
        elif april_response == "changed":
            with pytest.raises(ValueError, match="edition authentication failed"):
                next(entries)
        else:
            april_edition, april_receipt = next(entries)
            assert april_edition == MAKUENI_PBB and reviewed_public_receipt(april_edition, april_receipt)
            assert april_receipt["storage_key"] == MAKUENI_PBB.sha256
            with pytest.raises(StopIteration):
                next(entries)
            rows = _with_makueni_budget_comparison(observations, april_receipt["observations"])
            assert rows[2]["approved_budget_comparison"] == {
                "url": MAKUENI_PBB.url, "sha256": MAKUENI_PBB.sha256, "page": 104,
                "table": "Section 12.6 programme summary", "reported_kes": 495_449_946, "difference_kes": 40_000,
            }
            for field, value in [("page", 22), ("table", "Table 4")]:
                mutated = deepcopy(april_receipt)
                mutated["observations"][2]["locator"][field] = value
                assert not reviewed_public_receipt(april_edition, mutated)
            mutated = deepcopy(april_receipt)
            mutated["observations"][2]["approved_budget_kes"] += 1
            assert not reviewed_public_receipt(april_edition, mutated)
    assert seen == [MAKUENI_CBROP.url, MAKUENI_PBB.url]
