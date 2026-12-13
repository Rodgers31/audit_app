"""Read the exact reviewed CoB original estimates and Treasury paid debt-service table."""

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from hashlib import file_digest, sha256
import json
from pathlib import Path
import re
from typing import NamedTuple

from services.response_receipts import acquisition_is_intact, capture_local_bytes, copy_receipt, seal_receipt

PARSER = "fiscal-history-measures-v1"
GROSS_BASIS = "cob_gross"
SERVICE_BASIS = "total_debt_service_interest_and_principal"
COB = "Office of the Controller of Budget"
TREASURY = "The National Treasury"
PAID_SERVICE_PERIODS = ("FY 2023/24", "FY 2024/25", "FY 2025/26")
_PAID_SERVICE_COLUMNS = ("FY 2022/23", *PAID_SERVICE_PERIODS)
DEBT_NOTE = "Table 4 note (PDF p.35): domestic principal excludes Treasury bill redemptions."


@dataclass(frozen=True)
class Edition:
    url: str
    sha256: str
    size: int
    title: str
    publisher: str
    page: int
    table: str
    manifest_sha256: str


def _cob(slug, identifier, sha256, size, title, page, table, manifest_sha256):
    return Edition(
        f"https://cob.go.ke/download/{slug}/?wpdmdl={identifier}",
        sha256, size, title, COB, page, table, manifest_sha256,
    )


BUDGETS = {
    "FY 2022/23": _cob(
        "national-government-budget-implementation-review-report-for-the-first-three-months-of-fy-2022-23",
        15802, "91ac629404f4cb3ffbc2482386e1907d198ae4e75dd4235239df7bb409a4ae05", 3531490,
        "National Government Budget Implementation Review Report, FY 2022/23 First Three Months (November 2022)",
        36, "Table 3.1",
        "70896c81050fddb87a32163258a20058cd1d51e715bfd3dbd5139e6391cd53c6",
    ),
    "FY 2023/24": _cob(
        "national-government-budget-implementation-review-report-first-three-months-fy-2023-24",
        15997, "f602c3682ce1344a0093a7aa157b9353b51bfb589fa75416be7034dd3af09e0f", 6559633,
        "National Government Budget Implementation Review Report, FY 2023/24 First Three Months (November 2023)",
        39, "Table 3.2",
        "b127138a10acdd3d213fca4922eb0ead0def77bbf354ed434ccb92e404fbce1e",
    ),
    "FY 2024/25": _cob(
        "national-government-budget-implementation-review-report-fy-2024-2025",
        16252, "a99fff8ec4cbd9a024c4d79267a3f9b0f4e69f8d1ef38c61979af0c6e4b29a19", 15791559,
        "National Government Budget Implementation Review Report, FY 2024/25 (August 2025)",
        54, "Table 3.2",
        "0cd5c631f71be8f676f02b8b09740a74cd809ae0e216dcd2d93efa71322a53c1",
    ),
    "FY 2025/26": _cob(
        "national-government-budget-implementation-review-report-first-three-months-fy-2025-2026",
        16327, "7361a3bc5d3fbabc0abc175dc5a6a898eb1a54b318482b5fa984b7abb2b550e4", 13503733,
        "National Government Budget Implementation Review Report, FY 2025/26 First Three Months (November 2025)",
        49, "Article 223 table",
        "41ea4adac00dd7ad783bb0e0e5e786115f0f501d87e7bdbd357beb219fdd683b",
    ),
}
TREASURY_EDITION = Edition(
    url="https://www.treasury.go.ke/sites/default/files/Annual%20Debt%20Management%20Reports%202025-2026.pdf",
    sha256="169db86cc5fe4ae00bccefd5e030a37a9f5126a5010f20dd16d07cdcb13dd85f",
    size=2_968_132,
    title="Annual Public Debt Management Report FY 2025/2026",
    publisher=TREASURY,
    page=34,
    table="Table 4",
    manifest_sha256="4b9920a94f1d0f7878a1fcf727e404c39987dd5609d480e08fac9dc8523e06a3",
)
EDITIONS = (*BUDGETS.values(), TREASURY_EDITION)
CABRI_REVIEWED_COPY = (
    "https://www.cabri-sbo.org/uploads/bia/"
    "Kenya_2022_Execution_External_InYearReport_OfficeOfTheControllerOfBudget_EACCOMESAIGAD_English_ac4ddb.pdf"
)


