"""Acquire and parse one reviewed Nandi County Treasury historical edition."""

from contextlib import closing
from decimal import Decimal, ROUND_HALF_UP
from hashlib import file_digest
import re

from services.nandi_pending_bills_history import (
    AS_OF, COUNTY_CODE, DIGEST, FISCAL_YEAR, PAGE, PARSER, SIZE, URL,
    NandiHistoryRefused, exact_acquisition, read_receipt,
)
from services.response_receipts import acquisition_is_intact, copy_receipt, seal_receipt

_MONEY = r"[0-9]{1,3}(?:,[0-9]{3})+"
_COUNTY_TABLE = "Table 1.2: Nandi County Trade Payables as of 31st December 2025"
_SECTIONS = (
    "As at 1 July 2025 (End of FY 2024/25)",
    "Amount paid in FY 2025/26",
    "Trade Payables Incurred in FY 2025/26",
    "Outstanding Trade Payables as of 31 December 2025 (Kshs.)",
)


def _contains_once(text, phrase):
    if text.count(phrase) != 1:
        raise NandiHistoryRefused("The county publisher, period, table or unit is missing or ambiguous")


def _match_once(text, pattern):
    matches = re.findall(pattern, text)
    if len(matches) != 1:
        raise NandiHistoryRefused("The county source cell or disclosure is missing or ambiguous")
    return matches[0]


def _printed_stock(section):
    row = rf"({_MONEY}) ({_MONEY}) ({_MONEY})"
    cells = _match_once(section, rf"^County Executive {row} County Assembly - - - Total {row}$")
    amounts = tuple(int(value.replace(",", "")) for value in cells)
    if amounts[:3] != amounts[3:]:
        raise NandiHistoryRefused("The printed county total conflicts with the Executive row")
    return amounts[:3]


def parse_reviewed_pages(cover, page, aging_continuation):
    cover, page = " ".join(cover.split()), " ".join(page.split())
    for marker in (
        "COUNTY GOVERNMENT OF NANDI COUNTY TREASURY",
        "QUARTER TWO NANDI COUNTY BUDGET IMPLEMENTATION REVIEW REPORT",
        "FINANCIAL YEAR 2025/2026",
    ):
        _contains_once(cover, marker)
    for marker in (_COUNTY_TABLE, "County Entity Development Recurrent Total",
                   *_SECTIONS, "Source: Nandi County Treasury"):
        _contains_once(page, marker)
    _contains_once(page, "Table 1.3: Nandi County Executive Trade Payables Ageing Analysis as of 31st December 2025")
    narrative, table = page.split(_COUNTY_TABLE)
    disclosed_millions = _match_once(
        narrative,
        r"trade payables as of 31st December 2025 were Kshs\.([0-9]+\.[0-9]{2}) million "
        r"for the County Executive and nil for the County Assembly\.",
    )
    opening, paid, incurred, closing = _SECTIONS
    markers = " ".join((
        "County Entity Development Recurrent Total", re.escape(opening), "(.*?)",
        re.escape(paid), "(.*?)", re.escape(incurred), "(.*?)",
        re.escape(closing), "(.*?)", re.escape("Source: Nandi County Treasury"),
    ))
    opening_rows, paid_rows, _, closing_rows = _match_once(table.strip(), "^" + markers)
    opening_total = _printed_stock(opening_rows)[-1]
    paid_total = _printed_stock(paid_rows)[-1]
    development, recurrent, printed_total = _printed_stock(closing_rows)
    if (opening_total - paid_total != printed_total
            or Decimal(disclosed_millions) != (Decimal(printed_total) / 1_000_000).quantize(
                Decimal("0.01"), ROUND_HALF_UP)):
        raise NandiHistoryRefused("The printed December total does not reconcile to the stock and payments")
    aging_total = _match_once(
        " ".join(aging_continuation.split()),
        rf"Total Trade Payables (?:[0-9,]+ ){{3,4}}- ({_MONEY}) % of Total",
    )
    if int(aging_total.replace(",", "")) != opening_total or opening_total == printed_total:
        raise NandiHistoryRefused("The reported aging total is not the same opening stock")
    return {
        "county_code": COUNTY_CODE, "as_at": AS_OF.isoformat(), "fiscal_year": FISCAL_YEAR,
        "currency": "KES", "measure": "outstanding_trade_payables", "basis": "county_treasury_self_report",
        "total_pending": printed_total, "executive_pending": printed_total, "assembly_pending": 0,
        "assembly_basis": "explicit_nil_in_narrative", "component_difference_kes": development + recurrent - printed_total,
        "aging_buckets": None, "aging_absent_reason": "published_aging_repeats_opening_stock",
    }


def acquire(client, directory):
    from pypdfium2 import PdfDocument

    path = directory / "nandi-q2.pdf"
    client.download_to_file(URL, path, max_seconds=30, max_bytes=SIZE)
    captured = client.download_receipt(URL)
    with path.open("rb") as stream:
        digest = file_digest(stream, "sha256").hexdigest()
    if digest != DIGEST or not acquisition_is_intact(captured) or not exact_acquisition(captured):
        raise NandiHistoryRefused("Nandi PDF bytes, origin or custody differ from the reviewed edition")
    with PdfDocument(path) as pdf:
        if len(pdf) != 17:
            raise NandiHistoryRefused("Nandi PDF has an unexpected page count")
        def page_text(index):
            with closing(pdf[index]) as page, closing(page.get_textpage()) as text:
                return text.get_text_bounded()

        observation = parse_reviewed_pages(page_text(0), page_text(PAGE - 1), page_text(PAGE))
    receipt = seal_receipt(copy_receipt(captured, parser_version=PARSER), [observation])
    if read_receipt(receipt) is None:
        raise NandiHistoryRefused("Parsed Nandi observation differs from the reviewed manifest")
    return receipt
