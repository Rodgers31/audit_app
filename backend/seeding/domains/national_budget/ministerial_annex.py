"""Exact cash execution of the government ministries, departments and agencies."""

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
import re

from .sector_expenditure import SECTORS

ANNEX_TITLE = re.compile(r"^Annex\s+[IVXLCDM]+:\s+MDAs Expenditure by Sector\s*$", re.MULTILINE)
_ISSUER_HEADERS = [
    "sector", "revisedgrossestimateskshs", "netestimateskshs",
    "exchequerissueskshs", "expenditurekshs",
]


def _key(value):
    words = re.sub(r"-\s*\n\s*", "", value or "")
    return re.sub(r"[^a-z]", "", words.lower())


_SECTOR_KEYS = {_key(name): name for _, name in SECTORS}
_SECTOR_KEYS["generaleconomicsandcommercialaffairsgeca"] = _SECTOR_KEYS["generaleconomicandcommercialaffairs"]
_SECTOR_KEYS["governancejusticelawandordergjlos"] = _SECTOR_KEYS["governancejusticelawandorder"]
_SECTOR_KEYS["publicadministrationandinternationalrelationspair"] = _SECTOR_KEYS[
    "publicadministrationandinternationalrelations"
]


@dataclass(frozen=True)
class MinisterialAnnex:
    page: int
    title: str
    amounts: dict[str, tuple[Decimal, Decimal]]
    gross: Decimal
    expenditure: Decimal

    def locator(self, sector, column):
        return {"page": self.page, "table": self.title, "row": sector,
                "column": column, "cell": f"{sector} / {column}"}


def parse_ministerial_annex(pages):
    """Recognize the publisher's FY2025/26 raw-shilling table layout.

    Other layouts go through the separate annual Sector Summary contract.
    A recognized table with a bad/missing cell is refused as one cohort.
    """
    recognized = []
    for page in pages:
        title = ANNEX_TITLE.search(page["text"])
        if title is None:
            continue
        for table in page.get("tables", ()):
            for index, header in enumerate(table[:3]):
                if [_key(cell) for cell in header[:5]] == _ISSUER_HEADERS:
                    recognized.append((page["page"], title.group(0).strip(), table[index + 1:]))
    if not recognized:
        return None
    if len(recognized) != 1:
        raise ValueError("CoB ministerial annex has ambiguous amount columns")
    page, title, rows = recognized[0]
    amounts = {}
    total = None
    for row in rows:
        if not row or not any(row):
            continue
        if len(row) != 7:
            raise ValueError("CoB ministerial annex row has an unexpected shape")
        key = _key(row[0])
        gross, spent = (_amount(row[index]) for index in (1, 4))
        if key == "mdastotal" and total is None:
            total = gross, spent
            continue
        sector = _SECTOR_KEYS.get(key)
        if sector is None or sector in amounts or total is not None:
            raise ValueError("CoB ministerial annex has unknown or repeated sector coverage")
        amounts[sector] = gross, spent
    if (len(amounts) != len(SECTORS) or total is None
            or tuple(sum(row[i] for row in amounts.values()) for i in (0, 1)) != total):
        raise ValueError("CoB ministerial annex does not reconcile to its published total")
    return MinisterialAnnex(page, title, amounts, *total)


def _amount(raw):
    if not isinstance(raw, str) or not re.fullmatch(r"(?:0|[1-9][0-9]{0,2}(?:,[0-9]{3})*)", raw.strip()):
        raise ValueError("CoB ministerial annex amount missing or malformed")
    return Decimal(raw.replace(",", ""))


def publisher_total_matches(total, allocated, spent):
    if not isinstance(total, dict):
        return False
    locator = total.get("locator")
    if not isinstance(locator, dict) or type(locator.get("page")) is not int or locator["page"] < 1:
        return False
    try:
        return (Decimal(total["allocated_kes"]), Decimal(total["spent_kes"])) == (allocated, spent)
    except (InvalidOperation, KeyError, TypeError):
        return False