@dataclass(frozen=True)
class ReviewedCoBCopy:
    number: str
    edition: Edition
    acquisition_sha256: str
    started_at: str
    completed_at: str
    retained_manifest: str
    companion_pages: tuple[int, ...] = ()

    @property
    def parser_version(self):
        return f"{PARSER}/retained-cob-{self.number}"

    def historical_acquisition(self):
        return {
            "receipt_sha256": self.acquisition_sha256,
            "url": self.edition.url,
            "status": 200,
            "media": "application/pdf",
            "started_at": self.started_at,
            "completed_at": self.completed_at,
            "sha256": self.edition.sha256,
            "byte_size": self.edition.size,
        }


_COB_2026_12_12_ACQUISITION = "bab5c3be96edc76cb7a027d86543b3d9443167d3e7e32a709db38175154b0048"
REVIEWED_COB_COPIES = (
    ReviewedCoBCopy(
        "15997", BUDGETS["FY 2023/24"],
        "561950e949613fcf6306ab22f33a982b77eafb65897ecfb6857569c0c8534f21",
        "2026-12-12T18:15:05.399452+00:00", "2026-12-12T18:15:48.938915+00:00",
        "eeb1193e69b2e867ec780e6c3860dd4d73f638c234f92a75a0dfb8221ba24e4e",
    ),
    ReviewedCoBCopy(
        "16252", BUDGETS["FY 2024/25"], _COB_2026_12_12_ACQUISITION,
        "2026-12-12T18:10:30.597960+00:00", "2026-12-12T18:11:05.130471+00:00",
        "ec8a2e5291ace10ffd50c09e7e1d6bed0e1ee2e3e8ab7b083ed1c6c563f840d5",
    ),
    ReviewedCoBCopy(
        "16327", BUDGETS["FY 2025/26"], _COB_2026_12_12_ACQUISITION,
        "2026-12-12T18:11:05.130527+00:00", "2026-12-12T18:11:26.639433+00:00",
        "13904d01c550d1ee96bed8250812c5d84b5fafcd305f1a64e59dc4b2e4cc5f8d",
        companion_pages=(52,),
    ),
)
_COB_COPY_BY_EDITION = {copy.edition: copy for copy in REVIEWED_COB_COPIES}
REVIEWED_HISTORY_PARSERS = (PARSER, *(copy.parser_version for copy in REVIEWED_COB_COPIES))
RETAINED_15997 = REVIEWED_COB_COPIES[0].edition
RETAINED_15997_PARSER = REVIEWED_COB_COPIES[0].parser_version


_AMOUNT = r"(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?"


class ReadValue(NamedTuple):
    period: str
    field: str
    vintage: str
    basis: str
    raw: Decimal
    unit: str
    precision: int
    column: str


def _money_row(text, label, index):
    matches = re.findall(rf"^{label}[ \t]+({_AMOUNT}(?:[ \t]+{_AMOUNT})*)", text, re.M)
    if len(matches) != 1:
        raise ValueError(f"Missing or ambiguous fiscal row: {label}")
    tokens = matches[0].split()
    if index >= len(tokens):
        raise ValueError(f"Missing fiscal column: {label}")
    return Decimal(tokens[index].replace(",", ""))


def _balanced(whole, components, maximum_difference):
    if abs(whole - sum(components)) > maximum_difference:
        raise ValueError("Printed fiscal components do not reconcile")


