"""Independent cell checks for the supported KRA annual dashboard and PDF layout."""

from dataclasses import dataclass
from decimal import Decimal
from io import BytesIO
import re
from typing import Literal
from urllib.parse import urlsplit

from services.response_receipts import copy_receipt, receipt_is_sealed, response_receipt, seal_receipt

from .kra_discovery import ANNUAL_TOTALS, CUSTOMS_HEAD, PUBLISHED_HEADS, fy_from_text

NAMES = (*PUBLISHED_HEADS, *ANNUAL_TOTALS)


@dataclass(frozen=True)
class _NormalizedBox:
    left: float
    top: float
    right: float
    bottom: float


@dataclass(frozen=True)
class _PdfCell:
    name: str
    page: int
    label: str
    box: _NormalizedBox
    unit_marker: str
    text_marker: str


# Physical pages and normalized rectangles in the KRA annual performance
# report layout first published for FY 2025/26. Targets, prior-year results
# and comparisons live in separate columns on each page.
_PDF_CELLS = (
    _PdfCell(ANNUAL_TOTALS[0], 3, "Revenue collected",
             _NormalizedBox(.14, .32, .36, .76), "TRILLION", "COLLECTED"),
    _PdfCell(ANNUAL_TOTALS[1], 10, "Exchequer Revenue, current year collected",
             _NormalizedBox(.43, .32, .59, .66), "T", "Collected"),
    _PdfCell(ANNUAL_TOTALS[2], 11, "Agency Revenue, current year collected",
             _NormalizedBox(.50, .22, .64, .48), "BILLION", "COLLECTED"),
    _PdfCell(CUSTOMS_HEAD, 12, "Customs Revenue, collected",
             _NormalizedBox(.49, .22, .62, .39), "BILLION", "COLLECTED"),
    _PdfCell("PAYE", 13, "Key Tax Heads, PAYE collected",
             _NormalizedBox(.05, .26, .192, .61), "BILLION", "PAYE"),
    _PdfCell("VAT", 13, "Key Tax Heads, Domestic VAT collected",
             _NormalizedBox(.22, .26, .36, .61), "BILLION", "VAT"),
    _PdfCell("Corporation Tax", 13, "Key Tax Heads, Corporation Tax collected",
             _NormalizedBox(.36, .26, .51, .61), "BILLION", "Corporation"),
    _PdfCell("Excise Duty", 13, "Key Tax Heads, Domestic Excise collected",
             _NormalizedBox(.675, .26, .80, .61), "BILLION", "Excise"),
)
_COLLECTED_TOP = {
    3: ("PERFORMANCE AT A GLANCE", .60, .70),
    10: ("Exchequer Revenue", .54, .59),
    11: ("Agency Revenue", .40, .43),
    12: ("Customs & Domestic Revenue Performance", .29, .33),
    13: ("Performance of Key Tax Heads", .51, .55),
}
_DECIMAL_TOKEN = re.compile(r"[0-9]+(?:,[0-9]{3})*\.[0-9]{3}")


def annual_pdf_url(url):
    if not isinstance(url, str):
        return False
    parsed = urlsplit(url)
    return (
        parsed.scheme == "https" and parsed.netloc == "www.kra.go.ke"
        and not parsed.query and not parsed.fragment
        and re.fullmatch(r"/images/publications/[A-Za-z0-9_.%-]+\.pdf", parsed.path) is not None
    )


@dataclass(frozen=True)
class ReviewedCorrection:
    fiscal_year: str
    prior_amount_digest: str
    new_dashboard_digest: str
    new_report_digest: str
    authority_url: str
    authority_digest: str
    measures: tuple[str, ...]


# Add an entry only after reading a dated KRA correction or supersession
# that identifies the changed measures and the editions it replaces.
# KRA has issued no verified precedence decision for the FY 2025/26 pair.
REVIEWED_CORRECTIONS: tuple[ReviewedCorrection, ...] = ()


def extract_pdf_cells(content: bytes, fiscal_year: str) -> dict:
    import pdfplumber

    with pdfplumber.open(BytesIO(content)) as pdf:
        if not 13 <= len(pdf.pages) <= 40:
            return {}
        cover = pdf.pages[0].extract_text() or ""
        if "REVENUE PERFORMANCE" not in " ".join(cover.split()) or fy_from_text(cover) != fiscal_year:
            return {}
        words = {number: pdf.pages[number - 1].extract_words() for number in _COLLECTED_TOP}
        titles = {
            number: " ".join((pdf.pages[number - 1].extract_text() or "").split())
            for number in _COLLECTED_TOP
        }
        for number in (3, 10, 11):
            if fiscal_year != fy_from_text(
                # The current-year column on these pages is checked separately
                # from the cover, including where the page contains a prior FY.
                " ".join(w["text"] for w in words[number] if (
                    (.10 if number == 3 else .42) <= w["x0"] / pdf.pages[number-1].width <= .66
                    and .20 <= w["top"] / pdf.pages[number-1].height <= .46
                ))
            ):
                return {}
        cells = {}
        for cell in _PDF_CELLS:
            number = cell.page
            page = pdf.pages[number - 1]
            heading, value_start, value_end = _COLLECTED_TOP[number]
            if heading not in titles[number] or not .99 < (page.width / page.height) / (4 / 3) < 1.01:
                return {}
            box = cell.box
            inside = [
                word for word in words[number]
                if box.left <= word["x0"] / page.width <= word["x1"] / page.width <= box.right
                and box.top <= word["top"] / page.height <= box.bottom
            ]
            text_tokens = set(w["text"] for w in inside)
            values = [
                w["text"] for w in inside if value_start <= w["top"] / page.height <= value_end
                and _DECIMAL_TOKEN.fullmatch(w["text"])
            ]
            unit = cell.unit_marker
            printed_unit = any(
                w["text"].upper() == unit or (unit == "T" and w["text"].endswith("T") and w["text"] != "TARGET")
                for w in inside
            )
            if cell.text_marker not in text_tokens or not printed_unit or len(values) != 1:
                continue
            cells[cell.name] = {
                "raw_value": values[0].replace(",", ""),
                "raw_unit": "billion_KES" if unit == "BILLION" else "trillion_KES",
                "locator": {"page": number, "cell": cell.label, "edition": fiscal_year},
            }
        return cells


