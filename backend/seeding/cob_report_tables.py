"""Read the Controller of Budget's own tables, row by row, with their pages.

The county and national budget reports print the same kinds of table every
year, but not the same layout: a column moves, a county's name breaks over two
lines, a cell is left empty. This module turns the cells pdfplumber finds on a
page into named rows, and checks every column against the total row the report
prints under it. It never fills a gap: a cell the report leaves empty is
``None``, and a column that does not add up is reported, not corrected.

Nothing here opens a file or the network. ``scripts/build_cob_reference.py``
does that, and writes what this module returns to ``data/reference``.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from typing import Dict, Iterable, List, Mapping, Optional, Sequence, Tuple

from .pdf_parsers import KENYAN_COUNTIES, canonical_county_label
from .utils import slugify_entity

#: One pdfplumber page: its tables, each a list of rows of cell text.
PageTables = Mapping[int, Sequence[Sequence[Sequence[Optional[str]]]]]

MILLION = Decimal(1_000_000)
_DASHES = {"-", "–", "—", "__", "_"}
_NUMBER = re.compile(r"-?\(?\d[\d,]*(?:\.\d+)?\)?")

COUNTY_SLUGS: Tuple[str, ...] = tuple(
    sorted(slugify_entity(name, county_suffix=False) for name in KENYAN_COUNTIES)
)


class ReportTableError(ValueError):
    """The page does not hold the table this module was told to read.

    ``problem`` and ``where`` say the same for a program: what is wrong, and in which table, row and page.
    """

    def __init__(self, words: str, problem: Optional[str] = None, **where):
        super().__init__(words)
        self.problem, self.where = problem, where


def squash(text: Optional[str]) -> str:
    """One line of text, with the report's end-of-line hyphens closed up."""
    joined = re.sub(r"(?<=[a-z])-\s*\n\s*(?=[a-z])", "", text or "")
    return re.sub(r"\s+", " ", joined).strip()


def printed_number(cell: Optional[str]) -> Optional[Decimal]:
    """The number a cell prints; a dash is a printed nil; anything else None.

    ``None`` covers both an empty cell and one this cannot read. The callers
    tell the two apart with ``is_blank`` when it matters.
    """
    text = re.sub(r"\s+", "", cell or "")
    if not text:
        return None
    if text in _DASHES:
        return Decimal(0)
    if not _NUMBER.fullmatch(text):
        return None
    negative = text.startswith("(") and text.endswith(")")
    try:
        value = Decimal(text.strip("()").replace(",", ""))
    except InvalidOperation:
        return None
    return -value if negative else value


def is_blank(cell: Optional[str]) -> bool:
    return not (cell or "").strip()


def is_dash(cell: Optional[str]) -> bool:
    return re.sub(r"\s+", "", cell or "") in _DASHES


def county_slug(label: Optional[str]) -> Optional[str]:
    """``"Tharaka-\\nNithi*"`` -> ``"tharaka-nithi"``; None if it is no county."""
    cleaned = re.sub(r"\(.*?\)|\*", "", squash(label))
    name = canonical_county_label(cleaned)
    slug = slugify_entity(name, county_suffix=False)
    return slug if slug in COUNTY_SLUGS else None


@dataclass(frozen=True)
class TableSpec:
    """Where a county table stands and what its columns mean.

    ``columns`` names the numeric cells after the county's name, in printed
    order; ``None`` skips one. ``additive`` are the columns whose rows must
    add up to the printed total.
    """

    name: str
    number: str
    pages: Tuple[int, ...]
    header: str
    columns: Tuple[Optional[str], ...]
    additive: Tuple[str, ...]
    scale: Decimal = MILLION
    percent: Tuple[str, ...] = ()
    counts: Tuple[str, ...] = ()
    #: How many earlier tables with the same heading end on these pages first.
    after_totals: int = 0


@dataclass
class CountyTable:
    spec: TableSpec
    rows: Dict[str, dict] = field(default_factory=dict)
    total: Optional[dict] = None

    @property
    def pages(self) -> List[int]:
        found = {row["page"] for row in self.rows.values()}
        if self.total:
            found.add(self.total["page"])
        return sorted(found)


def _value(spec: TableSpec, column: str, cell: Optional[str]):
    number = printed_number(cell)
    if number is None:
        return None
    if column in spec.percent:
        return float(number)
    if column in spec.counts:
        return int(number)
    return int((number * spec.scale).to_integral_value())


