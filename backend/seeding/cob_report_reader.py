"""Read a budget report of the Controller of Budget, whole, without anybody saying where its tables stand.

A PDF goes in. Out comes the record a file in ``data/reference/controller_of_budget``
holds, and the checks as the owner reads them. Every table is found by its title
and held to the total printed under it. What can't be read for certain stops the
report, with the table and the page. Nothing is filled in or worked out to make
it pass.

``scripts/build_cob_reference.py`` uses the same reader for the files of a
release. It adds what a person wrote by hand, as a ``ByHand``.

Nothing here opens the network or a database.
"""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from decimal import Decimal
from pathlib import Path
from typing import Any, Callable, Dict, Iterator, List, Optional, Sequence, Tuple

from .cob_report_tables import (
    COUNTY_SLUGS, MILLION, ReportTableError, TableSpec, column_differences, county_slug, printed_number, read_county_table,
    read_office_totals, read_receipts_annex, read_revenue_streams, read_sector_annex, sector_of, squash,
)

from .isolated_parser import isolated

logger = logging.getLogger("seeding.cob_report_reader")

#: The biggest gaps between a table's rows and its own printed total in the six reports we held on 2 January 2027.
#: Money: Table 2.10 of the counties' report for 2024/25, bills two to three years old. Projects: Table 2.6 of 2025/26.
BIGGEST_GAP, BIGGEST_GAP_IN_PROJECTS = 3_277_460, 1
#: And between a ministry group and the offices under it: public administration, spent, in 2024/25.
BIGGEST_OFFICE_GAP = 2_785_706_740

_MONTH_NAMES = ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")
#: The longest report took 82 seconds on a desk. GitHub's computer is slower, and has one core for it.
MOST_SECONDS = 1200

PARTS = {"": 12, "first-3-months": 3, "first-6-months": 6, "first-9-months": 9}


# ── What we checked, as the owner reads it ───────────────────────────────────

def passed(code: str, **detail) -> dict:
    return {"code": code, "ok": True, "detail": detail, "page": None}


def failed(code: str, problem: str, *, page: Optional[int] = None, **detail) -> dict:
    return {"code": code, "ok": False, "detail": {"problem": problem, **detail}, "page": page}


def misses(tables: Dict[str, dict]) -> List[dict]:
    """Where a table's rows don't make the total printed under them."""
    return [{"table": table["table"], "figure": column, "by": gap, "unit": "projects" if column == "projects" else "KES",
             "page": table["pages"][-1]}
            for table in tables.values() for column, gap in table["rows_differ_from_printed_total"].items()]


def left_out(tables: Dict[str, dict]) -> List[dict]:
    """Each county and the tables it is missing from."""
    return [{"county": county, "what": name, "table": table["table"], "page": row["page"]}
            for name, table in tables.items() for county, row in table["rows"].items() if row.get("absent")]


class Stop(Exception):
    """One check failed, so the report can't go on the site."""

    def __init__(self, problem: str, *, page: Optional[int] = None, **detail):
        super().__init__(problem)
        self.problem, self.page, self.detail = problem, page, detail


def _stop_of(error: ReportTableError, otherwise: str, **where) -> Stop:
    return Stop(error.problem or otherwise, **{**where, **error.where})


@dataclass
class Reading:
    """``body`` is the report's record. It is ``None`` when a check failed."""

    checks: List[dict] = field(default_factory=list)
    body: Optional[dict] = None


@dataclass(frozen=True)
class ByHand:
    """What a person wrote for one report of a release, each with the page it stands on."""

    misprints: Sequence[dict] = ()
    not_reported: Sequence[dict] = ()
    #: Groups of cells a person looked at, and that say nil: {table: counties}.
    nil: Dict[str, Sequence[str]] = field(default_factory=dict)
    notes: Sequence[dict] = ()
    quoted: Dict[str, Any] = field(default_factory=dict)
    aims: Sequence[dict] = ()
    #: An office whose own total row is wrong, put right by ``(offices, sector)``.
    repair: Optional[Callable[[Dict[str, List[dict]], Dict[str, dict]], None]] = None
    #: Parts of the record that file has never had.
    without: Sequence[str] = ()


NOTHING_BY_HAND = ByHand()
#: What the owner's page needs, and a file of a release never had.
ONLY_BEFORE_IT_GOES_UP = ("page_count", "printed_month", "promises_kept")


# ── The PDF ──────────────────────────────────────────────────────────────────

_NUMBER_CELL = re.compile(r"\s*([\divx]{1,3}|[A-Za-z])?[.)]?\s*")
_CAPTION = re.compile(r"^\s*Table\s+(\d\.\d+)\s*[:.]\s*(.*(?:\n.*)?)", re.M)


def flat(text: Optional[str]) -> str:
    """Text as one line, with end-of-line hyphens closed, for matching quotes."""
    text = re.sub(r"(?<=\w)-\s*\n\s*", "", text or "")
    text = text.replace("“", '"').replace("”", '"').replace("’", "'")
    return re.sub(r"\s+", " ", text).strip().lower()


@dataclass(frozen=True)
class Caption:
    number: str   # "2.5"
    title: str
    page: int


