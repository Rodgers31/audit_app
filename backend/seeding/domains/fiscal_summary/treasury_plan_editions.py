"""Reviewed, distinct Treasury plans from complete publisher editions."""

from dataclasses import dataclass
from decimal import Decimal
from hashlib import file_digest, sha256
import json
import re

from services.response_receipts import acquisition_is_intact, copy_receipt, seal_receipt
from .budget_estimates import extract_budget_estimates, numbers_in_line, parse_fy_columns
from .fiscal_framework import gate_column, parse_annex_lines

PARSER = "treasury-fiscal-plans-v1"
PUBLISHER = "The National Treasury"


@dataclass(frozen=True)
class Document:
    url: str
    title: str
    digest: str
    size: int
    page: int
    manifest: str
    alternates: tuple[str, ...] = ()


ORIGINAL = Document(
    "https://www.treasury.go.ke/sites/default/files/Budget%20Books/Budget%20books%202026-2027/FY%202026%202027%20Programme%20Based%20Budget%20Book_Approved.pdf",
    "Programme Based Budget FY 2026/27 (Approved)",
    "ccb44aa1a3b5aa1b13e27d5d8a17d8c3b5a4e6fca561b6e98c9dda9e654ae9e6",
    29_637_635, 11, "193514c357c05d857d1a031ff58a9dde6633f2caa40b37d3fff749b863da516b",
)
SUPPLEMENT = Document(
    "https://www.treasury.go.ke/sites/default/files/Budget%20Books/Budget%20Books%202025-2026/Supplementary-1/FY-2025-26%20PBB%20Supplementary%20I%201011-2151.pdf",
    "Programme Based Budget FY 2025/26 (Supplementary I and original comparison)",
    "85ba44c2cb2f6b760ef64db12432ce47929ebeab60fc8a9117150a2e097017bf", 19_568_560, 11,
    "9945e90259de274803857f38db045ed4f8afd4c3cf7a490f8bba63c6577112f7",
)
ANNEX = Document(
    "https://www.treasury.go.ke/sites/default/files/Budget%20summary/Budget%20Summary%20for%20the%20FY%202026_27%20Budget.pdf",
    "Budget Summary for the FY 2026/27 Budget",
    "1e24992d34cb4dddefd4ad04c3f77055e6be976b8b326256a17b5312725a550b", 1_390_375, 63,
    "eb2046f7e8bd1fe196ecabb137dbddf04702f28da80e15a52b5b301f9edcad24",
    ("https://www.treasury.go.ke/sites/default/files/Latest%20updates/Budget%20Summary%20for%20the%20FY%202026_27%20Budget.pdf",),
)
DOCUMENTS = (SUPPLEMENT, ORIGINAL, ANNEX)


