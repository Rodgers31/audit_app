"""Which sum, if any, an audit finding disputes.

Auditors open most findings with background: "The statement of financial
position reflects a balance of Kshs.X. However, ...". Showing X as the amount
of the finding tells a reader that X is in question when only a part of it is,
or none. So an amount is given only when the auditor's own sentence attacks
that exact sum, and only when there is one such sum. When unsure, no amount.

A person's reading always wins over this rule: see
``services/audit_plain_words.py``.

How often it is wrong: on two samples of findings nobody had looked at while
the rule was written, 2 of 40 amounts were wrong (both showed a whole bank
balance), and after fixing that, 0 of 30. It stays silent on many findings that
do dispute a sum. The cases read by hand are in
``tests/fixtures/audit_disputed_amounts.json``.
"""

from __future__ import annotations

import re
from decimal import Decimal
from typing import List, Optional, Set, Tuple

#: Three digits after the point are not cents: "Kshs.215,871.704" is a misprint,
#: and reading it as 215,871 makes 215.9 million a thousand times too small.
_MONEY = re.compile(
    r"K(?:sh|hs|ES)s?\s*\.?\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?)(?![\d,]*\d)(?!\.\d{3})", re.IGNORECASE)
#: A full stop ends a sentence only before a capital, and never in "Kshs.",
#: "No." or a paragraph number.
_SENTENCE_END = re.compile(r"(?<!Kshs)(?<!Ksh)(?<!No)(?<!Nos)(?<=[a-zA-Z)%\d;:\]-])\.\s+(?=[A-Z(])")
_ANY_SUM = re.compile(r"(?<![\d,])\d{1,3}(?:,\d{3}){1,}(?![\d,]*\d)")

#: Findings about a rule or a rate. Any sum in them sets the scene.
_BACKGROUND_TITLE = re.compile(
    r"budgetary control|budget performance|budget execution|absorption|under[- ]?expenditure"
    r"|performance of (?:own|revenue)|revenue performance|asset register|assets register|fixed asset"
    r"|non-current asset|management of assets|asset management|one[- ]third|ethnic|disabilit|gender"
    r"|wage bill|fiscal responsibility|prior year|going concern|staff establishment|ownership document"
    r"|deviation from|project implementation|over[- ]?expenditure and|capacity building levy|internal audit|risk management|late exchequer|audit committee",
    re.IGNORECASE,
)
#: What the sum is, when that makes it scenery: a whole balance of assets, a
#: whole year's money, a budget, or the price of a contract.
_BACKGROUND_NOUN = re.compile(
    r"(?:asset|property|plant|equipment balance|net book value|historical cost|total payments"
    r"|total receipts|total expenditure|total revenue|budget\w*|allocat\w+|appropriation|withdraw\w+"
    r"|contract (?:sum|price|amount)|contract cost|tender (?:sum|price)|sum of|cost of|awarded|target"
    r"|opening balance|closing balance)[^.;]{0,45}$"
    r"|\breflect(?:s|ed|ing)?\b[^.;]{0,140}$",
    re.IGNORECASE,
)
#: "an unexplained variance of", "unsupported payments amounting to".
_ATTACK_BEFORE = re.compile(
    r"\b(?:unexplained|unreconciled|un-?reconciled|unsupported|un-?supported|unaccounted|unauthori[sz]ed"
    r"|irregular(?:ly)?|un-?procedural|nugatory|wasteful|fruitless|ineligible|overpa(?:id|yment\w*)"
    r"|over-?payment\w*|unbudgeted|undisclosed|unremitted|un-?surrendered|double payment|duplicate"
    r"|misappropriat\w+|loss|lost|(?<!at )variance|difference|discrepanc\w+|understate\w+|overstate\w+"
    r"|under-?banking|avoidable|excess(?:ive)? (?:payment|expenditure))\b[^.;]{0,70}$",
    re.IGNORECASE,
)
_ATTACK_AFTER = re.compile(
    r"^[^.;]{0,170}?(?:\b(?:was|were|is|are|had|has|have)\s+(?:also\s+)?(?:not|never)\s+(?:been\s+|yet been\s+)?"
    r"(?:adequately\s+|fully\s+|properly\s+)?(?:support|provid|explain|reconcil|account|surrender|recover|remit"
    r"|disclos|record|refund|confirm|bank|transfer|deliver|approv|authori[sz]|budget|includ|justif|receipt|deduct)\w*"
    r"|\bcould not be (?:confirmed|verified|ascertained|explained|traced|accounted|established)"
    r"|\b(?:was|were) (?:irregular|unsupported|voided|paid (?:irregularly|in excess)|overpaid|double)"
    r"|\bwithout (?:any )?(?:support|approv|authori|evidence|a budget|budget|proper|competitive|contract|surrender)\w*"
    r"|\bremained? (?:unexplained|unreconciled|unsupported|unaccounted|un-?surrendered))",
    re.IGNORECASE,
)
#: "124.2 Payments to a County Officer": one finding holding several.
_PART = re.compile(r"(?<![\d,.])(\d{1,4}\.\d{1,2})\.?\s+(?=[A-Z])")
_CONCLUSION = re.compile(r"^(?:I ?n the circumstances|Consequently|As a result|In the absence|Under the circumstances)", re.IGNORECASE)
_DOUBT = re.compile(
    r"\b(?:accuracy|regularity|propriety|validity|completeness|existence|recoverability|occurrence|authenticity"
    r"|value for money|effectiveness|lawfulness|eligibility|fair statement|full utili[sz]ation)\b.*"
    r"\bcould not be (?:confirmed|ascertained|established)",
    re.IGNORECASE,
)


