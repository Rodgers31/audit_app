"""Extract and reconcile the two exact Treasury publisher editions."""

from decimal import Decimal, ROUND_HALF_UP
from hashlib import file_digest
import re

from services.response_receipts import acquisition_is_intact, copy_receipt, seal_receipt
from services.treasury_national_debt import AS_OF, EDITIONS, MONTHLY, PARSER, QEBR, SCOPE, exact_acquisition, read_receipt

_BILLION = 1_000_000_000
_MILLION = 1_000_000
_DECIMAL = r"[0-9]{1,3}(?:,[0-9]{3})*\.[0-9]{2}"
_MILLIONS_ROW = r"([0-9]{1,3}(?:,[0-9]{3})+)"


class TreasuryEditionRefused(ValueError):
    """The source evidence did not support publishing this observation."""


def _require(text, *snippets):
    normalized = " ".join(text.split()).casefold()
    if any(" ".join(piece.split()).casefold() not in normalized for piece in snippets):
        raise TreasuryEditionRefused("Treasury publisher, date, scope or units differ")


def _value(pattern, text, scale, *, flags=0):
    matches = re.findall(pattern, text, flags)
    if len(matches) != 1:
        raise TreasuryEditionRefused("Treasury stock value is missing or ambiguous")
    value = Decimal(matches[0].replace(",", "")) * scale
    if value <= 0 or value != value.to_integral_value():
        raise TreasuryEditionRefused("Treasury stock value has invalid sign or precision")
    return int(value)


def _round(amount, precision):
    return int((Decimal(amount) / precision).quantize(Decimal(1), ROUND_HALF_UP) * precision)


def parse_monthly(cover, headline, domestic_annex, external_annex):
    _require(cover, "The National Treasury Public Debt Bulletin September 2026")
    _require(headline, "2. Public Debt Stock", "in nominal terms",
             "Composition of Public and Publicly Guaranteed Debt (September 2026)")
    words = " ".join(headline.split())
    keys = {
        "total_debt_kes": rf"As at the end of September 2026, total public debt stood at Ksh ({_DECIMAL}) billion",
        "domestic_debt_kes": rf"Domestic debt stock amounted to Ksh ({_DECIMAL}) billion",
        "external_debt_kes": rf"External debt stock was Ksh ({_DECIMAL}) billion",
    }
    printed = {key: _value(pattern, words, _BILLION) for key, pattern in keys.items()}
    _require(domestic_annex, "Annex III: Stock of Domestic Debt as at the End of September 2026 in Ksh (Millions)",
             "Aug-26 Sep-26 Difference", "Source: National Treasury")
    _require(external_annex, "Annex 11: Stock of Public and Publicly Guaranteed External Debt",
             "End of September 2026 in Ksh (Millions)", "August 2026 September 2026", "GUARANTEED TOTAL DEBT")
    domestic = _value(rf"^TOTALS\s+{_DECIMAL}\s+({_DECIMAL})\s",
                      domestic_annex, _MILLION, flags=re.MULTILINE)
    external = _value(rf"^CENTRAL GOVERNMENT\+\s+{_DECIMAL}\s+({_DECIMAL})\s",
                      external_annex, _MILLION, flags=re.MULTILINE)
    precision = _BILLION // 100
    annex = {
        "domestic_debt_kes": domestic, "external_debt_kes": external,
        "component_total_kes": domestic + external, "precision_kes": _MILLION // 100, "page": 4,
    }
    if (_round(domestic, precision), _round(external, precision), _round(domestic + external, precision)) != (
        printed["domestic_debt_kes"], printed["external_debt_kes"], printed["total_debt_kes"],
    ):
        raise TreasuryEditionRefused("Treasury headline and annex do not reconcile at the printed precision")
    return {
        **printed, "as_of": AS_OF, "scope": SCOPE, "precision_kes": precision, "annex": annex,
        "component_rounding_difference_kes": printed["domestic_debt_kes"] + printed["external_debt_kes"]
        - printed["total_debt_kes"],
    }


