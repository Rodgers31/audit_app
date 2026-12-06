"""Public reporting dates for CBK domestic stock observations."""

from calendar import monthrange


def _cbk_stock_source(publisher, url):
    from seeding.domains.national_debt.domestic_admission import _PUBLISHER, _official_pdf

    try:
        return publisher == _PUBLISHER and _official_pdf(url)
    except ValueError:
        return False


def cbk_aggregate_loan_ids(db, loans):
    """Recognize stock rows from their active source, independent of value checks."""
    from sqlalchemy import select

    from models import Extraction, SourceDocument
    from seeding.domains.national_debt.domestic_admission import _COLUMNS, _PARSER, _observations

    candidates = [
        loan for loan in loans
        if loan.lender in _COLUMNS and loan.currency == "KES"
        and getattr(loan.debt_category, "value", None) == _COLUMNS[loan.lender][1]
    ]
    bindings = [
        (loan, evidence, ref["extraction_id"])
        for loan, evidence, ref in _observations(candidates, head_only=False)
        if ref.get("source_document_id") == loan.source_document_id
    ]
    if not bindings:
        return set()
    parser_version = Extraction.extracted_json["response_receipt"]["parser_version"].as_string()
    sources = {row.extraction_id: row for row in db.execute(
        select(Extraction.id.label("extraction_id"),
               SourceDocument.id, SourceDocument.publisher, SourceDocument.url)
        .join(SourceDocument, Extraction.source_document_id == SourceDocument.id)
        .where(Extraction.id.in_({key for _, _, key in bindings}),
               Extraction.extractor == "pdf-receipt-v1", parser_version == _PARSER)
    )}
    recognized = set()
    for loan, evidence, key in bindings:
        source = sources.get(key)
        if (source is None or source.id != loan.source_document_id
                or not _cbk_stock_source(source.publisher, source.url)):
            continue
        identity = evidence.get("identity")
        # The retained parser identifies Table 4.1.4. The loan's own receipt
        # pointer and observation identity still have to identify its cell.
        if (isinstance(identity, dict) and identity.get("measure") == "outstanding"
                and identity.get("entity_id") == loan.entity_id and identity.get("geography") == "KEN"
                and identity.get("unit") == "KES" and identity.get("basis") == "actual"
                and identity.get("dimensions") == {
                    "lender": loan.lender, "debt_category": _COLUMNS[loan.lender][1],
                }):
            recognized.add(loan.id)
    return recognized


def cbk_register_month_end(loan, period, *, publisher, source_url, locator):
    """Identify the bulletin's aggregate cell and derive its reporting day."""
    if not isinstance(locator, dict) or not _cbk_stock_source(publisher, source_url):
        return None

    from seeding.domains.national_debt.domestic_admission import (
        _COLUMNS, _TABLE_TITLE_ANCHOR, _period,
    )

    column = _COLUMNS.get(loan.lender)
    if (column is None or getattr(loan.debt_category, "value", None) != column[1]
            or loan.currency != "KES"
            or locator.get("table") != _TABLE_TITLE_ANCHOR
            or locator.get("cell") != f"{period} / column {column[0] + 1}: {loan.lender}"):
        return None

    try:
        month = _period(period)
    except ValueError:
        return None
    return month.replace(day=monthrange(month.year, month.month)[1]).isoformat()


def loan_reporting_date(loan, proof):
    """Expose a month-end only for the active, verified balance and source."""
    if (proof.get("status") != "verified" or proof.get("source_kind") != "pdf"
            or loan.principal != loan.outstanding
            or proof.get("source_document_id") != loan.source_document_id):
        return None
    return cbk_register_month_end(
        loan, proof["identity"]["period"], publisher=proof.get("publisher"),
        source_url=proof.get("source_url"), locator=proof.get("locator"),
    )