class Report:
    """One PDF, opened once, with the page numbers a reader's viewer shows."""

    def __init__(self, path: Path):
        import pdfplumber

        self.path = Path(path)
        self.pdf = pdfplumber.open(path)
        self.page_count = len(self.pdf.pages)
        self._texts: Dict[int, str] = {}
        self._tables: Dict[int, list] = {}

    def text(self, page: int) -> str:
        if page not in self._texts:
            source = self.pdf.pages[page - 1]
            self._texts[page] = source.extract_text() or ""
            source.close()
        return self._texts[page]

    def _placed(self, page: int) -> List[Tuple[float, list]]:
        """The page's tables with where each begins; a label split across two cells is read again whole."""
        if page in self._tables:
            return self._tables[page]
        source = self.pdf.pages[page - 1]
        found = []
        for table in source.find_tables():
            rows = table.extract()
            for row, shape in zip(rows, table.rows):
                boxes = shape.cells
                if (len(row) > 2 and row[0] and row[1] and boxes[0] and boxes[1]
                        and not _NUMBER_CELL.fullmatch(row[0])
                        and not printed_number(row[1]) and row[1].strip()[:1].islower()):
                    box = (boxes[0][0], min(boxes[0][1], boxes[1][1]),
                           boxes[1][2], max(boxes[0][3], boxes[1][3]))
                    row[0], row[1] = "", source.crop(box).extract_text()
            found.append((table.bbox[1], rows))
        source.close()
        self._tables[page] = found
        return found

    def tables(self, page: int) -> list:
        return [rows for _, rows in self._placed(page)]

    def _height_of(self, caption: Caption) -> float:
        """Where on its page a table's title stands."""
        source = self.pdf.pages[caption.page - 1]
        number = re.escape(caption.number)
        found = source.search(rf"(?m)^\s*Table\s+{number}\s*[:.]", return_chars=False, return_groups=False)
        source.close()
        if not found:
            raise Stop("table_not_found", table=f"Table {caption.number}", page=caption.page)
        return found[0]["top"]

    def captions(self, first: int, last: int) -> List[Caption]:
        """Every table's title on these pages, in order. The list of tables at the front isn't one of them."""
        return [Caption(match[1], squash(match[2]), page) for page in range(first, min(last, self.page_count) + 1)
                for match in _CAPTION.finditer(self.text(page)) if "....." not in match[0]]

    def between(self, caption: Caption, after: Optional[Caption], most_pages: int = 6) -> Dict[int, list]:
        """The tables that stand under one title and above the next, page by page."""
        top = self._height_of(caption)
        last = min(after.page if after else caption.page + most_pages, caption.page + most_pages, self.page_count)
        end = self._height_of(after) if after and after.page == last else None
        return {page: [rows for begins, rows in self._placed(page)
                       if (page > caption.page or begins > top) and (page < last or end is None or begins < end)]
                for page in range(caption.page, last + 1)}

    def require(self, page: int, quote: str) -> None:
        if flat(quote) not in flat(self.text(page)):
            raise ReportTableError(f"p. {page} does not say: {quote}")

    def close(self) -> None:
        self.pdf.close()


# ── The cover ────────────────────────────────────────────────────────────────

def dates_of(year: str, part: str) -> Tuple[str, str]:
    """From 1 July to the last day of the months it covers."""
    began = int(year[:4])
    return f"{began}-07-01", {12: f"{began + 1}-06-30", 9: f"{began + 1}-03-31", 6: f"{began}-12-31",
                              3: f"{began}-09-30"}[PARTS[part]]


def cover(report: Report) -> Tuple[Optional[str], Optional[str], Optional[str]]:
    """Kind, year and part as the first two pages say them. ``None`` for what they don't say."""
    from services.handed_in_reports import PARTS as NAMES, said

    words = "\n".join(report.text(page) for page in range(1, min(2, report.page_count) + 1))
    if "controller of budget" not in flat(words):
        return None, None, None
    kind, year, part = said(words)
    return kind, year, NAMES[part] or "" if part is not None else None


def printed_month(report: Report) -> Optional[str]:
    """The month on the cover, like ``2026-08``. Their list gives no day."""
    words = squash(report.text(1)) + " " + squash(report.text(min(2, report.page_count)))
    found = re.search(rf"\b({'|'.join(_MONTH_NAMES)}),? (20\d\d)\b", words, re.I)
    return f"{found[2]}-{_MONTH_NAMES.index(found[1].capitalize()) + 1:02d}" if found else None


def _its_report(report: Report, kind: str, year: str, part: str) -> dict:
    says = cover(report)
    if says != (kind, year, part):
        raise Stop("wrong_cover", page=1, said={"kind": says[0], "year": says[1], "part": says[2]})
    return {"year": year.replace("/", "-"), "part": part or None}


# ── The counties' tables ─────────────────────────────────────────────────────

_INCOME = ("target_ordinary", "target_hospital", "target", "raised_ordinary", "raised_hospital", "raised")
_CLASS = ("salaries", "running_costs", "recurrent_spent", "development_spent", "spent")
_BUDGET = ("recurrent_budget", "development_budget", "budget", "recurrent_spent",
           "development_spent", "spent", "recurrent_rate", "development_rate", "rate")
_BILLS = ("executive_recurrent", "executive_development", "executive", "assembly_recurrent",
          "assembly_development", "assembly", "total", "budget")
_AGES = ("under_1_year", "from_1_to_2_years", "from_2_to_3_years", "over_3_years", "total")
_OWED = (None, None, None, "opening", None, None, None, "closing")


@dataclass(frozen=True)
class CountyTableKind:
    """One table of the counties' report: what its title says, what its columns are, and how they hang together."""

    name: str
    title: str
    columns: Tuple[Optional[str], ...]
    additive: Tuple[str, ...]
    #: Each column is the sum of the others. The wrong columns would not pass this.
    sums: Tuple[Tuple[str, Tuple[str, ...]], ...] = ()
    #: Cells that only mean something together. All empty or 0: the county left them out.
    groups: Tuple[Tuple[str, ...], ...] = ()
    percent: Tuple[str, ...] = ()
    counts: Tuple[str, ...] = ()
    needed: bool = True
    #: What the heading has to say, when reports of some months print another table under the same title.
    heading: str = ""


_AGE_SUM = (("total", _AGES[:4]),)
COUNTY_TABLES: Tuple[CountyTableKind, ...] = (
    CountyTableKind("own_income", r"^Own.Source Revenue Collection", _INCOME, _INCOME,
                    (("target", _INCOME[:2]), ("raised", _INCOME[3:5])), (_INCOME[:3], _INCOME[3:])),
    CountyTableKind("owed_to_county", r"^(Table \d\.\d+: )?Summary of County Governments. Revenue Arrears", _OWED,
                    ("opening", "closing"), groups=(("opening", "closing"),), needed=False, heading=r"1(st)? July.*30(th)? June"),
    CountyTableKind("spending", r"^Expenditure by Major Economic Classification", _CLASS, _CLASS,
                    (("recurrent_spent", _CLASS[:2]), ("spent", _CLASS[2:4])), (_CLASS,)),
    CountyTableKind("budget", r"^County Budget Allocation, Expenditure,? and Absorption", _BUDGET, _BUDGET[:6],
                    (("budget", _BUDGET[:2]), ("spent", _BUDGET[3:5])), (_BUDGET[:3], _BUDGET[3:6]), percent=_BUDGET[6:]),
    CountyTableKind("stalled", r"^County Governments? .{0,20}stalled projects", ("projects", "value", "paid"),
                    ("projects", "value", "paid"), counts=("projects",), needed=False),
    CountyTableKind("unpaid_bills", r"^(Trade Payables|Pending Bills) for the Counties", _BILLS, _BILLS,
                    (("executive", _BILLS[:2]), ("assembly", _BILLS[3:5]), ("total", ("executive", "assembly"))),
                    (_BILLS[:3], _BILLS[3:6])),
    CountyTableKind("bill_ages_executive", r"Age?ing Analysis for County Executives", _AGES, _AGES, _AGE_SUM, (_AGES,), needed=False),
    CountyTableKind("bill_ages_assembly", r"Age?ing Analysis for County Assemblies", _AGES, _AGES, _AGE_SUM, (_AGES,), needed=False),
    CountyTableKind("bill_ages_both", r"(Trade Payables|Pending Bills) Age?ing Analysis as", _AGES, _AGES, _AGE_SUM, (_AGES,), needed=False),
)
LEFT_OUT = "The report prints nothing here for {county}, or only 0, so we show no figure."


