"""Public reporting dates for CBK domestic stock observations."""

from calendar import monthrange
from datetime import date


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
    from seeding.domains.national_debt.domestic_admission import _COLUMNS, _PARSER, _observations, _period

    candidates = [
        loan for loan in loans
        if loan.lender in _COLUMNS and loan.currency == "KES"
        and getattr(loan.debt_category, "value", None) == _COLUMNS[loan.lender][1]
    ]
    bindings = list(_observations(candidates, head_only=False))
    parser_version = Extraction.extracted_json["response_receipt"]["parser_version"].as_string()
    sources = {row.extraction_id: row for row in db.execute(
        select(Extraction.id.label("extraction_id"),
               SourceDocument.id, SourceDocument.publisher, SourceDocument.url)
        .join(SourceDocument, Extraction.source_document_id == SourceDocument.id)
        .where(Extraction.id.in_({ref["extraction_id"] for _, _, ref in bindings}),
               Extraction.extractor == "pdf-receipt-v1", parser_version == _PARSER)
    )} if bindings else {}
    recognized = set()
    historic_stock = set()
    for loan, evidence, ref in bindings:
        source = sources.get(ref["extraction_id"])
        if (source is None or type(ref.get("source_document_id")) is not int or source.id != ref["source_document_id"]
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
            if source.id == loan.source_document_id:
                recognized.add(loan.id)
            elif cbk_register_month_end(loan, identity.get("period"), publisher=source.publisher,
                                        source_url=source.url, locator=evidence.get("locator")) is not None:
                historic_stock.add(loan.id)
    # A missing active-cell pointer cannot verify an amount or date. An
    # earlier stock cell on this row and its fiscal-year key still identify
    # an aggregate. Sharing an active bulletin alone does not.
    unbound = []
    for loan in candidates:
        if loan.id in recognized or loan.id not in historic_stock or loan.maturity_date is not None:
            continue
        head = loan.provenance[-1]
        if not isinstance(head, dict):
            continue
        try:
            month = _period(head.get("measurement_period"))
            fiscal_start = date(month.year if month.month >= 7 else month.year - 1, 7, 1)
        except ValueError:
            continue
        if loan.issue_date is not None and loan.issue_date.date() == fiscal_start:
            unbound.append(loan)
    if unbound:
        stock_receipt = select(Extraction.id).where(
            Extraction.source_document_id == SourceDocument.id,
            Extraction.extractor == "pdf-receipt-v1", parser_version == _PARSER,
        ).exists()
        for source in db.execute(select(SourceDocument.id, SourceDocument.publisher, SourceDocument.url)
                .where(SourceDocument.id.in_({loan.source_document_id for loan in unbound}), stock_receipt)):
            if _cbk_stock_source(source.publisher, source.url):
                recognized.update(loan.id for loan in unbound if loan.source_document_id == source.id)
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
