"""A finding's key, its plain words, and the amount it puts in question.

People write the plain words, one file per county or ministry group, under
``data/reference/audit_plain_words/<year>/``. A finding with no entry has
``plain: null``; nothing is written for it by a program.

The amount follows the same order: what a person wrote for the finding, and
otherwise the rule in ``services/audit_disputed_amount.py``.
"""

from __future__ import annotations

import json
import logging
import re
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Dict, Optional

from services.audit_accounts import report_for_url
from services.audit_disputed_amount import disputed_amount

logger = logging.getLogger(__name__)

FOLDER = Path(__file__).resolve().parents[1] / "data" / "reference" / "audit_plain_words"
AMOUNT_LABEL = "Amount in question"

_PAGE = re.compile(r"(\d+)")
#: "b" marks the second paragraph with a number the auditor used twice.
_PARAGRAPH = re.compile(r"-P((\d+)b?)$")


def page_number(page_ref: object) -> Optional[int]:
    found = _PAGE.search(str(page_ref or ""))
    return int(found.group(1)) if found else None


def paragraph_number(external_reference: object) -> Optional[int]:
    found = _PARAGRAPH.search(str(external_reference or ""))
    return int(found.group(2)) if found else None


def paragraph_label(external_reference: object) -> Optional[str]:
    """The paragraph as a key writes it: "2081", or "2081b" for its second use."""
    found = _PARAGRAPH.search(str(external_reference or ""))
    return str(int(found.group(2))) + found.group(1)[len(found.group(2)):] if found else None


def finding_key(url: Optional[str], page_ref: object, external_reference: object) -> Optional[str]:
    """``oag:<report>:p<PDF page>:<paragraph>``, or None if any part is unknown."""
    report = report_for_url(url)
    page, paragraph = page_number(page_ref), paragraph_label(external_reference)
    if report is None or page is None or paragraph is None:
        return None
    return f"oag:{report['key']}:p{page}:{paragraph}"


@lru_cache(maxsize=1)
def _entries() -> Dict[str, dict]:
    """Every entry held. A broken file loses its own words, not the page."""
    entries: Dict[str, dict] = {}
    for path in sorted(FOLDER.glob("*/*.json")):
        try:
            findings = json.loads(path.read_text(encoding="utf-8"))["findings"]
            entries.update({key: entry for key, entry in findings.items() if isinstance(entry, dict)})
        except (OSError, ValueError, KeyError, AttributeError):
            logger.exception("Plain words file can't be read: %s", path.name)
    return entries


def plain_entry(key: Optional[str]) -> Optional[dict]:
    return _entries().get(key) if key else None


_SUM = re.compile(r"(\d(?:[\d,]*\d)?(?:\.\d+)?)(?:\s*(thousand|million|billion|trillion)\b)?", re.IGNORECASE)
_TIMES = {"thousand": 10**3, "million": 10**6, "billion": 10**9, "trillion": 10**12}


def prints_sum(text: Optional[str], amount: Decimal) -> bool:
    """Is this sum in the text? "Kshs.19.1 billion" and "2,229709,903" count."""
    return any(
        Decimal(number.replace(",", "")) * _TIMES.get(unit.lower(), 1) == amount
        for number, unit in _SUM.findall(" ".join((text or "").split()))
    )


def persons_amount(key: Optional[str], text: Optional[str]) -> Optional[Decimal]:
    """The sum a person named for this finding, if its own text prints it.

    A key says where a paragraph is, not what it says. When a report is read
    again and the words there change, the old sum must not stay with them.
    """
    value = (plain_entry(key) or {}).get("amount")
    if value is None or isinstance(value, bool):
        return None
    amount = Decimal(str(value))
    return amount if prints_sum(text, amount) else None


def finding_amount(
    title: Optional[str], text: Optional[str], *, county: bool, key: Optional[str] = None
) -> Optional[Decimal]:
    """The one sum in question. A person's entry wins, also when it says none.

    It doesn't when it names a sum the text doesn't print: then the rule decides.
    """
    entry = plain_entry(key)
    if entry is not None and "amount" in entry:
        amount = persons_amount(key, text)
        if amount is not None or entry["amount"] is None:
            return amount
    return disputed_amount(title, text, county=county)


def finding_amount_label(key: Optional[str], text: Optional[str]) -> str:
    """A person's label belongs to a person's amount, and to no other."""
    label = (plain_entry(key) or {}).get("amount_label")
    return label if label and persons_amount(key, text) is not None else AMOUNT_LABEL


def split_heading(text: Optional[str], title: Optional[str]) -> str:
    """The finding without the heading the report prints in front of it."""
    text = " ".join((text or "").split())
    title = " ".join((title or "").split())
    if title and text.lower().startswith(title.lower()) and len(text) > len(title):
        return text[len(title) :].strip()
    return text


def stored_finding_amount(audit, url: Optional[str], *, county: bool) -> Optional[float]:
    """The amount to show for a stored finding.

    ``audits.amount`` is not trusted on its own: rows read before the rule
    existed hold the paragraph's only sum, which is usually background.
    """
    provenance = audit.provenance
    first = provenance[0] if isinstance(provenance, list) and provenance else provenance
    title = first.get("title") if isinstance(first, dict) else None
    value = finding_amount(
        title if isinstance(title, str) else None,
        audit.finding_text,
        county=county,
        key=finding_key(url, audit.page_ref, audit.external_reference),
    )
    return None if value is None else float(value)