def read_original_budget(year, cover, page, companion=""):
    edition = BUDGETS[year]
    expanded = f"{year[3:7]}/20{year[-2:]}"
    if not any(label in cover for label in (year[3:], expanded)):
        raise ValueError("CoB report fiscal-year cover changed")
    quarter_rows = {"FY 2022/23": "NG Total", "FY 2023/24": "Sub-totals"}
    if year in quarter_rows:
        caption = f"{edition.table}: Overall Budget Performance"
        if caption not in page or year not in page or "(Kshs. Bn)" not in page:
            raise ValueError("CoB original estimate table identity changed")
        table = page.split(caption, 1)[1]
        header = table.split("Recurrent", 1)[0]
        if "Gross" not in header or "Net esti-" not in header or header.index("Gross") > header.index("Net esti-"):
            raise ValueError("CoB original gross column changed")
        value = _money_row(table, quarter_rows[year], 0)
        recurrent = _money_row(table, "Recurrent", 0)
        mda = _money_row(table, r": MDAs", 0)
        cfs = _money_row(table, r": CFS", 0)
        table = re.sub(r"(?m)^Develop-\n([0-9].*)\nment$", r"Development \1", table)
        development = _money_row(table, "Development", 0)
        _balanced(recurrent, (mda, cfs), Decimal("0.02"))
        _balanced(value, (recurrent, development), Decimal("0.02"))
        unit, precision = "billion_KES", 10_000_000
        column = f"{year} Gross estimates, National Government subtotal"
    elif year == "FY 2024/25":
        if (
            "Table 3.2: Changes in Budgetary Allocation in FY 2024/2025" not in page
            or "FY 2024/2025 (Kshs. Billion)" not in page
            or "ORIGINAL ESTIMATES REVISED ESTIMATES I" not in page
            or "Net A.I.A Gross" not in page
        ):
            raise ValueError("CoB original gross column changed")
        table = page.split("ORIGINAL ESTIMATES", 1)[1].split("Source: National Treasury", 1)[0]
        lines = table.splitlines()
        total_index = lines.index("Total")
        value = _money_row("Total " + lines[total_index - 1], "Total", 2)
        _balanced(value, (_money_row(table, "Recurrent", 2), _money_row(table, "Development", 2)), Decimal("0.02"))
        _balanced(_money_row(table, "Recurrent", 2), (
            _money_row(table, "MDAs", 2), _money_row(table, "CFS", 0),
        ), Decimal("0.02"))
        unit, precision = "billion_KES", 10_000_000
        column = "Original Estimates / Gross, Total"
    else:
        if (
            "Total Issues Under Article 223" not in page
            or "FY 2025/26" not in companion or "Original" not in companion
            or "Table 3.1: Overall Budget Performance" not in companion
            or "(Kshs. Bn)" not in companion
        ):
            raise ValueError("CoB original gross estimate context changed")
        value = _money_row(page, "Total Gross Estimates", 0)
        table = companion.split("Table 3.1: Overall Budget Performance", 1)[1]
        if "Gross" not in table.split("Recurrent", 1)[0]:
            raise ValueError("CoB original gross column changed")
        rounded = _money_row(table, "Total", 0)
        recurrent = _money_row(table, "Recurrent", 0)
        _balanced(rounded, (recurrent, _money_row(table, "Development", 0)), Decimal("0.02"))
        _balanced(recurrent, (_money_row(table, ": MDAs", 0), _money_row(table, ": CFS", 0)), Decimal("0.02"))
        _balanced(value / Decimal(10**9), (rounded,), Decimal("0.005"))
        unit, precision = "KES", 1
        column = "Total Gross Estimates (KES); original gross estimates also shown on PDF p.52"
    return ReadValue(year, "appropriated_budget", "Approved", GROSS_BASIS, value, unit, precision, column)


def read_paid_debt_service(cover, page, notes):
    heading = "Table 4: Trend in Public Debt Service (FY 2021/22 – FY 2025/26) (KSh Million)"
    if ("ANNUAL PUBLIC DEBT MANAGEMENT REPORT" not in cover or "2025/2026" not in cover
            or heading not in page
            or "FY FY 2022/23 FY2023/24 FY 2024/25 FY 2025/26*\n2021/22" not in page
            or "*Domestic Principal excludes Treasury Bills Redemptions" not in notes):
        raise ValueError("APDMR debt-service period, units or scope changed")
    table = page.split(heading)[1].split("Memorandum items", 1)[0]
    results = []
    for column, year in enumerate(_PAID_SERVICE_COLUMNS, 1):
        amount = _money_row(table, "Total Debt Service", column)
        external = _money_row(table, "External Debt Service", column)
        domestic = _money_row(table, "Domestic Debt", column)
        external_interest = _money_row(table, "External Interest", column)
        domestic_interest = _money_row(table, "Domestic Interest", column)
        _balanced(amount, (external, domestic), Decimal(1))
        _balanced(external, (_money_row(table, "External Principal", column), external_interest), Decimal(1))
        _balanced(domestic, (_money_row(table, "Domestic Principal", column), domestic_interest), Decimal(1))
        _balanced(_money_row(table, "Total interest", column), (external_interest, domestic_interest), Decimal(1))
        results.append(ReadValue(
            year, "debt_service_cost", "Actual", SERVICE_BASIS, amount, "million_KES", 1_000_000,
            f"{year}{'*' if year == 'FY 2025/26' else ''} Total Debt Service. {DEBT_NOTE}",
        ))
    return results


