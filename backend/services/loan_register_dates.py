"""Public reporting dates for CBK domestic stock observations."""

from calendar import monthrange


def cbk_register_month_end(loan, period, *, publisher, source_url, locator):
    """Identify the bulletin's aggregate cell and derive its reporting day."""
    if publisher != "Central Bank of Kenya" or not isinstance(locator, dict):
        return None

    from seeding.domains.national_debt.domestic_admission import (
        _COLUMNS, _TABLE_TITLE_ANCHOR, _official_pdf, _period,
    )

    column = _COLUMNS.get(loan.lender)
    if (column is None or getattr(loan.debt_category, "value", None) != column[1]
            or loan.currency != "KES" or loan.principal != loan.outstanding
            or locator.get("table") != _TABLE_TITLE_ANCHOR
            or locator.get("cell") != f"{period} / column {column[0] + 1}: {loan.lender}"):
        return None

    try:
        if not _official_pdf(source_url):
            return None
        month = _period(period)
    except ValueError:
        return None
    return month.replace(day=monthrange(month.year, month.month)[1]).isoformat()


def loan_reporting_date(loan, proof):
    """Expose a month-end only for the active, verified balance and source."""
    if (proof.get("status") != "verified" or proof.get("source_kind") != "pdf"
            or proof.get("source_document_id") != loan.source_document_id):
        return None
    return cbk_register_month_end(
        loan, proof["identity"]["period"], publisher=proof.get("publisher"),
        source_url=proof.get("source_url"), locator=proof.get("locator"),
    )