def _row(spec: TableSpec, page: int, cells: Sequence[Optional[str]]) -> dict:
    row = {"page": page}
    row.update({
        column: _value(spec, column, cell)
        for column, cell in zip(spec.columns, cells)
        if column is not None
    })
    if cells and all(is_dash(c) or is_blank(c) for c in cells):
        row["all_dashes"] = True
    return row


def read_county_table(tables: PageTables, spec: TableSpec) -> CountyTable:
    """Every county row and the printed total of one table.

    Raises if a county is missing or printed twice, or if there is no total
    row: a table that is only partly read must never look like a whole one.
    """
    result = CountyTable(spec)
    width = len(spec.columns)
    to_skip = spec.after_totals
    for page in spec.pages:
        for table in tables.get(page, ()):
            heading = squash(" ".join(c or "" for row in table[:2] for c in row))
            if not re.search(spec.header, heading, re.I):
                continue
            for raw in table:
                cells = list(raw)
                label = cells[0]
                numbers = (cells[1:] + [None] * width)[:width]
                if re.fullmatch(r"(grand\s+)?totals?(\s*\(.*\))?", squash(label), re.I):
                    if to_skip:
                        to_skip -= 1
                        continue
                    if result.total is not None:
                        raise ReportTableError(f"{spec.name}: two total rows")
                    result.total = _row(spec, page, numbers)
                    continue
                slug = county_slug(label)
                if slug is None or all(is_blank(c) for c in numbers):
                    continue
                if to_skip or result.total is not None:
                    continue
                if slug in result.rows:
                    raise ReportTableError(f"{spec.name}: {slug} is printed twice")
                result.rows[slug] = _row(spec, page, numbers)
    missing = sorted(set(COUNTY_SLUGS) - set(result.rows))
    if missing:
        raise ReportTableError(f"{spec.name}: no row for {', '.join(missing)}", "county_missing",
                               table=spec.number, county=missing[0], page=spec.pages[0])
    if result.total is None:
        raise ReportTableError(f"{spec.name}: no total row", "no_total_row", table=spec.number, page=spec.pages[-1])
    return result


#: 47 rows, each rounded to KSh 0.01 million, can miss a total by this much.
ROW_ROUNDING = 47 * 5_000


def column_differences(table: CountyTable, tolerance: int = ROW_ROUNDING) -> Dict[str, int]:
    """Columns whose rows do not add up to the printed total, with the gap."""
    gaps = {}
    for column in table.spec.additive:
        added = sum(row[column] or 0 for row in table.rows.values())
        gap = added - (table.total.get(column) or 0)
        allowed = 0 if column in table.spec.counts else tolerance
        if abs(gap) > allowed:
            gaps[column] = gap
    return gaps


_ANNEX_PARTS = ("balance", "share", "grants", "own_ordinary", "own_hospital", "own_aia", "other", "total")


def read_receipts_annex(tables: PageTables) -> dict:
    """Annex I: what each county expected and received, by kind of money.

    A page footer runs down the margin of this landscape table and its letters
    land in the first column, so a county is matched by how the label *ends*.
    """
    keys = {re.sub(r"[^a-z]", "", slug): slug for slug in COUNTY_SLUGS}
    rows, total = {}, None
    for page, found in sorted(tables.items()):
        for table in found:
            marks = next((r for r in table if "a" in r and "b" in r and "p= i" in squash(" ".join(c or "" for c in r))), None)
            if marks is None:
                continue
            start = marks.index("a")
            for raw in table:
                label = re.sub(r"[^a-z]", "", "".join(c or "" for c in raw[:start]).lower())
                cells = [printed_number(c) for c in raw[start:start + 16]]
                if sum(c is not None for c in cells) < 8:
                    continue
                expected, received = (
                    {part: None if c is None else int(c * MILLION) for part, c in zip(_ANNEX_PARTS, half)}
                    for half in (cells[:8], cells[8:])
                )
                row = {"page": page, "expected": expected, "received": received}
                if label.endswith("total"):
                    total = row
                    continue
                slug = next((s for k, s in sorted(keys.items(), key=lambda i: -len(i[0])) if label.endswith(k)), None)
                if slug is None or slug in rows:
                    raise ReportTableError(f"Annex I, p. {page}: unexpected row {label!r}")
                rows[slug] = row
    if set(rows) != set(COUNTY_SLUGS) or total is None:
        raise ReportTableError(f"Annex I: {len(rows)} counties, total {total is not None}")
    gaps = {}
    for half in ("expected", "received"):
        for part in _ANNEX_PARTS:
            gap = sum(r[half][part] or 0 for r in rows.values()) - (total[half][part] or 0)
            if abs(gap) > 500_000:
                gaps[f"{half}.{part}"] = gap
    return {"table": "Annex I", "pages": sorted({r["page"] for r in rows.values()}), "rows": rows,
            "printed_total": total, "rows_differ_from_printed_total": gaps}