def parse_quarterly(cover, page, header, table, month):
    _require(cover, "The National Treasury and Economic Planning", "Financial Year 2026/2027",
             "Period Ending 30th September, 2026", "November 2026, Edition")
    _require(page, "total public and publicly guaranteed debt stock as at end of 30th September, 2026",
             "Table 11: Kenya’s Public and Publicly Guaranteed Debt, September, 2024 to September, 2026 (KSh. Millions)",
             "* Provisional", "Source of Data: National Treasury")
    if header.strip() != "Sep-26*":
        raise TreasuryEditionRefused("Treasury corroborating table has the wrong observation column or status")

    matches = {
        "total_debt_kes": r"GRAND TOTAL GROSS",
        "domestic_debt_kes": r"SUB\s*[-–—]\s*TOTAL DOMESTIC",
        "external_debt_kes": r"SUB\s*[-–—]\s*TOTAL EXTERNAL",
    }
    printed = {
        key: _value(rf"^{label}\s+[^\n]*?\s{_MILLIONS_ROW}[ \t]*$", table, _MILLION, flags=re.MULTILINE)
        for key, label in matches.items()
    }
    annex = month["annex"]
    if (printed["total_debt_kes"], printed["domestic_debt_kes"], printed["external_debt_kes"]) != (
        _round(annex["component_total_kes"], _MILLION),
        _round(annex["domestic_debt_kes"], _MILLION),
        _round(annex["external_debt_kes"], _MILLION),
    ):
        raise TreasuryEditionRefused("QEBR does not reconcile to the monthly annex at the printed precision")
    return {
        **printed, "as_of": AS_OF, "scope": SCOPE, "precision_kes": _MILLION,
        "review_status": "provisional", "table": "Table 11",
        "component_rounding_difference_kes": printed["domestic_debt_kes"] + printed["external_debt_kes"]
        - printed["total_debt_kes"],
    }


def _pdf_receipt(client, path, edition):
    client.download_to_file(edition.url, path, max_seconds=90, max_bytes=edition.size)
    receipt = client.download_receipt(edition.url)
    with path.open("rb") as stream:
        digest = file_digest(stream, "sha256").hexdigest()
    if digest != edition.digest or not acquisition_is_intact(receipt) or not exact_acquisition(receipt, edition):
        raise TreasuryEditionRefused("Treasury publication bytes, origin or retention do not match the reviewed edition")
    return receipt


def parse_pdfs(monthly_path, qebr_path):
    import pdfplumber
    import pypdfium2 as pdfium
    from pypdfium2 import raw
    from PIL import ImageOps
    from .native_ocr import recognize_annex

    def text(page, box):
        return page.crop(box).extract_text()

    with pdfplumber.open(monthly_path) as pdf:
        if len(pdf.pages) != 5:
            raise TreasuryEditionRefused("Treasury monthly bulletin page count differs")
        front, annex = pdf.pages[0], pdf.pages[3]
        monthly = parse_monthly(
            text(front, (0, 0, 612, 180)), text(front, (0, 190, 306, 465)),
            text(annex, (306, 0, 612, 325)), text(annex, (0, 275, 350, 775)),
        )
    with pdfplumber.open(qebr_path) as pdf, pdfium.PdfDocument(qebr_path) as raster:
        if len(pdf.pages) != 48:
            raise TreasuryEditionRefused("Treasury quarterly bulletin page count differs")
        p36 = QEBR.page - 1
        images = list(raster[p36].get_objects(filter=[raw.FPDF_PAGEOBJ_IMAGE]))
        if len(images) != 1:
            raise TreasuryEditionRefused("Treasury quarterly stock table image is missing or ambiguous")
        table = images[0].get_bitmap().to_pil()
        if table.size != (2196, 941):
            raise TreasuryEditionRefused("Treasury quarterly stock table layout differs")
        header = ImageOps.expand(table.crop((2008, 3, 2194, 37)), border=15, fill="white")
        qebr = parse_quarterly(pdf.pages[0].extract_text(), pdf.pages[p36].extract_text(),
                               recognize_annex(header), recognize_annex(table), monthly)
    return {**monthly, "review_status": qebr["review_status"], "corroboration": {**qebr, "source": QEBR.source()}}, qebr


def acquire(client, directory):
    paths = (directory / "monthly.pdf", directory / "quarterly.pdf")
    captures = [_pdf_receipt(client, path, edition) for path, edition in zip(paths, EDITIONS, strict=True)]
    observations = parse_pdfs(*paths)
    receipts = tuple(
        seal_receipt(copy_receipt(captured, parser_version=PARSER), [observation])
        for captured, observation in zip(captures, observations, strict=True)
    )
    if any(read_receipt(receipt, edition) is None for receipt, edition in zip(receipts, EDITIONS, strict=True)):
        raise TreasuryEditionRefused("Treasury parsed observations differ from the independently reviewed manifests")
    return receipts