def _county_name(slug: str) -> str:
    from services.budget_records import county_name

    return county_name(slug)


def _leave_blanks_blank(kind: CountyTableKind, rows: Dict[str, dict], by_hand: ByHand) -> None:
    """A whole group of cells with nothing in it is not a nil: the county didn't say."""
    for county, row in rows.items():
        empty = [group for group in kind.groups if not any(row[column] for column in group)]
        if not empty or county in by_hand.nil.get(kind.name, ()):
            continue
        columns = [column for group in empty for column in group]
        if kind.name == "unpaid_bills" and len(empty) == 2:
            columns.append("total")
        if kind.name == "budget" and _BUDGET[3:6] in empty:
            columns.extend(_BUDGET[6:])
        reason = LEFT_OUT.format(county=_county_name(county))
        row.update(dict.fromkeys(columns))
        row["absent"] = dict.fromkeys(columns, reason)


def _say_it_their_way(report: Report, kind: CountyTableKind, number: str, rows: Dict[str, dict], by_hand: ByHand) -> None:
    """The report's own sentence on a blank, where a person found it."""
    for rule in by_hand.not_reported:
        if rule["table"] != kind.name:
            continue
        report.require(rule["page"], rule["quote"])
        for county in named_in(rule["quote"]):
            if any(rows[county][column] for column in rule["columns"]):
                raise ReportTableError(f"{number}: {county} prints a figure the report says is missing")
            rows[county].update(dict.fromkeys(rule["columns"]))
            absent = rows[county].setdefault("absent", {})
            for column in rule["columns"]:
                if absent.get(column) in (None, LEFT_OUT.format(county=_county_name(county))):
                    absent[column] = rule["reason"]


def named_in(quote: str) -> List[str]:
    """The counties a sentence of the report names."""
    words = f" {re.sub(r'[^a-z]+', ' ', quote.lower())} "
    found = [slug for slug in COUNTY_SLUGS if f" {slug.replace('-', ' ')} " in words]
    if not found:
        raise ReportTableError(f"names no county: {quote}")
    return found


def _without_line_numbers(rows: list) -> list:
    """Some tables count their rows in a column of its own, before the county."""
    return [row[1:] for row in rows] if rows and re.fullmatch(r"(S/?)?No\.?", squash(rows[0][0]), re.I) else rows


def _in_shillings(pages: Dict[int, list]) -> bool:
    """Is a table that says "millions" printed in shillings? No county owes a million millions."""
    last = [printed_number(row[-1]) for tables in pages.values() for rows in tables for row in rows if row and county_slug(row[0])]
    amounts = [amount for amount in last if amount]
    return bool(amounts) and sum(amount >= 1_000_000 for amount in amounts) > len(amounts) / 2


def _most(column: str) -> int:
    return BIGGEST_GAP_IN_PROJECTS if column == "projects" else BIGGEST_GAP


def _read_county_table(report: Report, kind: CountyTableKind, caption: Caption, after: Optional[Caption],
                       by_hand: ByHand) -> dict:
    number = f"Table {caption.number}"
    pages = {page: [_without_line_numbers(rows) for rows in tables] for page, tables in report.between(caption, after).items()}
    spec = TableSpec(kind.name, number, tuple(pages), "", kind.columns, kind.additive, percent=kind.percent, counts=kind.counts,
                     scale=Decimal(1) if _in_shillings(pages) else MILLION)
    try:
        table = read_county_table(pages, spec)
    except ReportTableError as error:
        raise _stop_of(error, "table_not_found", table=number, page=caption.page) from None
    fixes = [fix for fix in by_hand.misprints if fix["table"] == kind.name]
    for fix in fixes:
        report.require(fix["page"], fix["printed"])
        table.rows[fix["county"]][fix["column"]] = fix["value"]
    entry = {
        "table": number, "pages": table.pages,
        "rows": {slug: {k: v for k, v in row.items() if k != "all_dashes"} for slug, row in table.rows.items()},
        "printed_total": {k: v for k, v in table.total.items() if k != "all_dashes"},
        "rows_differ_from_printed_total": column_differences(table),
    }
    _leave_blanks_blank(kind, entry["rows"], by_hand)
    _say_it_their_way(report, kind, number, entry["rows"], by_hand)
    if fixes:
        entry["misprints"] = [{k: f[k] for k in ("county", "column", "page", "printed", "note")} for f in fixes]
    return entry


#: Some years round each cell to a hundred thousand shillings, so a county's cells can miss their own sum by a little.
_ROUNDED = 150_000
#: The same figure in two tables. In the reports we hold they are at most this far apart, as a share.
_TWO_TABLES = 0.05
_SAME_FIGURE = (("spending", "spent", "budget", "spent"), ("unpaid_bills", "budget", "budget", "budget"),
                ("bill_ages_executive", "total", "unpaid_bills", "executive"),
                ("bill_ages_assembly", "total", "unpaid_bills", "assembly"), ("bill_ages_both", "total", "unpaid_bills", "total"))


def _tables_agree(tables: Dict[str, dict]) -> None:
    """One table in the wrong unit, or with another meaning, doesn't match the other that prints the same figure."""
    for one, column, other, its in _SAME_FIGURE:
        if one not in tables:
            continue
        mine, theirs = tables[one]["printed_total"][column], tables[other]["printed_total"][its]
        if not mine or not theirs or abs(mine - theirs) > _TWO_TABLES * theirs:
            raise Stop("two_tables_differ", table=tables[one]["table"], other=tables[other]["table"], figure=column,
                       by=(mine or 0) - (theirs or 0), unit="KES", page=tables[one]["pages"][-1])


def _add_up(kind: CountyTableKind, entry: dict) -> None:
    """The columns are the ones we take them for, and the rows make the printed total."""
    number, page = entry["table"], entry["pages"][-1]
    for column, parts in kind.sums:
        rows = [row for row in entry["rows"].values() if row[column]]
        fit = sum(abs(sum(row[part] or 0 for part in parts) - row[column]) <= _ROUNDED for row in rows)
        if fit < 0.75 * len(rows) or not rows:
            raise Stop("columns_differ", table=number, figure=column, page=page)
    for column, by in entry["rows_differ_from_printed_total"].items():
        if abs(by) > _most(column):
            raise Stop("gap_too_big", table=number, figure=column, by=by, most=_most(column),
                       unit="projects" if column == "projects" else "KES", page=page)


