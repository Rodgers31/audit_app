"""Is a loan owed at home or abroad, and on what day was its balance counted?"""
import re

_IDS_YEAR = re.compile(r"https://api\.worldbank\.org/v2/sources/6/country/KEN/\S*/time/YR(\d{4})")


def loan_side(lender, category) -> str | None:
    """"domestic", "external", or None when neither publisher says.

    The Central Bank's domestic table includes "Other Domestic Debt", which is
    stored under the category "other". That category alone proves nothing, so
    the lender must be one of the table's own columns.
    """
    from seeding.domains.national_debt.domestic_admission import _COLUMNS

    name = str(getattr(category, "value", category) or "").lower()
    if name.startswith("domestic_"):
        return "domestic"
    if name.startswith("external_"):
        return "external"
    if lender in _COLUMNS and name == _COLUMNS[lender][1]:
        return "domestic"
    return None


def world_bank_balance_date(proof) -> str | None:
    """International Debt Statistics balances are for 31 December of the year in their address."""
    match = _IDS_YEAR.fullmatch(proof.get("source_url") or "")
    return f"{match[1]}-12-31" if match and proof.get("publisher") == "World Bank" else None