# ── Money a county raises, stream by stream (Chapter 3) ─────────────────────

_SECTIONS = (
    ("own", r"ordinary\s+own|own\s*-?\s*source|^osr\b"),
    ("hospital", r"facilit(y|ies)\s*improvement|\bfif\b"),
    ("aia", r"appropriations?\s*-?\s*in\s*-?\s*aid|\ba\s*\.?-?i\s*\.?-?a\b"),
    ("balance", r"unspent|balance"),
    ("share", r"equitable"),
    ("grants", r"additional\s+allocation|conditional|grants?"),
    ("other", r"other\s+(revenue|source|receipt)"),
)
OWN_SECTIONS = ("own", "hospital", "aia")


def _section(label: str) -> Optional[str]:
    text = squash(label).lower()
    for key, pattern in _SECTIONS:
        if re.search(pattern, text):
            return key
    return None


def _revenue_columns(raw: Sequence[Optional[str]]) -> Dict[str, int]:
    """Which cell holds what, read from the table's own heading.

    Counties print different columns, and some give no "arrears" column. A
    heading may break as "Target-ed" or lose its first letter to the cell
    before it ("argeted"). ``received`` is cash; ``raised`` adds what the
    county billed and has not collected, the basis of the summary table.
    """
    found: Dict[str, int] = {}
    for index, cell in enumerate(raw):
        text = re.sub(r"[^a-z]", "", (cell or "").lower())
        if not text or index == 0 or "stream" in text:
            continue
        if "target" in text or text.startswith("argeted"):
            found.setdefault("target", index)
        elif "total" in text:
            found.setdefault("raised", index)
        elif "arrears" in text or "receivable" in text:
            found.setdefault("billed", index)
        elif "actual" in text or "receipt" in text:
            found.setdefault("received", index)
    return found


def _is_revenue_header(raw: Sequence[Optional[str]]) -> bool:
    letters = re.sub(r"[^a-z]", "", "".join(c or "" for c in raw[:3]).lower())
    return "revenuestream" in letters


def _revenue_label(raw: Sequence[Optional[str]], columns: Dict[str, int]) -> str:
    """The name of a line, without its number, from the cells before the first figure."""
    first, second = (raw[0] or ""), (raw[1] or "") if min(columns.values(), default=2) > 1 else ""
    # A long name wraps around its own line number, which then stands alone.
    second = re.sub(r"\n\s*\d{1,2}\s*\n", "\n", second)
    if re.fullmatch(r"\s*([\divx]{1,3}|[A-Za-z])?[.)]?\s*", first):
        label = second or first
    else:
        label = first + second
    return squash(re.sub(r"^\s*(\d{1,2}|[A-Z]|[a-z](?=\s+[A-Z]))\s+(?=\S)", "", label))


