"""Read the Auditor-General's own lists of verdicts out of a report.

Every national report and every county executives volume ends with appendices
that list each audited account under the opinion it was given:

    Appendix A: Unmodified Opinion
    NO.   MINISTRIES, DEPARTMENTS AND AGENCIES (MDAS)/DONOR FUNDED PROJECTS
    1.    The National Treasury

A verdict is read from those lists and from nowhere else. It is never worked
out from the findings: a clean account can have many findings, and a
"Basis for Qualified Opinion" heading belongs to one account of a vote that may
hold ten.

The four codes are the ones every page uses: ``clean``, ``parts``, ``wrong``
and ``unjudged``.
"""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import asdict, dataclass
from typing import Dict, Iterable, List, Optional, Sequence

VERDICTS = ("clean", "parts", "wrong", "unjudged")

#: The auditor's word for the opinion, on its leading word. "Unqualified" is
#: the older name of "Unmodified", so this must never be a substring test:
#: "unqualified" contains "qualified".
_CODES = {
    "unmodified": "clean",
    "unqualified": "clean",
    "qualified": "parts",
    "adverse": "wrong",
    "disclaimer": "unjudged",
}

_APPENDIX = re.compile(
    r"^Appendix\s+([A-D])\s*[:\-–]\s*(?:Certificates with\s+)?"
    r"(Unmodified|Unqualified|Qualified|Adverse|Disclaimer)\b",
    re.IGNORECASE,
)
_ROW = re.compile(r"^(\d{1,3})\s*\.?\s+(\S.*)$")
_COLUMN_HEADER = re.compile(
    r"^(?:NO\.?|MINISTR(?:Y|IES)|PROJECTS?|FUNDED|DEPARTMENTS?|AGENC(?:Y|IES)"
    r"|\(?MDAS?\)?|DONOR|AND)(?:\s|[,.()/]|$)"
)
#: "41. 44 Migori Qualified". The report wraps some rows after the county code,
#: so this runs over the page with its line breaks folded.
_COUNTY_ROW = re.compile(
    r"(?<!\S)(\d{1,2})\.?\s+(\d{1,2})\s+([A-Z][A-Za-z/’' \-]*?)\s+"
    r"(Unmodified|Unqualified|Qualified|Adverse|Disclaimer)(?!\S)"
)


class VerdictListError(ValueError):
    """The list could not be read whole. Nothing is published from it."""


@dataclass(frozen=True)
class ListedVerdict:
    number: int
    name: str
    verdict: str
    pdf_page: int


def verdict_code(label: object) -> Optional[str]:
    """``"Qualified Opinion"`` -> ``"parts"``; anything unknown -> ``None``."""
    words = re.findall(r"[a-z]+", str(label or "").lower())
    return _CODES.get(words[0]) if words else None


def _clean(text: str) -> str:
    text = re.sub(r"\s+", " ", text).strip()
    return re.sub(r"\s+([,.;:)])", r"\1", text)


def _is_header(line: str) -> bool:
    return bool(_COLUMN_HEADER.match(line)) and line.upper() == line


def parse_national_verdicts(pages: Sequence) -> List[ListedVerdict]:
    """Every account in Appendices A to D, in the order the report lists them.

    Each appendix numbers its own rows from 1. A list whose numbers do not run
    1, 2, 3 without a gap is refused, because a missing row would be a missing
    verdict that nobody would notice.
    """
    out: List[ListedVerdict] = []
    verdict: Optional[str] = None
    expected = 1
    row: Optional[dict] = None

    def close() -> None:
        nonlocal row
        if row is not None:
            out.append(
                ListedVerdict(row["no"], _clean(" ".join(row["name"])), row["verdict"], row["page"])
            )
            row = None

    for page in pages:
        lines = [line.strip() for line in page.text.split("\n")]
        lines = [line for line in lines if line]
        if lines and lines[-1].isdigit():
            lines.pop()
        heading_at = next((i for i, line in enumerate(lines[:4]) if _APPENDIX.match(line)), None)
        if heading_at is None:
            if verdict is not None:
                break  # the lists are the last thing in the report
            continue
        code = verdict_code(_APPENDIX.match(lines[heading_at]).group(2))
        if code != verdict:
            close()
            verdict, expected = code, 1
        for line in lines[heading_at + 1 :]:
            another = _APPENDIX.match(line)
            if another:
                close()
                verdict, expected = verdict_code(another.group(2)), 1
                continue
            match = _ROW.match(line)
            if match and int(match.group(1)) == expected:
                close()
                row = {"no": expected, "name": [match.group(2)], "verdict": verdict,
                       "page": page.page_number}
                expected += 1
            elif row is not None and not _is_header(line):
                row["name"].append(line)
        close()
    close()
    if not out:
        raise VerdictListError("no verdict list found in the report")
    return out


def parse_county_verdicts(pages: Sequence) -> List[ListedVerdict]:
    """The 47 county executives and the opinion each was given."""
    out: Dict[int, ListedVerdict] = {}
    for page in pages:
        for match in _COUNTY_ROW.finditer(" ".join(page.text.split())):
            code = int(match.group(2))
            name = _clean(match.group(3))
            if not 1 <= code <= 47:
                raise VerdictListError(f"unreadable county row: {match.group(0)!r}")
            if code in out:
                raise VerdictListError(f"county {code} is listed twice")
            out[code] = ListedVerdict(
                code, name, _CODES[match.group(4).lower()], page.page_number
            )
    if sorted(out) != list(range(1, 48)):
        missing = sorted(set(range(1, 48)) - set(out))
        raise VerdictListError(f"counties missing from the list: {missing}")
    return [out[code] for code in sorted(out)]


def count_verdicts(verdicts: Iterable[ListedVerdict]) -> Dict[str, int]:
    """All four codes, so a verdict nobody received reads 0 and not "missing"."""
    counts = Counter(v.verdict for v in verdicts)
    return {code: counts.get(code, 0) for code in VERDICTS}


def as_rows(verdicts: Iterable[ListedVerdict]) -> List[dict]:
    return [asdict(v) for v in verdicts]


__all__ = [
    "ListedVerdict", "VERDICTS", "VerdictListError", "as_rows", "count_verdicts",
    "parse_county_verdicts", "parse_national_verdicts", "verdict_code",
]