#: A gap is a sum in its own right, whatever balance the conclusion goes on to
#: doubt. So is a set of cancelled payments.
_GAP = re.compile(
    r"\b(?:variance|difference|discrepanc\w+|understate\w+|overstate\w+|overpa\w+|over-?payment\w*)\b[^.;]{0,70}$",
    re.IGNORECASE,
)
_CANCELLED = re.compile(r"^[^.;]{0,60}\b(?:was|were) voided\b", re.IGNORECASE)
#: A sentence that opens a second problem.
_ANOTHER = re.compile(
    r"^(?:\W*(?:Further(?:more)?|In addition|Additionally|Moreover|Also|Similarly|Besides|It was (?:also|further))\b"
    r"|.{0,3}\(?(?:[ivx]{1,4}|[a-h])[).])",
    re.IGNORECASE,
)


def _number(match) -> Decimal:
    return Decimal(match.group(1).replace(",", ""))


def _untitled(title: Optional[str], text: str) -> str:
    """Drop the heading a finding opens with: "Irregular Payment of ..." is
    not a claim about the first sum after it."""
    title = " ".join((title or "").split())
    return text[len(title):].strip() if title and text.lower().startswith(title.lower()) else text


def _sentences(text: str) -> List[str]:
    # A table has no full stop after its last row, so the conclusion below it
    # would run on from the last figure.
    text = re.sub(r"(?<=[^.])\s+(?=(?:I ?n the circumstances|Under the circumstances)\b)", ". ", text)
    return [part.strip() for part in _SENTENCE_END.split(text) if part.strip()]


def _attacked(text: str) -> Tuple[Set[Decimal], Set[Decimal], Set[Decimal], bool]:
    """Sums attacked where they stand; which of them stand on their own; sums
    the conclusion doubts; and whether a second problem brings its own sums."""
    direct: Set[Decimal] = set()
    whole: Set[Decimal] = set()
    doubted: Set[Decimal] = set()
    another: Set[Decimal] = set()
    for sentence in _sentences(text):
        found = list(_MONEY.finditer(sentence))
        if _CONCLUSION.match(sentence) and _DOUBT.search(sentence):
            doubted |= {_number(m) for i, m in enumerate(found)
                        if not _BACKGROUND_NOUN.search(sentence[found[i - 1].end() if i else 0 : m.start()])}
            continue
        if _ANOTHER.match(sentence):
            another |= {_number(m) for m in found}
        for i, match in enumerate(found):
            before = sentence[found[i - 1].end() if i else 0 : match.start()]
            after = sentence[match.end() : found[i + 1].start() if i + 1 < len(found) else len(sentence)]
            if re.match(r"[^.;]{0,30}\bat variance\b", after):
                continue  # one side of a comparison, not the gap itself
            attacked_after = _ATTACK_AFTER.match(after) and not _BACKGROUND_NOUN.search(before)
            if not attacked_after and not _ATTACK_BEFORE.search(before):
                continue
            direct.add(_number(match))
            if _GAP.search(before) or _CANCELLED.match(after):
                whole.add(_number(match))
            elif i and re.search(r"\band\b", before) and len(before) <= 90:
                direct.add(_number(found[i - 1]))  # "Kshs.X and Kshs.Y were not supported"
    return direct, whole, doubted, bool(another - doubted)


#: More than any county's budget for a year (Nairobi's, the largest, is KES
#: 44.6 billion). A larger sum in a county finding is a slip in the report or
#: in reading it: one Nairobi finding prints KES 1.16 trillion.
COUNTY_CEILING = Decimal(45_000_000_000)


def disputed_amount(
    title: Optional[str], text: Optional[str], *, county: bool = False
) -> Optional[Decimal]:
    """The one sum this finding disputes, or None."""
    value = _one_disputed_sum(title, text)
    return None if value is not None and county and value > COUNTY_CEILING else value


def _whole_balance(text: str, value: Decimal) -> bool:
    """Is this the balance the finding opened with, with other sums under it?

    Compared loosely, because the report sometimes prints the same balance two
    ways: Kshs.350,629,392 at the top and Kshs.350,698,452 at the end.
    """
    sums = list(_MONEY.finditer(text))
    opening = sums[0]
    same = abs(_number(opening) - value) <= value / 100
    reflected = re.search(r"\breflect\w*\b[^.;]*$", text[: opening.start()])
    others = any(abs(_number(m) - value) > value / 100 for m in sums)
    return bool(same and reflected and others)


def _one_disputed_sum(title: Optional[str], text: Optional[str]) -> Optional[Decimal]:
    text = _untitled(title, " ".join((text or "").split()))
    if _BACKGROUND_TITLE.search(title or ""):
        return None
    if len(set(_PART.findall(text))) > 1:
        return None  # two or more problems under one number, each with its own sums
    direct, whole, doubted, another = _attacked(text)
    if another:
        return None  # the finding goes on to a second problem with a sum of its own
    if len(direct) == 1:
        value = next(iter(direct))
        # The conclusion doubts a different sum: which one is in question?
        return value if value in whole or not doubted or value in doubted else None
    if not direct and len(doubted) == 1:
        # "The accuracy of the balance of Kshs.X could not be confirmed". If
        # smaller sums came after X, they are the problem and X is the whole
        # they sit in. The auditor names no single one, and neither do we.
        value = next(iter(doubted))
        if _whole_balance(text, value):
            return None
        first = next(m.end() for m in _MONEY.finditer(text) if _number(m) == value)
        later = (Decimal(m.group().replace(",", "")) for m in _ANY_SUM.finditer(text, first))
        return None if any(1000 <= other < value for other in later) else value
    return None