def read_revenue_streams(pages: Iterable[Tuple[int, Sequence]]) -> Dict[str, dict]:
    """The own-source streams of one county's Revenue Performance table.

    One entry per section: the county's own income, hospital fees (FIF) and
    appropriations in aid. A section's streams are kept only when what was
    received adds up to the sub-total printed under them, and the targets do
    too where the report prints targets by stream; otherwise it comes back
    with ``"adds_up": False`` and no streams, because a list that misses a
    line would read as the whole list. ``raised`` (cash plus bills sent out)
    has misprints of its own, so a list keeps it only where it adds up.
    """
    sections: Dict[str, dict] = {}
    current: Optional[str] = None
    lines: List[dict] = []
    measures = ("target", "received", "raised")

    def close(subtotal: dict, page: int) -> None:
        nonlocal current, lines
        if current in OWN_SECTIONS and current not in sections:
            allowed = max(2, len(lines))
            fits = {
                m: abs(sum(x[m] or 0 for x in lines) - (subtotal[m] or 0)) <= allowed
                for m in measures
            }
            targets_printed = any(x["target"] for x in lines)
            adds = bool(lines) and fits["received"] and (fits["target"] or not targets_printed)
            for line in lines:
                if not targets_printed:
                    line["target"] = None
                if not fits["raised"]:
                    line["raised"] = None
            sections[current] = {
                **subtotal, "page": page, "adds_up": adds, "streams": lines if adds else [],
            }
        current, lines = None, []

    columns: Dict[str, int] = {}
    for page, table in pages:
        header = next((r for r in table[:2] if _is_revenue_header(r)), None)
        if header is None:
            continue
        columns = _revenue_columns(header) or columns
        for raw in table:
            if len(raw) < 3 or raw is header:
                continue
            label = _revenue_label(raw, columns)
            figures = {m: _shillings(raw[columns[m]]) if columns.get(m, 99) < len(raw) else None
                       for m in measures}
            if "raised" not in columns:
                figures["raised"] = figures["received"]
            compact = re.sub(r"[^a-z]", "", label.lower())
            if compact in ("total", "grandtotal"):
                return sections
            if compact in ("subtotal", "subtotals"):
                close(figures, page)
                continue
            if all(is_blank(c) or is_dash(c) or c.strip().endswith("%") for c in raw[2:]):
                key = _section(label)
                if key:
                    if current is not None and lines:
                        close(dict.fromkeys(measures), page)
                    current, lines = key, []
                continue
            # A line may stand without a name, as Embu's only appropriation in aid does.
            if current is None or (not label and not (figures["target"] or figures["received"])):
                continue
            lines.append({"name": label, **figures, "page": page})
    return sections


def _shillings(cell: Optional[str]) -> Optional[int]:
    number = printed_number(cell)
    return None if number is None else int(number.to_integral_value())


# ── The national report ─────────────────────────────────────────────────────

@dataclass(frozen=True)
class OfficeTotal:
    name: str
    table: str
    page: int
    given: int
    spent: int
    #: Sub-programme lines printed above the total: (name, given, spent, page).
    lines: Tuple[Tuple[str, int, int, int], ...] = ()
    #: What the lines add up to, for the caller to hold against the total.
    lines_given: int = 0
    lines_spent: int = 0


def _tidy_office(name: str) -> str:
    text = squash(name)
    trailing = re.match(
        r"Programme\s+and\s+Sub-?\s*Programme\s+Performance\s*(?:for|of|by|-)\s*(?:the\s+)?(.+)$", text
    )
    if trailing:
        return trailing[1].strip(" .-")
    text = re.sub(r"\s*\b(Sub-)?Programmed?s?\b.*$", "", text)
    return re.sub(r"^The\s+", "", text).strip(" -")


def read_office_totals(
    tables: PageTables, texts: Sequence[str], first: int, last: int
) -> List[OfficeTotal]:
    """The TOTAL row of every "Programme and Sub-Programme" table in a range.

    Each ministry, department or commission has one such table, captioned with
    its name. The figures are the revised gross estimate and expenditure.
    """
    captions = []
    for page in range(first, last + 1):
        for match in re.finditer(r"(Table\s+4\.\d+):\s*(.+(?:\n.+)?)", texts[page - 1]):
            caption = squash(match[2])
            if re.match(r"Non-?\s?Financial", caption, re.I) or not re.search(
                r"Programmed?s?\b", caption
            ):
                continue
            if re.search(r"Implementation|Exchequer Issues", caption.split("Programme")[0]):
                continue
            captions.append((page, squash(match[1]), _tidy_office(match[2])))
    groups = _programme_groups(tables, first, last)
    found = []
    for index, (page, number, name) in enumerate(captions):
        stop = min(page + 1, captions[index + 1][0] if index + 1 < len(captions) else last + 1)
        match = next((g for g in groups if page <= g["page"] <= stop), None)
        if match is None:
            # The 2025/26 report captions one table of results as if it were a
            # table of money (Table 4.232); that office's money came just before.
            if any(name == earlier.name for earlier in found):
                continue
            raise ReportTableError(f"{number} ({name}), page {page}: no total row", "no_total_row",
                                   table=number, office=name, page=page)
        groups.remove(match)
        found.append(OfficeTotal(
            name, number, match["page"], match["given"], match["spent"], tuple(match["lines"]),
            sum(line[1] for line in match["lines"]), sum(line[2] for line in match["lines"]),
        ))
    return found