# ── Each county's own income, line by line (Chapter 3) ───────────────────────

_REVENUE_CAPTION = re.compile(r"Table 3\.\d+:\s*(.+?)\s*(?:City County|County)\b[^\n]*Revenue Perf", re.S)


def _streams(report: Report, first: int) -> Dict[str, dict]:
    starts: Dict[str, int] = {}
    for page in range(first, report.page_count + 1):
        for line in report.text(page).split("\n"):
            match = _REVENUE_CAPTION.search(line)
            slug = county_slug(match[1]) if match else None
            if slug and slug not in starts:
                starts[slug] = page
    missing = sorted(set(COUNTY_SLUGS) - set(starts))
    if missing:
        raise ReportTableError(f"no Revenue Performance table for {', '.join(missing)}")
    return {
        slug: _income_record(starts[slug], read_revenue_streams(
            (p, t) for p in range(starts[slug], min(starts[slug] + 5, report.page_count + 1)) for t in report.tables(p)))
        for slug in COUNTY_SLUGS
    }


#: Plain names for the streams most counties have. The printed name is kept.
PLAIN_NAMES = (
    (r"land\s*rates|property\s*rate", "Land rates"),
    (r"parking", "Parking"),
    (r"business\s*permit", "Business permits"),
    (r"building\s*(plan|permit)|plans?\s*and\s*inspection", "Building permits"),
    (r"billboard|advert", "Billboards"),
    (r"house\s*rent|housing", "House rents"),
    (r"market", "Markets"),
    (r"^other\s*incomes?$", "Other income"),
    (r"^misc\S*(\s*incomes?)?$", "Miscellaneous income"),
    (r"^administration control fees and charges \(nursery", "Nursery fees, school registration, weights"),
    (r"^a\.?i\.? services$", "Livestock breeding (AI) services"),
    (r"^libray fees$", "Library fees"),
    (r"^maise/rice cess$", "Maize/rice cess"),
    (r"^land boundary\\disputes$", "Land boundary disputes"),
)
#: Names the PDF's text layer scrambles, written as the page shows them.
SCRAMBLED_NAMES = (
    (r"^ADMI.*NISTRATION CONTROL.*Nursery",
     "Administration control fees and charges (nursery school fees, private school registration, "
     "weights and measures)"),
    (r"^ADMI.*NISTRATION CONTROL", "ADMINISTRATION CONTROL FEES AND CHARGES"),
    (r"^\W*Other OSR streams", "Other streams (29 of them)"),
    (r"Kamweti", "(A-i-A) Revenue raised from the Kamweti Agricultural Training Centre"),
    (r"FinancImprovement", "Facility Improvement Financing (FIF)"),
    (r"^SHI\W.*Medical Servic", "SHIF (Medical Services)"),
    (r"^PARKFEES$", "PARK FEES"),
    (r"^PHYSICAL PLANNING AND DEVEL-", "PHYSICAL PLANNING AND DEVELOPMENT"),
    (r"^MedicalServices$", "Medical Services"),
)
#: Short forms that stay in capitals, and names that keep their first one.
_SHORT_FORMS = {"SHA", "SHIF", "NHIF", "FIF", "NEMA", "ICT", "ATC", "KNLS", "HMIS", "MEDIBOSS",
                "AMS", "ATCS", "CILOR", "TOL", "MTRH"}
_PLACES = {word.capitalize() for slug in COUNTY_SLUGS for word in slug.split("-")} | {"Kamweti", "Mabanga", "Maruba", "Sere", "July"}
_AID = r"appropriations?\s*-?\s*in\s*-?\s*aid|\(?\ba\.?-?i\.?-?a\b\.?\)?"


def income_label(section: str, printed: str) -> str:
    """A line's name as a reader sees it: a plain one, or the printed one in ordinary capitals."""
    if section == "own":
        plain = next((name for pattern, name in PLAIN_NAMES if re.search(pattern, printed, re.I)), None)
        if plain:
            return plain
    text = re.sub(r"(?<=\w)- (?=\w)", ": ", printed)
    if section != "own":
        text = squash(re.sub(r"\(\s*\)", "", re.sub(_AID, " ", text, flags=re.I))).strip(" -–:,")
    if not text:
        return "Not named in the report"
    shouting = text.upper() == text
    words, in_a_name = [], False
    for word in re.split(r"([\s/(),.&:-]+)", text):
        letters = re.sub(r"[^A-Za-z]", "", word)
        if not letters:
            in_a_name = in_a_name and bool(word) and word.strip() == ""
        elif letters.upper() in _SHORT_FORMS or (
                letters.isupper() and not shouting and len(letters) > 1 and letters != "CESS"):
            word = word.upper()
        elif letters.capitalize() in _PLACES:
            word, in_a_name = word.capitalize(), not shouting
        elif not in_a_name or word.islower():
            word, in_a_name = word.lower(), False
        words.append(word)
    text = "".join(words)
    return text[:1].upper() + text[1:]


SECTION_NAMES = {"own": "Taxes, fees and charges", "hospital": "Hospital fees",
                 "aia": "Money ministries keep and spend"}


def _income_record(first_page: int, sections: Dict[str, dict]) -> dict:
    """One county's income streams, or the reason there is no list."""
    record = {}
    for key, title in SECTION_NAMES.items():
        section = sections.get(key)
        if section is None:
            if key == "own":
                record[key] = {"page": first_page, "streams": [], "absent_reason":
                               "The report gives this county’s own income as one figure, with no list."}
            continue
        entry = {"name": title, "page": section["page"], "target": section["target"] or None,
                 "received": section["received"], "streams": [], "absent_reason": None}
        if not section["adds_up"]:
            entry.update(target=None, received=None)
            entry["absent_reason"] = (f"The lines printed on p. {section['page']} of the report do not add up "
                                      "to the total under them, so they are not shown.")
        elif key == "own" and len(section["streams"]) == 1:
            entry["absent_reason"] = "The report gives this county’s own income as one figure, with no list."
        else:
            for line in section["streams"]:
                line = {**line, "name": next((n for p, n in SCRAMBLED_NAMES if re.search(p, line["name"])),
                                             line["name"])}
                entry["streams"].append({**line, "label": income_label(key, line["name"])})
        record[key] = entry
    return record


# ── The money a county really received (Chapter 3), for its money score ──────