def _read_pdf(path, edition):
    import pdfplumber

    with pdfplumber.open(path) as pdf:
        def text(page_number):
            if page_number > len(pdf.pages):
                raise ValueError("Reviewed fiscal PDF page is missing")
            return pdf.pages[page_number - 1].extract_text() or ""
        if edition == TREASURY_EDITION:
            return read_paid_debt_service(text(1), text(edition.page), text(35))
        year = next(year for year, source in BUDGETS.items() if source == edition)
        return [read_original_budget(year, text(1), text(edition.page), text(52) if year == "FY 2025/26" else "")]


def _observation(value, edition):
    factor = {"KES": 1, "million_KES": 10**6, "billion_KES": 10**9}[value.unit]
    return {
        "version": 1,
        "source_kind": "pdf",
        "identity": {"measure": value.field, "entity_id": None, "geography": "KEN",
                     "period": value.period, "unit": "KES", "basis": value.basis,
                     "dimensions": {"vintage": value.vintage}},
        "raw_value": str(value.raw),
        "raw_unit": value.unit,
        "value": str(int(value.raw * factor)),
        "unit": "KES",
        "locator": {"page": edition.page, "table": edition.table, "cell": value.column},
        "transformation": {"operation": "multiply", "factor": str(factor)},
        "checks": dict.fromkeys(("identity", "value", "transport", "bytes", "locator"), True),
        "reconciliation": {"status": "matched", "reason": "original gross or paid-service components at printed precision"},
        "precision_kes": value.precision,
    }