def digest_json(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _require(text, *phrases):
    text = " ".join(text.split()).casefold()
    if not all(" ".join(phrase.split()).casefold() in text for phrase in phrases):
        raise ValueError("Treasury plan header, stage, period or units disagree")


def _numbers(page, anchor, width):
    rows = [line for line in page.splitlines() if re.search(anchor, line, re.I)]
    if len(rows) != 1:
        raise ValueError("Treasury plan summary row missing or ambiguous")
    numbers = numbers_in_line(rows[0])
    if len(numbers) != width:
        raise ValueError("Treasury plan summary column count differs")
    return numbers


def _voted_observation(*, fiscal_year, stage, voted, cfs, debt_service, redemption,
                       voted_page, cfs_page, dated, date_precision):
    current, capital, total = voted
    if current + capital != total or not 0 < redemption <= debt_service <= cfs:
        raise ValueError("Treasury voted and CFS components do not reconcile")
    return {
        "fiscal_year": fiscal_year, "stage": stage, "basis": "cob_gross", "unit": "KES",
        "precision_kes": 1, "gross_voted_kes": int(total), "voted_current_kes": int(current),
        "voted_capital_kes": int(capital), "cfs_kes": int(cfs), "gross_budget_kes": int(total + cfs),
        "planned_debt_service_kes": int(debt_service), "planned_debt_redemption_kes": int(redemption),
        "locator": {"voted": voted_page, "cfs": cfs_page}, "includes_county_equitable_share": False,
        "document_date": dated, "document_date_precision": date_precision, "publication_date": None,
    }


def parse_original(path):
    import pdfplumber
    with pdfplumber.open(path) as pdf:
        _require(pdf.pages[0].extract_text(), "2026/2027 Programme Based Budget",
                 "National Government of Kenya", "30th June, 2027", "June, 2026")
    budget = extract_budget_estimates(path, "FY 2026/27")
    if budget.page_refs != {"voted_total": 11, "cfs_summary": 1193}:
        raise ValueError("Original budget locator changed")
    return [_voted_observation(
        fiscal_year=budget.fiscal_year, stage="original_approved",
        voted=(budget.voted_current_kes, budget.voted_capital_kes, budget.voted_gross_kes),
        cfs=budget.cfs_kes, debt_service=budget.debt_service_kes, redemption=budget.debt_redemption_kes,
        voted_page=11, cfs_page=1193, dated="2026-06", date_precision="month",
    )]


def parse_supplement(cover, voted, cfs):
    _require(cover, "2025/26 Supplementary Estimates I Programme Based Budget", "30th June, 2026", "April, 2026")
    _require(voted, "Summary of Expenditure by Vote and Category 2025/2026 (KShs)",
             "Approved Estimates 2025/2026 - KSHS Supplementary Estimates 2025/2026 - KSHS")
    _require(cfs, "SUMMARY 1 - ADENDUM SUPP I FY 2025-2026", "CONSOLIDATED FUND SERVICES", "Kshs")
    if parse_fy_columns(cfs)[:2] != [("FY 2025/26", False), ("FY 2025/26", True)]:
        raise ValueError("Supplementary CFS companion column is not available")
    columns = _numbers(voted, r"^expenditure\s+\.\.\.\s+kshs", 9)
    combined = _numbers(cfs, r"^total:\s*interest & redemption", 7)
    cfs_totals = _numbers(cfs, r"^grand total", 7)
    subtotals = [numbers_in_line(row) for row in cfs.splitlines()
                 if re.match(r"sub\s*-\s*total", row.strip(), re.I)]
    if len(subtotals) != 3 or any(len(row) != 7 for row in subtotals):
        raise ValueError("Supplementary CFS components are incomplete")
    # Published whole-shilling components in these two columns reconcile exactly.
    for index in (0, 1):
        if subtotals[0][index] + subtotals[1][index] != combined[index] or combined[index] + subtotals[2][index] != cfs_totals[index]:
            raise ValueError("Supplementary CFS planned amounts disagree with its subtotal")
    if any(columns[index + 3] - columns[index] != columns[index + 6] for index in range(3)):
        raise ValueError("Supplementary voted columns disagree with their printed change")
    return [
        _voted_observation(
            fiscal_year="FY 2025/26", stage=stage, voted=columns[index * 3:index * 3 + 3],
            cfs=cfs_totals[index], debt_service=combined[index], redemption=subtotals[1][index],
            voted_page=11, cfs_page=902, dated="2026-04", date_precision="month",
        )
        for index, stage in enumerate(("original_approved", "supplementary_i"))
    ]


def parse_annex(cover, annex):
    _require(cover, "The National Treasury", "Budget Summary for the Fiscal Year 2026/27", "April 30, 2026")
    _require(annex, "Annex Table 2a: Fiscal Framework (KSh billion)",
             "2023/24 2024/25 2025/26 2026/27 2027/28 2028/29 2029/30",
             "Act. Prel. Budget Suppl.1 Budget BROP 2025 BPS 2026 BROP 2025 BPS 2026 BROP 2025 BPS 2026")
    table = parse_annex_lines(annex.splitlines(), page=63)
    if table.width != 12:
        raise ValueError("Treasury Annex 2a column layout changed")
    split = gate_column(table, 5, fiscal_year="FY 2026/27", identified_by="approved_budget")
    return [{
        "fiscal_year": split.fiscal_year, "stage": "framework_budget", "basis": "treasury_fiscal_framework",
        "unit": "KES", "printed_unit": "KES billion", "precision_kes": 100_000_000,
        "cells_kes": {key: int(value * Decimal("1e9")) for key, value in split.values.items()},
        "locator": {"page": 63, "table": "Annex Table 2a", "column": "2026/27 Budget"},
        "document_date": "2026-04-30", "document_date_precision": "day", "publication_date": None,
    }]


def parse_document(document, path):
    import pdfplumber
    if document == ORIGINAL:
        return parse_original(path)
    with pdfplumber.open(path) as pdf:
        def page(number):
            return pdf.pages[number - 1].extract_text()
        if document == SUPPLEMENT:
            return parse_supplement(page(1), page(11), page(902))
        if document == ANNEX:
            return parse_annex(page(1), page(63))
    raise ValueError("Unknown Treasury plan edition")


def exact_acquisition(document, receipt):
    if not isinstance(receipt, dict) or not isinstance(receipt.get("byte_check"), dict):
        return False
    check = receipt["byte_check"]
    request = receipt.get("request")
    return (
        isinstance(request, dict) and request.get("method") == "GET"
        and request.get("url") == receipt.get("request_url") == receipt.get("response_url")
        and receipt.get("request_url") in (document.url, *document.alternates)
        and receipt.get("source_kind") == "pdf" and receipt.get("status") == 200
        and receipt.get("digest_scope") == "decoded_stream_body"
        and receipt.get("digest") == receipt.get("storage_key") == document.digest
        and receipt.get("byte_size") == document.size
        and check.get("status") == "matched" and check.get("sha256") == document.digest
    )


def read_receipt(document, receipt):
    if not exact_acquisition(document, receipt) or receipt.get("parser_version") != PARSER:
        return None
    rows = receipt.get("observations")
    return rows if isinstance(rows, list) and digest_json(rows) == document.manifest else None


def acquire(client, directory):
    receipts = []
    for number, document in enumerate(DOCUMENTS):
        path = directory / f"plan-{number}.pdf"
        client.download_to_file(document.url, path, max_seconds=240, max_bytes=document.size)
        receipt = client.download_receipt(document.url)
        with path.open("rb") as stream:
            actual_digest = file_digest(stream, "sha256").hexdigest()
        if actual_digest != document.digest or not acquisition_is_intact(receipt) or not exact_acquisition(document, receipt):
            raise ValueError("Treasury plan exact publisher acquisition refused")
        rows = parse_document(document, path)
        if digest_json(rows) != document.manifest:
            raise ValueError("Treasury plan manifest differs from reviewed edition")
        receipts.append(seal_receipt(copy_receipt(receipt, parser_version=PARSER), rows))
    return receipts


PLAN_METADATA = "treasury_plan_editions"
FIRST_REVIEWED_CURRENT_FY = "FY 2026/27"
# Raw Annex cells which have separately qualified public fiscal-framework fields.
ANNEX_FIELDS = {
    "expenditure": "total_expenditure_billion",
    "recurrent": "recurrent_billion",
    "interest": "interest_payments_billion",
    "development": "development_billion",
    "county_transfers": "county_transfers_billion",
    "equitable_share": "county_equitable_share_billion",
    "contingency": "contingency_billion",
    "total_revenue": "total_revenue_incl_aia_billion",
    "ordinary_revenue": "ordinary_revenue_billion",
    "ministerial_aia": "ministerial_aia_billion",
    "grants": "grants_billion",
    "fiscal_balance": "fiscal_deficit_incl_grants_billion",
    "adjustment_to_cash_basis": "adjustment_to_cash_basis_billion",
    "statistical_discrepancy": "statistical_discrepancy_billion",
    "total_financing": "total_financing_billion",
    "net_foreign_financing": "net_foreign_financing_billion",
    "net_domestic_financing": "net_domestic_financing_billion",
    "nominal_gdp": "nominal_gdp_billion",
    "tax_revenue": "tax_revenue_billion",
    "non_tax_revenue": "non_tax_revenue_billion",
}
ANNEX_TOP_LEVEL = {
    "total_revenue": "ordinary_revenue",
    "tax_revenue": "tax_revenue",
    "non_tax_revenue": "non_tax_revenue",
    "total_borrowing": "total_financing",
    "recurrent_spending": "recurrent",
    "development_spending": "development",
    "county_allocation": "county_transfers",
}
ANNEX_TAX_HEADS = ("income_tax", "import_duty", "excise_duty", "vat", "other_tax")


def matches_document(source, document):
    return isinstance(source, dict) and (
        source.get("url") in (document.url, *document.alternates)
        and source.get("sha256") == document.digest
    )


def source_locator(document, rows):
    locator = rows[0]["locator"]
    return f"PDF p.{locator['voted']} and p.{locator['cfs']}" if "voted" in locator else "Annex Table 2a, PDF p.63"


def valid_stored_editions(row):
    """Read only complete exact editions from the protected registration envelope."""
    from sqlalchemy.orm import object_session
    from models import Country, DocumentStatus, DocumentType, Extraction, SourceDocument

    meta = row.meta if isinstance(row.meta, dict) else {}
    stored = meta.get(PLAN_METADATA)
    if not isinstance(stored, dict):
        return []
    entries = {
        document: entry for document in DOCUMENTS
        if isinstance(entry := stored.get(document.digest), dict)
        and all(type(entry.get(key)) is int and entry[key] > 0
                for key in ("source_document_id", "extraction_id"))
    }
    db = object_session(row)
    if not entries or db is None:
        return []
    pairs = db.query(Extraction, SourceDocument).select_from(Extraction).join(SourceDocument).join(Country).filter(
        Country.iso_code == "KEN",
        Extraction.id.in_([entry["extraction_id"] for entry in entries.values()]),
    ).all()
    by_extraction = {extraction.id: (extraction, source) for extraction, source in pairs}
    accepted = []
    for document, entry in entries.items():
        pair = by_extraction.get(entry["extraction_id"])
        if pair is None:
            continue
        extraction, source_doc = pair
        if (source_doc.id != entry["source_document_id"] or source_doc.publisher != PUBLISHER
                or source_doc.url != document.url or source_doc.title != document.title
                or source_doc.status != DocumentStatus.AVAILABLE or source_doc.doc_type != DocumentType.REPORT
                or not isinstance(source_doc.meta, dict) or source_doc.meta.get("sha256") != document.digest
                or source_doc.meta.get("treasury_plan_scope") != PARSER
                or extraction.page_number != document.page or extraction.extractor != "pdf-receipt-v1"):
            continue
        observations = read_receipt(document, (extraction.extracted_json or {}).get("response_receipt"))
        if observations is None or any(observation["fiscal_year"] != row.fiscal_year for observation in observations):
            continue
        source = {"publisher": PUBLISHER, "title": document.title, "url": document.url,
                  "sha256": document.digest, "page": source_locator(document, observations),
                  "alternate_urls": list(document.alternates)}
        accepted.extend({**observation, "source": source} for observation in observations)
    return accepted


def budget_source(source):
    if not isinstance(source, dict):
        return False
    return (source.get("sha256") in (ORIGINAL.digest, SUPPLEMENT.digest)
            or re.search(r"programme(?:%20|[ _-])+based(?:%20|[ _-])+budget",
                         f"{source.get('url')} {source.get('title')}", re.I) is not None)


def annex_source(source):
    if not isinstance(source, dict):
        return False
    return (source.get("sha256") == ANNEX.digest
            or re.search(r"annex\s+table\s+2a", str(source.get("table") or source.get("page")), re.I) is not None)


def _identity(values):
    if any(value is not None and int(value) != value for value in values):
        return None
    return digest_json([int(value) if value is not None else None for value in values])


# Commitment to the legacy writer's display rounding of these exact source cells.
# No monetary values are materialized when the source is unavailable.
ORIGINAL_ROUNDED = "cdda64d8e89760e03e92e23489ec8f89398e46f004736dd7838b465a06351de8"
ANNEX_VALUES = "02d31e011ee1203ecbf6f167062e30d2cbceec6689ad4be043efacf35dc4db96"


def exact_legacy_budget(record, proofs):
    budget, service = (proofs.get(field, {}) for field in ("appropriated_budget", "debt_service_cost"))
    source, service_source = budget.get("source"), service.get("source")
    return (
        record.fiscal_year == FIRST_REVIEWED_CURRENT_FY
        and matches_document(source, ORIGINAL) and matches_document(service_source, ORIGINAL)
        and source.get("page") == "voted total PDF p.11; CFS summary PDF p.1193"
        and service_source.get("page") == "CFS interest & redemption, PDF p.1193"
        and budget.get("vintage") == service.get("vintage") == "Approved"
        and budget.get("precision_kes") == service.get("precision_kes") == 100_000_000
        and getattr(record, "budget_basis", None) == "cob_gross"
        and _identity([budget.get("value_kes"), service.get("value_kes"),
                       round(record.debt_redemption * 1e9) if record.debt_redemption is not None else None]) == ORIGINAL_ROUNDED
    )


def exact_annex(framework):
    if framework is None:
        return False
    source = framework.get("source")
    if (not matches_document(source, ANNEX) or framework.get("fiscal_year") != FIRST_REVIEWED_CURRENT_FY
            or source.get("column") != "Approved" or source.get("page") != "Annex Table 2a, PDF p.63"
            or framework.get("precision_kes") != 100_000_000):
        return False
    heads = framework.get("tax_heads_billion") or {}
    values = [framework.get(field) for field in ANNEX_FIELDS.values()]
    values.extend(heads.get(field) for field in ANNEX_TAX_HEADS)
    return _identity([round(value * 1e9) if value is not None else None for value in values]) == ANNEX_VALUES
