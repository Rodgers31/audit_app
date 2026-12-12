"""Read the reviewed June 2026 Treasury domestic bond stock observation."""

from decimal import Decimal, ROUND_HALF_UP
from hashlib import file_digest
from pathlib import Path
import re

from services.figure_comparison import CBK_BOND_EDITIONS, LENDER
from services.response_receipts import acquisition_is_intact
from .domains.national_debt.cbk_bulletin import _extract_domestic_debt_page_text, _parse_latest_month_row
from .pdf_evidence import cell_evidence, receipt_for_pdf, seal_pdf_observations

URL = "https://pdmo.treasury.go.ke/publications/3/download"
TITLE = "National Treasury Public Debt Bulletin — June 2026"
PARSER = "treasury-domestic-debt-bulletin-v1"
SHA256 = "ae7afc3613ccd8557afb2754807c7a7ca73346dc799f39ef6f680f8116eee429"
PERIOD = "2026-06"
BOND_REGISTER_LOAN_ID = 381
CBK_JUNE_DOCUMENT_ID = 2561
TREASURY_BYTES = 586_796
TREASURY_PRINTED_BILLIONS = "6021.15"
TREASURY_AMOUNT_KES = Decimal("6021150000000")
LOCATOR = {"page": 2, "table": "4. Domestic Debt", "cell": "2026-06 / Treasury Bonds"}
SIZES = {"2025-12": 3_013_088, PERIOD: 1_457_617}
CBK_AMOUNTS = {"2025-12": "5578982.4", PERIOD: "6021154.1"}
_BILLION = Decimal(1_000_000_000)
_MILLION = Decimal(1_000_000)
_TWO_DECIMALS = r"([\d,]+\.\d{2})"


def observation_identity(entity_id=None, period=PERIOD):
    return {
        "measure": "outstanding", "entity_id": entity_id, "geography": "KEN", "period": period,
        "unit": "KES", "basis": "actual", "dimensions": {"lender": LENDER, "debt_category": "domestic_bonds"},
    }


def _exact_download(client, path, *, url, digest, size):
    client.download_to_file(url, path, max_seconds=45, max_bytes=size)
    receipt = client.download_receipt(url)
    with path.open("rb") as stream:
        actual_digest = file_digest(stream, "sha256").hexdigest()
    if (
        actual_digest != digest or not acquisition_is_intact(receipt)
        or receipt["digest"] != digest or receipt["byte_size"] != size
        or receipt["request_url"] != url or receipt["response_url"] != url
        or receipt["status"] != 200 or receipt["source_kind"] != "pdf"
        or receipt["byte_check"]["status"] != "matched" or receipt["byte_check"]["sha256"] != digest
    ):
        raise ValueError("Exact publisher PDF edition could not be verified")
    return receipt


def _treasury_cells(cover, section, body, annex):
    if not cover.startswith("THE NATIONAL TREASURY PUBLIC DEBT BULLETIN JUNE 2026"):
        raise ValueError("Expected the June 2026 National Treasury bulletin")
    if "4. Domestic Debt Domestic debt stock" not in section:
        raise ValueError("Expected the Treasury domestic debt stock section")
    stock = re.findall(
        r"billion as at end May 2026 to Ksh [\d,.]+ billion as at end June 2026, "
        r"the stock of Treasury Bonds increased by Ksh [\d,.]+ billion from Ksh "
        + _TWO_DECIMALS + r" billion to Ksh " + _TWO_DECIMALS + r" billion over the same period",
        body,
    )
    annex_row = re.findall(
        r"ANNEX III: STOCK OF DOMESTIC DEBT AS AT THE END JUNE 2026 IN KSH \(MILLIONS\) "
        r"May-26 Jun-26 Difference T-Bills [\d,. ]+? T-Bonds "
        + _TWO_DECIMALS + " " + _TWO_DECIMALS + r" [\d,.]+ Others",
        annex,
    )
    if len(stock) != 1 or len(annex_row) != 1:
        raise ValueError("Expected a single same-period Treasury bond stock value and Annex III witness")
    printed = tuple(Decimal(value.replace(",", "")) for value in stock[0])
    more_precise = tuple(Decimal(value.replace(",", "")) for value in annex_row[0])
    if printed != tuple((value / 1000).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) for value in more_precise):
        raise ValueError("Treasury domestic stock section and Annex III disagree")
    return printed[1], more_precise[1]


def acquire_cbk_aliases(client, directory: Path):
    witnesses = {}
    for period, (digest, archival_url, public_url) in CBK_BOND_EDITIONS.items():
        path = directory / f"cbk-{period}.pdf"
        receipt = _exact_download(client, path, url=public_url, digest=digest, size=SIZES[period])
        table = _extract_domestic_debt_page_text(path.read_bytes())
        row = _parse_latest_month_row(table) if table else None
        if (
            row is None or table.page != 57 or not table.unit_checked or row[1] != 2025
            or row[0].strftime("%Y-%m") != period or str(row[2][1]) != CBK_AMOUNTS[period]
            or "Treasury Treasury Government" not in " ".join(table.split())
            or "Bills* Bonds Stocks" not in " ".join(table.split())
        ):
            raise ValueError("CBK alias does not reproduce the reviewed month-end Treasury bonds cell")
        witnesses[period] = {
            "archive_receipt_url": archival_url, "public_url": public_url, "digest": digest,
            "acquired_at": receipt["acquired_at"], "byte_size": receipt["byte_size"],
            "status": receipt["status"], "page": 57, "amount_million_kes": str(row[2][1]),
        }
    return witnesses


def acquire_treasury(client, path: Path, *, cbk_amount_million_kes):
    import pdfplumber

    _exact_download(client, path, url=URL, digest=SHA256, size=TREASURY_BYTES)
    receipt = receipt_for_pdf(client, None, path, URL, PARSER)
    with pdfplumber.open(path) as pdf:
        if len(pdf.pages) != 4:
            raise ValueError("Unexpected Treasury bulletin pagination")
        page, annex_page = pdf.pages[1], pdf.pages[3]
        cover, section, body, annex = (
            " ".join(value.split())
            for value in (
                pdf.pages[0].extract_text(), page.crop((0, 0, 300, page.height)).extract_text(),
                page.crop((300, 0, page.width, page.height)).extract_text(),
                annex_page.crop((300, 0, annex_page.width, annex_page.height)).extract_text(),
            )
        )
    raw, annex_million_kes = _treasury_cells(cover, section, body, annex)
    cbk_amount = Decimal(cbk_amount_million_kes)
    if cbk_amount != annex_million_kes.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP):
        raise ValueError("Treasury Annex III and CBK Treasury bonds differ at CBK published precision")
    item = cell_evidence(
        receipt=receipt, identity=observation_identity(), raw_value=raw, value=raw * _BILLION,
        raw_unit="KES billion", factor=str(_BILLION), locator=LOCATOR,
    )
    seal_pdf_observations([item])
    return item, str(annex_million_kes * _MILLION)