def _programme_groups(tables: PageTables, first: int, last: int) -> List[dict]:
    """Programme tables in page order, each ended by its own total row."""
    groups, lines, programme = [], [], ""
    for page in range(first, last + 1):
        for table in tables.get(page, ()):
            if not table or len(table[0]) != 9:
                continue
            if not re.search(r"programme", squash("".join(table[0][:2] and
                             [c or "" for c in table[0][:2]])).replace("- ", ""), re.I):
                continue
            for raw in table[1:]:
                cells = [printed_number(c) for c in raw[2:8]]
                label = squash("".join(c or "" for c in raw[:2]))
                if all(c is None for c in cells):
                    continue
                given, spent = (
                    int((cells[i] if cells[i] is not None else Decimal(0)) * MILLION)
                    for i in (2, 5)
                )
                if re.fullmatch(r"(grand\s*)?totals?", label, re.I):
                    groups.append({"page": page, "given": given, "spent": spent, "lines": lines})
                    lines, programme = [], ""
                    continue
                programme = squash(raw[0]) or programme
                name = squash(raw[1]) or programme
                lines.append((name, given, spent, page))
    return groups


#: What each sector's label contains once everything but letters is dropped.
#: Page-margin text runs into these landscape tables, so the start of a label
#: can be cut off or have stray letters in front of it.
_SECTOR_KEYS = (
    ("agriculture", "rural"),
    ("energy-roads-ict", "frastructure"),
    ("trade-economy", "economics"),
    ("trade-economy", "commercial"),
    ("health", "health"),
    ("education", "education"),
    ("justice-law-order", "justice"),
    ("public-administration", "ministration"),
    ("national-security", "security"),
    ("social-protection", "culture"),
    ("environment-water", "protectionwa"),
    ("environment-water", "waterand"),
)
SECTOR_IDS = tuple(dict.fromkeys(key for key, _ in _SECTOR_KEYS))


def sector_of(words: str) -> Optional[str]:
    """The ministry group a heading or a row names."""
    label = re.sub(r"[^a-z]", "", words.lower())
    return next((key for key, part in _SECTOR_KEYS if part in label), None)


def read_sector_annex(tables: PageTables, page: int, given: int = 0, spent: int = 3) -> dict:
    """One "by sector" annex: ten sectors and the printed total, in shillings.

    ``given`` and ``spent`` say which of the row's numbers to take: a report
    that lists every revision of the estimates prints the last one fourth.
    """
    rows, total = {}, None
    for table in tables.get(page, ()):
        for raw in table:
            first = next((i for i, c in enumerate(raw) if i and printed_number(c) is not None
                          and not is_blank(c)), len(raw))
            label = re.sub(r"[^a-z]", "", "".join(c or "" for c in raw[:first]).lower())
            numbers = [printed_number(c) for c in raw[first:] if not is_blank(c)]
            if len(numbers) <= spent or numbers[given] is None or numbers[spent] is None:
                continue
            row = {"given": int(numbers[given]), "spent": int(numbers[spent]), "page": page}
            if label.endswith("total"):
                total = row
                continue
            key = sector_of(label)
            if key is None or key in rows:
                raise ReportTableError(f"page {page}: unexpected sector row {label!r}")
            rows[key] = row
    if set(rows) != set(SECTOR_IDS) or total is None:
        raise ReportTableError(f"page {page}: {len(rows)} sectors, total {total}")
    for column in ("given", "spent"):
        if abs(sum(r[column] for r in rows.values()) - total[column]) > 10:
            raise ReportTableError(f"page {page}: {column} does not add up")
    return {"rows": rows, "total": total}


__all__ = [
    "COUNTY_SLUGS", "CountyTable", "OWN_SECTIONS", "OfficeTotal", "ReportTableError",
    "SECTOR_IDS", "TableSpec", "column_differences", "county_slug", "printed_number",
    "read_county_table", "read_office_totals", "read_receipts_annex", "read_revenue_streams",
    "read_sector_annex", "sector_of", "squash",
]
