"""Select official debt stock independently of the mixed-date instrument register."""
from decimal import Decimal, InvalidOperation

from models import DebtTimeline
from seeding.domains.debt_timeline.publication import public_debt_rows
from services.treasury_national_debt import latest_treasury_observation


# The reviewed Treasury/CBK table reports June closing stocks in millions of
# shillings to one decimal place. CBK moved these exact bytes to its new site.
_CBK_JUNE_DIGEST = "1e813b3a6f0009273a3bd9cf904e2fdf6e91cdd56425d16b2bd0d0cea8c707cd"
_CBK_JUNE_DOCUMENT = "https://centralbank.go.ke/wp-content/uploads/documents/75890805_Statistical-Bulletin-June-2026.pdf"
_CBK_ORIGINAL_DOCUMENT = "https://www.centralbank.go.ke/uploads/statistical_bulletin/75890805_Statistical%20Bulletin%20-%20June%202026.pdf"
_CBK_URLS = {_CBK_JUNE_DOCUMENT, _CBK_ORIGINAL_DOCUMENT, _CBK_ORIGINAL_DOCUMENT.replace("www.", "")}
_CBK_TABLE = "4.1.3 Deficit Financing and Public Debt"
_CBK_PRECISION_KES = 100_000


def _cbk_amount(row, measure):
    q = row["qualifications"][measure]
    if not (
        q.get("status") == "verified" and q.get("document_bytes_checked") is True
        and q.get("value_checked") is True and q.get("source_kind") == "pdf"
        and q.get("publisher") == "Central Bank of Kenya" and q.get("source_url") in _CBK_URLS
        and q.get("digest") == _CBK_JUNE_DIGEST
        and q.get("locator") == {"cell": f"2026-06 / {measure}", "page": 56, "table": _CBK_TABLE}
    ):
        return None
    value = row.get(measure)
    try:
        amount = Decimal(str(value))
    except InvalidOperation:
        return None
    if not amount.is_finite() or amount < 0 or amount % _CBK_PRECISION_KES:
        return None
    return int(amount)


def cbk_june_observation(row):
    """Allow the reviewed table's closing stock and any compatible split."""
    if (row["unit"] != "KES" or row["year"] != 2026
            or row["period"]["stock_as_of_month"] != "2026-06"):
        return None
    total = _cbk_amount(row, "total")
    if total is None:
        return None
    domestic = _cbk_amount(row, "domestic")
    external = _cbk_amount(row, "external")
    evidence = row["qualifications"]
    same_edition = all(
        evidence[part].get(key) == evidence["total"].get(key)
        for part in ("domestic", "external") for key in ("source_document_id", "receipt_id")
    )
    if domestic is None or external is None or not same_edition:
        domestic = external = None
    elif abs(domestic + external - total) > _CBK_PRECISION_KES:
        return None
    return {
        "as_of": "2026-06-30",
        "total_debt_kes": total, "domestic_debt_kes": domestic, "external_debt_kes": external,
        "scope": "gross_public_and_publicly_guaranteed_debt",
        "precision_kes": _CBK_PRECISION_KES,
        "review_status": "provisional",
        "component_rounding_difference_kes": domestic + external - total if domestic is not None else None,
        "source": {"publisher": "Central Bank of Kenya", "title": "Statistical Bulletin, June 2026",
                   "url": _CBK_JUNE_DOCUMENT, "page": 56, "table": _CBK_TABLE, "sha256": _CBK_JUNE_DIGEST},
    }


def national_debt_headline(db):
    # September supersedes the June close only after both enrolled Treasury
    # publications have independently qualified at their printed precision.
    september = latest_treasury_observation(db)
    if september is not None:
        return september

    row = db.query(DebtTimeline).filter(DebtTimeline.year == 2026).one_or_none()
    if row is None:
        return None
    return cbk_june_observation(public_debt_rows(db, [row])[row.id])