def manifest_digest(observations):
    return sha256(json.dumps(observations, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def reviewed_15997_acquisition():
    return _COB_COPY_BY_EDITION[RETAINED_15997].historical_acquisition()


def retained_cob_copy(edition, receipt):
    if isinstance(receipt, dict) and receipt.get("acquisition_kind") == "local_cached_bytes":
        return _COB_COPY_BY_EDITION.get(edition)
    return None


def reviewed_manifest(edition, receipt):
    copy = retained_cob_copy(edition, receipt)
    return copy.retained_manifest if copy else edition.manifest_sha256


def _reviewed_transport_matches(copy, acquisition):
    if len(acquisition) > 8192 or sha256(acquisition).hexdigest() != copy.acquisition_sha256:
        return False
    edition = copy.edition
    rows = [row for row in json.loads(acquisition) if row.get("id") == copy.number]
    expected = {
        "url": edition.url, "title": edition.title,
        "request_started_utc": copy.started_at, "request_ended_utc": copy.completed_at,
        "status": 200, "media": "application/pdf", "exact_response_url": True, "outcome": "exact_match",
        "expected_bytes": edition.size, "observed_bytes": edition.size,
        "expected_sha256": edition.sha256, "observed_sha256": edition.sha256,
        "physical_page": edition.page, "table": edition.table, "companion_pages": list(copy.companion_pages),
        "manifest": edition.manifest_sha256, "custody": f"{copy.number}.pdf",
    }
    return len(rows) == 1 and all(rows[0].get(key) == value for key, value in expected.items())


def capture_reviewed_cob_copy(edition, pdf_path, acquisition_path, staged_pdf, store):
    copy = _COB_COPY_BY_EDITION.get(edition)
    if copy is None:
        raise ValueError("CoB edition is not enrolled for retained custody")
    if not pdf_path.is_file() or not acquisition_path.is_file():
        raise ValueError(f"Both reviewed CoB {copy.number} custody files are required")
    with acquisition_path.open("rb") as stream:
        acquisition = stream.read(8193)
    if not _reviewed_transport_matches(copy, acquisition):
        raise ValueError(f"CoB {copy.number} historical acquisition record does not match the reviewed receipt")
    with pdf_path.open("rb") as stream:
        body = stream.read(edition.size + 1)
    if (len(body) != edition.size or not body.startswith(b"%PDF-")
            or sha256(body).hexdigest() != edition.sha256):
        raise ValueError(f"CoB {copy.number} retained bytes do not match the reviewed original")
    staged_pdf.write_bytes(body)
    return copy_receipt(
        capture_local_bytes(body, store, url=edition.url), parser_version=copy.parser_version,
    )


def acquisition_matches(edition, receipt):
    """Verify a factual custody origin independently of the canonical citation."""
    if not isinstance(receipt, dict) or not isinstance(check := receipt.get("byte_check"), dict):
        return False
    origin = receipt.get("request_url")
    allowed_copy = edition == BUDGETS["FY 2022/23"] and origin == CABRI_REVIEWED_COPY
    if (
        (origin != edition.url and not allowed_copy)
        or receipt.get("request") != {"method": "GET", "url": origin}
        or receipt.get("response_url") != origin or receipt.get("source_kind") != "pdf"
        or receipt.get("digest") != edition.sha256 or receipt.get("byte_size") != edition.size
        or receipt.get("storage_key") != edition.sha256
        or check.get("status") != "matched" or check.get("sha256") != edition.sha256
    ):
        return False
    if copy := retained_cob_copy(edition, receipt):
        return (
            receipt.get("parser_version") == copy.parser_version
            and all(receipt.get(field) is None for field in ("status", "acquired_at", "content_type"))
            and receipt.get("digest_scope") == "response.content"
        )
    if receipt.get("status") != 200 or receipt.get("acquisition_kind") is not None:
        return False
    if not allowed_copy:
        return True
    try:
        acquired = datetime.fromisoformat(receipt["acquired_at"])
    except (KeyError, TypeError, ValueError):
        return False
    return (
        acquired.utcoffset() is not None and receipt.get("digest_scope") == "decoded_stream_body"
        and str(receipt.get("content_type") or "").partition(";")[0].strip().lower() == "application/pdf"
    )


def acquire_history(client, directory: Path, *, reviewed_cabri_copy=False, retained_cob=None):
    """Retain the full editions and seal the approved observations."""

    for index, edition in enumerate(EDITIONS):
        path = directory / f"{index}.pdf"
        origin = CABRI_REVIEWED_COPY if reviewed_cabri_copy and edition == BUDGETS["FY 2022/23"] else edition.url
        if retained_cob is not None and edition in retained_cob:
            path, receipt = retained_cob[edition]
        else:
            client.download_to_file(origin, path, max_seconds=100, max_bytes=edition.size)
            receipt = client.download_receipt(origin)
        with path.open("rb") as pdf:
            measured = file_digest(pdf, "sha256").hexdigest()
        if (measured != edition.sha256 or not acquisition_is_intact(receipt)
                or not acquisition_matches(edition, receipt) or receipt.get("request_url") != origin):
            raise ValueError(f"Reviewed source acquisition refused: {edition.title}")
        values = _read_pdf(path, edition)
        if edition == TREASURY_EDITION:
            # The original also reports FY 2022/23, whose accepted edition remains preliminary.
            if tuple(value.period for value in values) != _PAID_SERVICE_COLUMNS:
                raise ValueError("Unexpected APDMR debt-service table periods")
            values = values[1:]
        observations = [_observation(value, edition) for value in values]
        if manifest_digest(observations) != edition.manifest_sha256:
            raise ValueError(f"Parsed fiscal history observations differ from the reviewed cells: {edition.title}")
        if copy := retained_cob_copy(edition, receipt):
            observations[0]["checks"]["transport"] = False
            if manifest_digest(observations) != copy.retained_manifest:
                raise ValueError(f"Retained CoB {copy.number} observations differ from the reviewed manifest")
            yield edition, seal_receipt(receipt, observations)
        else:
            yield edition, seal_receipt(copy_receipt(receipt, parser_version=PARSER), observations)