#: The three lines of a county's receipts that are its own income, as ``main.py`` adds them up.
_OWN_RECEIPTS = ("Own Source Revenue", "Facility Improvement Financing", "Appropriations in Aid")


def _plain(amount: Any) -> Any:
    """Whole shillings as a whole number, and cents only where the report prints them."""
    return None if amount is None else int(amount) if amount == int(amount) else float(amount)


def _money_score(report: Report, own_income: dict) -> Dict[str, dict]:
    """Each county's own income as its money score counts it, by the reader the night uses.

    The summary table counts bills a county sent out as raised. The score counts
    what came in. Where a county's receipts don't add up to their own total, it
    falls back to the summary table, and ``basis`` says so.
    """
    from .pdf_parsers import CoBQuarterlyReportParser, REVENUE_RECEIPTS_CATEGORY

    found: Dict[str, Dict[str, dict]] = {}
    for record in CoBQuarterlyReportParser(report.path).parse():
        if record["category"] == REVENUE_RECEIPTS_CATEGORY and record["subcategory"] in _OWN_RECEIPTS:
            found.setdefault(county_slug(record["county"]), {})[record["subcategory"]] = record
    scores = {}
    for slug, row in own_income["rows"].items():
        lines = list(found.get(slug, {}).values())
        if lines:
            aims = [line["allocated"] for line in lines]
            scores[slug] = {
                "received": _plain(sum(line["absorbed"] for line in lines)), "target": None if None in aims else _plain(sum(aims)),
                "basis": "cash_receipts", "page": int(re.search(r"\d+", lines[0]["page_ref"])[0])}
        else:
            scores[slug] = {"received": row["raised"], "target": row["target"], "basis": "summary_table_actual_realised",
                            "page": row["page"]}
    return scores


# ── The counties' report, whole ──────────────────────────────────────────────