def cell_identity(fiscal_year, name):
    return {
        "measure": "amount_billion_kes", "entity_id": None, "geography": "KEN",
        "period": fiscal_year, "unit": "billion_KES", "basis": "actual",
        "dimensions": {"revenue_type": name, "category": "total" if name in ANNUAL_TOTALS else "tax"},
    }


def dashboard_observations(release):
    return [{
        "identity": cell_identity(release.fiscal_year, name), "locator": figure.locator,
        "raw_value": figure.raw_amount, "raw_unit": "KES",
        "transformation": {"operation": "multiply", "factor": "0.000000001",
                           "rounding": 2, "rounding_mode": "ROUND_HALF_UP"},
    } for name, figure in {**release.heads, **release.totals}.items()
       if figure.raw_amount is not None and figure.locator is not None]


def retained(receipt):
    return (
        receipt_is_sealed(receipt) and receipt.get("status") == 200 and receipt.get("acquired_at")
        and receipt.get("byte_check", {}).get("status") == "matched"
        and receipt["byte_check"].get("sha256") == receipt.get("digest")
    )


@dataclass(frozen=True)
class AnnualArtifacts:
    fiscal_year: str
    source_url: str
    web: dict
    report: dict | None
    correction: ReviewedCorrection | None = None
    correction_receipt: dict | None = None
    web_kind: Literal["dashboard", "press"] = "dashboard"

    def supersedes(self, source, name):
        correction = self.correction
        receipt = self.correction_receipt
        return (
            correction is not None and correction in REVIEWED_CORRECTIONS and retained(receipt)
            and isinstance(source, dict) and source.get("sha256") == correction.prior_amount_digest
            and name in correction.measures and correction.fiscal_year == self.fiscal_year
            and self.web_kind == "dashboard" and correction.new_dashboard_digest == self.web.get("digest")
            and correction.new_report_digest == self.report.get("digest")
            and receipt["request_url"] == receipt["response_url"] == correction.authority_url
            and receipt["digest"] == correction.authority_digest
        )

    def comparisons(self):
        if not retained(self.web) or not retained(self.report):
            return {}
        report_url = self.report.get("response_url")
        if not annual_pdf_url(report_url) or report_url != self.report.get("request_url"):
            return {}
        web_cells = self._cells(self.web)
        pdf_cells = self._cells(self.report)
        result = {}
        for name in web_cells.keys() & pdf_cells.keys():
            web_cell, web_value = web_cells[name]
            pdf_cell, pdf_value = pdf_cells[name]
            result[name] = {
                "status": "matched" if web_value == pdf_value else "disputed",
                self.web_kind: self._public_cell(self.web, web_cell, web_value),
                "report": self._public_cell(self.report, pdf_cell, pdf_value),
            }
        return result

    def _cells(self, receipt):
        result = {}
        duplicates = set()
        for cell in receipt["observations"]:
            identity = cell["identity"]
            name = identity["dimensions"]["revenue_type"]
            if name not in NAMES or identity != cell_identity(self.fiscal_year, name):
                continue
            if name in result:
                duplicates.add(name)
            if cell["locator"].get("edition") != self.fiscal_year:
                continue
            factors = {"KES": Decimal("0.000000001"), "billion_KES": Decimal(1), "trillion_KES": Decimal(1000)}
            value = Decimal(cell["raw_value"]) * factors[cell["raw_unit"]]
            result[name] = cell, value
        return {name: cell for name, cell in result.items() if name not in duplicates}

    @staticmethod
    def _public_cell(receipt, cell, value):
        return {
            "url": receipt["response_url"], "sha256": receipt["digest"], "locator": cell["locator"],
            "amount_billion_kes": format(value.normalize(), "f"), "raw_value": cell["raw_value"],
            "raw_unit": cell["raw_unit"],
        }


def capture_pdf(client, response, fiscal_year, cells):
    receipt = response_receipt(response, getattr(client, "receipt_store", None), source_kind="pdf")
    receipt = copy_receipt(receipt, parser_version="kra-annual-print-layout-v1")
    return seal_receipt(receipt, [
        {"identity": cell_identity(fiscal_year, name), **cell, "transformation": print_transform(cell)}
        for name, cell in cells.items()
    ])


def print_transform(cell):
    return {
        "operation": "multiply", "factor": "1000" if cell["raw_unit"] == "trillion_KES" else "1",
        "rounding": 2, "rounding_mode": "ROUND_HALF_UP",
    }


def print_evidence(record, cell, receipt, *, reconciliation="Checked KRA dashboard and annual PDF agree on this cell."):
    return [{
        "identity": cell_identity(record.fiscal_year, record.revenue_type),
        "version": 1, "source_kind": "pdf", "locator": cell["locator"],
        "raw_value": cell["raw_value"], "raw_unit": cell["raw_unit"],
        "value": str(record.amount_billion_kes), "unit": "billion_KES",
        "transformation": print_transform(cell),
        "_response_receipt": receipt, "receipt": {"digest": receipt["digest"]},
        "checks": dict.fromkeys(("identity", "value", "transport", "bytes", "locator"), True),
        "reconciliation": {"status": "matched", "reason": reconciliation},
    }]