def _annex_of_receipts(report: Report) -> Optional[dict]:
    """``None`` when this report has no such annex, as most parts of a year don't."""
    first = next((page for page in range(report.page_count // 2, report.page_count + 1)
                  if re.search(r"^\s*Annex\s+I\s*:?\s*Revenue Performance", report.text(page), re.M)), None)
    if first is None:
        return None
    return read_receipts_annex({page: report.tables(page) for page in range(first, min(first + 1, report.page_count) + 1)})


def _county_tables(report: Report, by_hand: ByHand) -> Dict[str, dict]:
    captions = [caption for caption in report.captions(20, 110) if caption.number.startswith(("2.", "3."))]
    tables = {}
    for kind in COUNTY_TABLES:
        if kind.name in by_hand.without:
            continue
        at = next((i for i, caption in enumerate(captions)
                   if caption.number.startswith("2.") and re.search(kind.title, caption.title, re.I)), None)
        if at is None:
            if kind.needed:
                raise Stop("table_not_found", table=kind.name)
            continue
        after = next((c for c in captions[at + 1:] if c.number != captions[at].number), None)
        if kind.heading and not any(
                re.search(kind.heading, squash(" ".join(cell or "" for cell in rows[0])), re.I)
                for rows in report.between(captions[at], after)[captions[at].page] if rows):
            continue
        tables[kind.name] = _read_county_table(report, kind, captions[at], after, by_hand)
    if not any(name.startswith("bill_ages") for name in tables):
        raise Stop("table_not_found", table="bill_ages")
    return tables


def _county(report: Report, part: str, by_hand: ByHand, done: Callable[..., None]) -> dict:
    tables = _county_tables(report, by_hand)
    not_read, streams, score = [], None, None
    if "money_in" not in by_hand.without:
        try:
            if (annex := _annex_of_receipts(report)) is not None:
                tables["money_in"] = annex
        except ReportTableError as error:
            logger.warning("The annex of money received was left out: %s", error)
            not_read.append("money_in")
    if "income_streams" not in by_hand.without:
        try:
            streams = _streams(report, tables["unpaid_bills"]["pages"][-1] + 1)
        except ReportTableError as error:
            logger.warning("The counties' own income, line by line, was left out: %s", error)
            not_read.append("income_streams")
    done("all_counties", tables=len(tables), **({"not_read": not_read} if not_read else {}))
    for kind in COUNTY_TABLES:
        if kind.name in tables:
            _add_up(kind, tables[kind.name])
    _tables_agree(tables)
    done("tables_add_up", tables=len(tables), misses=misses({n: t for n, t in tables.items() if n != "money_in"}))
    done("blanks_stay_blank", left_out=left_out({n: t for n, t in tables.items() if n != "money_in"}))
    body = {"tables": tables}
    if streams is not None:
        body["income_streams"] = streams
    if not part:
        score = _money_score(report, tables["own_income"])
    for note in by_hand.notes:
        report.require(note["page"], note["quote"])
    body["notes"] = list(by_hand.notes)
    _check_quotes(report, by_hand.quoted)
    if by_hand.quoted:
        body["quoted"] = by_hand.quoted
    if score is not None:
        body["money_score"] = score
    return body


def _check_quotes(report: Report, quoted: Dict[str, Any]) -> None:
    for block in [quoted.get("money_in", {})] + list(quoted.get("nairobi", {}).values()):
        for quote in block.get("quotes", ()):
            report.require(block["page"], quote)
        for trip in block.get("largest_trips", ()):
            report.require(trip["page"], trip["printed_amount"])
        for line in block.get("lines", ()):
            report.require(block["page"], f"{line['amount']:,}")


# ── The national report ──────────────────────────────────────────────────────

SECTOR_NAMES = {
    "education": "Education", "energy-roads-ict": "Energy, roads and ICT",
    "public-administration": "Public administration", "justice-law-order": "Justice, law and order",
    "national-security": "National security", "health": "Health", "agriculture": "Agriculture",
    "environment-water": "Environment and water", "social-protection": "Social protection",
    "trade-economy": "Trade and economy",
}
#: How the approved drawing splits each group: a plain name, the offices it
#: covers and, where it is one part of an office, the sub-programme lines.
PIECES = {
    "education": (("Teachers", r"Teachers Service"), ("Universities", r"Higher Education"),
                  ("Schools", r"Basic Education"), ("Colleges and research", r"Vocational|Science")),
    "energy-roads-ict": (("Roads", r"for Roads"), ("Housing", r"Housing"), ("Transport", r"for Transport"),
                         ("Energy", r"for Energy")),
    "public-administration": (("Treasury", r"National Treasury"), ("Economic planning", r"Economic Planning"),
                              ("Parliament", r"Parliamentary Service|National Assembly|Joint Services|^Senate"),
                              ("Foreign affairs", r"Foreign Affairs")),
    "justice-law-order": (("Police", r"National Police Service$"), ("Internal security", r"Internal Security"),
                          ("Prisons", r"Correctional"), ("Courts", r"^Judiciary")),
    "national-security": (("Defence", r"Defence"), ("Intelligence", r"Intelligence")),
    "health": (("National hospitals", r"Medical Services", r"^National Referral"),
               ("Public health", r"Public Health"),
               ("Health cover", r"Medical Services", r"^Social Protection"),
               ("Vaccines", r"Medical Services", r"^Immuni[sz]ation")),
    "agriculture": (("Crops and fertilizer", r"for Agriculture"), ("Land", r"Lands and Physical|National Land"),
                    ("Livestock", r"Livestock"), ("Fisheries", r"Blue Economy")),
    "environment-water": (("Water", r"Water and Sanitation"), ("Forests", r"Forestry"), ("Wildlife", r"Wildlife"),
                          ("Irrigation", r"Irrigation")),
    "social-protection": (("Cash for vulnerable people", r"Social Protection", r"^National Safety Net|^Social Assistance"),
                          ("Sports", r"for Sports"), ("Children", r"Children")),
    "trade-economy": (("Tourism", r"Tourism"), ("Small business", r"Micro"), ("Industry", r"for Industry"),
                      ("Cooperatives", r"Cooperatives")),
}


def _sections(report: Report) -> List[Tuple[int, int, str]]:
    """Where each of the ten ministry groups begins, by the heading over it."""
    found: List[Tuple[int, int, str]] = []
    for page in range(60, report.page_count + 1):
        for match in re.finditer(r"^4\.(\d{1,2})\.?\s+(\D.{5,100}Sector)\s*$", report.text(page), re.M):
            group = sector_of(match[2])
            if group and int(match[1]) == len(found) + 2 and group not in {g for _, _, g in found}:
                found.append((page, match.start(), group))
    if len(found) != len(SECTOR_NAMES):
        raise Stop("table_not_found", table="Chapter 4", found=len(found))
    return found


def _annexes(report: Report) -> List[dict]:
    """Development, recurrent and both together, by ministry group."""
    found = []
    for name in ("Development Expenditure", "Recurrent Expenditure", "Expenditure"):
        page = next((p for p in range(report.page_count // 2, report.page_count + 1)
                     if re.search(rf"Annex\s+[IVXL]+:\s*MDAs {name} by Sector", report.text(p))), None)
        if page is None:
            raise Stop("table_not_found", table=f"MDAs {name} by Sector")
        tables = report.tables(page)
        try:
            found.append(read_sector_annex({page: tables}, page, *_annex_columns(tables, page)))
        except ReportTableError as error:
            raise _stop_of(error, "groups_do_not_add_up", page=page) from None
    return found


def _annex_columns(tables: list, page: int) -> Tuple[int, int]:
    """Which of a row's numbers are the newest estimates and the spending. A year with changes prints each of them."""
    for table in tables:
        for raw in table[:3]:
            heads = [squash(cell) for cell in raw]
            start = next((i for i, head in enumerate(heads) if re.search(r"gross.*estimates", head.replace("- ", ""), re.I)), None)
            if start is None:
                continue
            heads = heads[start:]
            given = [i for i, head in enumerate(heads) if re.search(r"gross", head, re.I) and "%" not in head]
            spent = [i for i, head in enumerate(heads) if re.match(r"expenditure", head, re.I)]
            if given and len(spent) == 1:
                return given[-1], spent[0]
    raise Stop("table_not_found", table="by Sector", page=page)


def _offices(report: Report, sections: List[Tuple[int, int, str]]) -> Dict[str, List[dict]]:
    """Every office with its total, under the group whose heading it follows."""
    first = sections[0][0]
    titles: Dict[str, Tuple[int, int]] = {}
    for page in range(first, report.page_count + 1):
        for match in re.finditer(r"(Table\s+4\.\d+):\s*(.+(?:\n.+)?)", report.text(page)):
            if "....." not in match[0]:
                titles.setdefault(squash(match[1]), (page, match.start()))
    last = min(max(page for page, _ in titles.values()) + 2, report.page_count)
    texts = [""] * (first - 1) + [report.text(page) for page in range(first, last + 1)]
    tables = {page: report.tables(page) for page in range(first, last + 1)
              if re.search(r"Sub-?\s*Pro", texts[page - 1])}
    try:
        offices = read_office_totals(tables, texts, first, last)
    except ReportTableError as error:
        raise _stop_of(error, "no_total_row") from None
    grouped: Dict[str, List[dict]] = {group: [] for _, _, group in sections}
    for office in offices:
        group = next(g for page, at, g in reversed(sections) if (page, at) <= titles[office.table])
        grouped[group].append({
            "name": office.name, "table": office.table, "page": office.page,
            "given": office.given, "spent": office.spent,
            "lines": [{"name": n, "given": g, "spent": s, "page": p} for n, g, s, p in office.lines],
            "lines_add_up": abs(office.lines_given - office.given) <= 1_000_000
            and abs(office.lines_spent - office.spent) <= 1_000_000,
        })
    return grouped


def _pieces(sector: str, offices: List[dict], given: int, spent: int) -> List[dict]:
    pieces, left, used = [], [given, spent], set()
    for label, pattern, *line in PIECES[sector]:
        chosen = [o for o in offices if re.search(pattern, o["name"])]
        if not chosen:
            continue
        if line:
            rows = [r for o in chosen for r in o["lines"] if re.search(line[0], r["name"], re.I)]
            if len(rows) != 1:
                logger.warning("%s: %s matches %d lines, so it stays with the others", sector, label, len(rows))
                continue
            piece = {"label": label, "given": rows[0]["given"], "spent": rows[0]["spent"],
                     "part_of": chosen[0]["name"], "line": rows[0]["name"], "pages": [rows[0]["page"]]}
        else:
            used.update(o["name"] for o in chosen)
            piece = {"label": label, "given": sum(o["given"] for o in chosen),
                     "spent": sum(o["spent"] for o in chosen),
                     "offices": [o["name"] for o in chosen], "pages": sorted({o["page"] for o in chosen})}
        left[0] -= piece["given"]
        left[1] -= piece["spent"]
        pieces.append(piece)
    # Only when an office is left over: a gap with no office behind it is the
    # report disagreeing with itself, which ``offices_differ_by`` records.
    if any(o["name"] not in used for o in offices):
        pieces.append({"label": "Others", "given": left[0], "spent": left[1],
                       "worked_out": "The group’s total, less the parts above.",
                       "pages": sorted({o["page"] for o in offices})})
    return pieces


# ── What a ministry promised, and did ────────────────────────────────────────

_NOTHING_REPORTED = {"first-3-months": "these three months", "first-6-months": "these six months",
                     "first-9-months": "these nine months"}


def _promised_row(raw: Sequence[Optional[str]], at: int) -> List[str]:
    return [squash(raw[at + 1]), squash(raw[at + 2])]


def _values(printed: List[str]) -> List[Any]:
    return [_plain(printed_number(cell)) for cell in printed]


def _promise(report: Report, aim: dict) -> dict:
    """One a person picked: found on its page, with the figures they read there."""
    wanted = flat(aim["indicator"]).replace("-", "")
    for table in report.tables(aim["page"]):
        for raw in table:
            cells = [flat(c or "") for c in raw]
            at = next((i for i, c in enumerate(cells) if wanted in c.replace("-", "")), None)
            if at is None or at + 2 >= len(cells):
                continue
            printed = _promised_row(raw, at)
            if printed != [aim["promised"], aim["delivered"]]:
                raise ReportTableError(f"p. {aim['page']} {aim['label']}: prints {printed}")
            values = _values(printed)
            return {
                "label": aim["label"], "indicator": squash(raw[at]), "promised": values[0],
                "delivered": None if aim["absent"] else values[1], "delivered_printed": printed[1],
                "delivered_absent_reason": aim["absent"], "unit": aim["unit"] or "count",
                "at_one_moment": aim["at_one_moment"], "page": aim["page"],
            }
    raise ReportTableError(f"p. {aim['page']}: no indicator like {aim['indicator']!r}")


def _same_words(text: Optional[str]) -> str:
    return re.sub(r"[^a-z0-9%]", "", (text or "").lower())


def _carried_over(report: Report, sections: List[Tuple[int, int, str]], before: Optional[dict], part: str
                  ) -> Tuple[Dict[str, List[dict]], List[dict]]:
    """Last time's promises that this report prints in the same words, under the same ministry group.

    One whose words changed isn't the same promise, so it is not shown. The same
    goes for one printed twice with other figures, and for a nil nobody can vouch for.
    """
    kept: Dict[str, List[dict]] = {group: [] for _, _, group in sections}
    listed = []
    ends = [page for page, _, _ in sections[1:]] + [sections[-1][0] + 40]
    for (first, _, group), last in zip(sections, ends):
        mine = next((s["promises"] for s in (before or {}).get("sectors", ()) if s["id"] == group), [])
        if not mine:
            continue
        wanted: Dict[str, set] = {_same_words(promise["indicator"]): set() for promise in mine}
        for page in range(first, min(last, report.page_count) + 1):
            if not re.search("indicator", report.text(page), re.I):
                continue
            for table in report.tables(page):
                for raw in table:
                    at = next((i for i, cell in enumerate(raw[:-2]) if _same_words(cell) in wanted), None)
                    if at is not None:
                        wanted[_same_words(raw[at])].add((squash(raw[at]), *_promised_row(raw, at), page))
        for promise in mine:
            found = wanted[_same_words(promise["indicator"])]
            row = None
            if len({printed[1:3] for printed in found}) == 1:
                row = _told(promise, *min(found, key=lambda printed: printed[3]), part)
            if row:
                kept[group].append(row)
            listed.append({"group": group, "label": promise["label"], "stays": row is not None})
    return kept, listed


def _told(promise: dict, indicator: str, promised: str, delivered: str, page: int, part: str) -> Optional[dict]:
    values = _values([promised, delivered])
    dash = re.sub(r"\s", "", delivered) in ("-", "–", "—")
    if values[0] is None or values[1] is None or dash and not part:
        return None
    if promise["at_one_moment"] and not dash and not values[1] and values[0]:
        return None  # a 0 where there can't be one, like the children in school
    return {
        "label": promise["label"], "indicator": indicator, "promised": values[0],
        "delivered": None if dash else values[1], "delivered_printed": delivered,
        "delivered_absent_reason": f"The report prints a dash: nothing was reported for {_NOTHING_REPORTED[part]}." if dash else None,
        "unit": promise["unit"], "at_one_moment": promise["at_one_moment"], "page": page,
    }


# ── What stands in one sentence only ─────────────────────────────────────────

_TIMES = {"billion": 10**9, "trillion": 10**12}
_CHANGES = ("first", "second", "third", "fourth", "fifth")
_AMOUNT = r"Ksh?s?\.?\s*([\d,]+(?:\.\d+)?)\s*(billion|trillion)"


def _kes(number: str, unit: str) -> int:
    return int(Decimal(number.replace(",", "")) * _TIMES[unit])


def _budget_stages(report: Report, year: str) -> Optional[dict]:
    """The budget as first approved and after each change, out of the one sentence that says so."""
    again = rf"{year[:4]}/(?:{year[:2]})?{year[-2:]}"
    for page in range(30, 90):
        words = squash(report.text(page))
        first = re.search(rf"The approved gross (?:national government )?budget[^.]{{0,60}}?FY {again} amount(?:ed|s) to {_AMOUNT}", words)
        if first is None:
            continue
        stages = [{"stage": "original", "label": f"Approved, July {year[:4]}", "amount": _kes(first[1], first[2])}]
        end = first.end()
        for number, name in enumerate(_CHANGES, 1):
            change = re.match(rf",? (?:revised to |and )?{_AMOUNT} in Supplementary Estimates ({'I' * number if number < 4 else 'IV' if number == 4 else 'V'})\b",
                              words[end:])
            if change is None:
                break
            stages.append({"stage": f"{name}_revision", "label": f"{name.capitalize()} change", "amount": _kes(change[1], change[2])})
            end += change.end()
        return {"page": page, "quotes": [words[first.start():end]], "stages": stages}
    return None


_DATE = r"(\d{1,2})(?:st|nd|rd|th)? (January|February|March|April|May|June|July|August|September|October|November|December),? (20\d\d)"


def _unpaid_bills(report: Report, as_of: str) -> Optional[dict]:
    """What the national government owes, out of the sentence that says how much and who owes it."""
    for page in range(60, 110):
        words = squash(report.text(page))
        for found in re.finditer(rf"(?:Trade Payables|Pending Bills)\)? as of {_DATE} amounted to {_AMOUNT}", words, re.I):
            day = f"{found[3]}-{_MONTH_NAMES.index(found[2].capitalize()) + 1:02d}-{int(found[1]):02d}"
            rest = words[found.start():found.end() + 420]
            state = re.search(rf"{_AMOUNT} \([^)]*\) for State Corporations", rest)
            ministries = re.search(rf"{_AMOUNT} \([^)]*\) for (?:MDAs|Minis)", rest)
            if day != as_of or state is None or ministries is None:
                continue
            total, theirs, ours = (_kes(*pair) for pair in ((found[4], found[5]), state.groups(), ministries.groups()))
            if abs(theirs + ours - total) > 20_000_000:  # each is rounded to ten million
                continue
            begins = max(words.rfind(". ", 0, found.start()) + 2, words.rfind("Government The ", 0, found.start()) + 11, 0)
            end = found.start() + max(state.end(), ministries.end())
            return {"as_of": as_of, "total": total, "ministries": ours, "state_companies": theirs, "year_before": None,
                    "page": page, "quotes": [words[begins:end]]}
    return None


# ── The national report, whole ───────────────────────────────────────────────

def _national(report: Report, year: str, part: str, before: Optional[dict], by_hand: ByHand, done: Callable[..., None]) -> dict:
    sections = _sections(report)
    development, recurrent, both = _annexes(report)
    done("groups_add_up", side="given", total=both["total"]["given"], groups=len(both["rows"]))
    grouped = _offices(report, sections)
    if by_hand.repair:
        by_hand.repair(grouped, both["rows"])
    for group, offices in grouped.items():
        for side in ("given", "spent"):
            by = sum(office[side] for office in offices) - both["rows"][group][side]
            if abs(by) > BIGGEST_OFFICE_GAP or not offices:
                raise Stop("gap_too_big", group=SECTOR_NAMES[group], figure=side, by=by, most=BIGGEST_OFFICE_GAP, unit="KES",
                           page=offices[-1]["page"] if offices else None)
    done("offices_have_totals", offices=sum(map(len, grouped.values())))
    if by_hand.aims:
        promises = {group: [_promise(report, aim) for aim in by_hand.aims if aim["sector"] == group] for group in grouped}
        listed = None
    else:
        promises, listed = _carried_over(report, sections, before, part)
    sectors = []
    for group, rows in both["rows"].items():
        mine = grouped[group]
        sectors.append({
            "id": group, "name": SECTOR_NAMES[group], "given": rows["given"], "spent": rows["spent"], "page": rows["page"],
            "development": {k: development["rows"][group][k] for k in ("given", "spent", "page")},
            "recurrent": {k: recurrent["rows"][group][k] for k in ("given", "spent", "page")},
            "offices": [{k: v for k, v in office.items() if k != "lines"} for office in mine],
            "offices_differ_by": {side: sum(o[side] for o in mine) - rows[side] for side in ("given", "spent")},
            "parts": _pieces(group, mine, rows["given"], rows["spent"]),
            "promises": promises[group],
        })
    sectors.sort(key=lambda sector: -sector["given"])
    body = {"sectors": sectors, "total": both["total"], **_sentences(report, year, part, by_hand)}
    if listed is not None:
        body["promises_kept"] = listed
    return body


def _sentences(report: Report, year: str, part: str, by_hand: ByHand) -> dict:
    """A person's reading of the two sentences where there is one. Else our own, for the owner to confirm."""
    if not by_hand.quoted:
        return {"budget_stages": _budget_stages(report, year), "unpaid_bills": _unpaid_bills(report, dates_of(year, part)[1])}
    stages, bills = by_hand.quoted["stages"], by_hand.quoted.get("unpaid_bills")
    for quote in [*stages["quotes"], *([stages["year_before"]["quote"]] if "year_before" in stages else [])]:
        report.require(stages["page"], quote)
    for quote in bills["quotes"] if bills else ():
        report.require(bills["page"], quote)
    if bills and abs(bills["ministries"] + bills["state_companies"] - bills["total"]) > 10:
        raise ReportTableError("national unpaid bills do not add up")
    return {"budget_stages": stages, "unpaid_bills": bills}


# ── One report ───────────────────────────────────────────────────────────────

def _without_a_page(body: dict, pages: int) -> Iterator[str]:
    """Every row with a figure in it that doesn't say which page it is on."""
    def rows(where: str, found: Any, page: Optional[int]) -> Iterator[str]:
        if isinstance(found, list):
            for one in found:
                yield from rows(where, one, page)
        elif isinstance(found, dict):
            mine = found.get("page") or (found.get("pages") or [None])[0] or page
            if isinstance(mine, int) and not 1 <= mine <= pages:
                mine = None
            if mine is None and any(isinstance(v, (int, float)) and not isinstance(v, bool) for v in found.values()):
                yield where
            for name, inner in found.items():
                if name not in ("rows_differ_from_printed_total", "offices_differ_by", "quoted"):
                    yield from rows(f"{where}.{name}", inner, mine)
    for name in ("tables", "income_streams", "money_score", "sectors", "budget_stages", "unpaid_bills"):
        yield from rows(name, body.get(name), None)


#: What each step is called when it fails. The steps stand in the order they are done.
STEPS = {"county": ("its_report", "all_counties", "tables_add_up", "blanks_stay_blank", "every_figure_has_its_page"),
         "national": ("its_report", "groups_add_up", "offices_have_totals", "every_figure_has_its_page")}


@isolated("path", types=(Reading,), timeout=MOST_SECONDS)
def read_report(path: Path, *, kind: str, year: str, part: str, before: Optional[dict] = None,
                by_hand: ByHand = NOTHING_BY_HAND) -> Reading:
    """The whole report, or the check that stopped it. ``before`` is the newest report of this kind readers can see."""
    reading, report = Reading(), None

    def done(code: str, **detail: Any) -> None:
        reading.checks.append(passed(code, **detail))
    try:
        report = Report(path)
        done("its_report", **_its_report(report, kind, year, part))
        body = (_county(report, part, by_hand, done) if kind == "county"
                else _national(report, year, part, before, by_hand, done))
        bare = list(_without_a_page(body, report.page_count))
        if bare:
            raise Stop("no_page", table=bare[0])
        done("every_figure_has_its_page")
        body.update(page_count=report.page_count, printed_month=printed_month(report))
        reading.body = body
    except Stop as stop:
        code = STEPS[kind][len(reading.checks)]
        reading.checks.append(failed(code, stop.problem, page=stop.page, **stop.detail))
    except ReportTableError as error:
        if by_hand is not NOTHING_BY_HAND:
            raise
        logger.warning("The report could not be read: %s", error)
        reading.checks.append(failed("can_be_read", "not_a_report"))
    except Exception as error:
        if by_hand is not NOTHING_BY_HAND:
            raise
        # The class only: the words of an error can hold anything that was in the file.
        logger.warning("The report could not be read: %s", type(error).__name__)
        reading.checks.append(failed("can_be_read", "not_a_report"))
    finally:
        if report is not None:
            report.close()
    return reading
