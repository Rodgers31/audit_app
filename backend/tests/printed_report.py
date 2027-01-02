"""A report of the Controller of Budget's as if printed again, out of one of our own files.

The real PDFs stay out of this repository. Here each page holds the title, the
cells and the sentences the reader looks for, so a test can change one of them
and see what the reader makes of it.
"""
from collections import defaultdict
from decimal import Decimal
from pathlib import Path

from seeding import cob_report_reader as reader
from services import budget_records

COVERS = {"county": "COUNTY GOVERNMENTS BUDGET IMPLEMENTATION REVIEW REPORT",
          "national": "NATIONAL GOVERNMENT BUDGET IMPLEMENTATION REVIEW REPORT"}
TITLES = {
    "own_income": "Own-Source Revenue Collection for the Period", "owed_to_county": "Summary of County Governments’ Revenue Arrears",
    "spending": "Expenditure by Major Economic Classification", "budget": "County Budget Allocation, Expenditure, and Absorption Rate",
    "stalled": "County Governments stalled projects", "unpaid_bills": "Trade Payables for the Counties",
    "bill_ages_executive": "Trade Payables Ageing Analysis for County Executives",
    "bill_ages_assembly": "Trade Payables Ageing Analysis for County Assemblies",
    "bill_ages_both": "Trade Payables Ageing Analysis as of 30 June"}
HEADINGS = {
    "agriculture": "Agriculture, Rural and Urban Development Sector", "education": "Education Sector",
    "energy-roads-ict": "Energy, Infrastructure and Information Communications Technology (EIICT) Sector",
    "environment-water": "Environment Protection, Water, and Natural Resources Sector",
    "trade-economy": "General Economic and Commercial Affairs Sector",
    "justice-law-order": "Governance, Justice, Law and Order (GJLO) Sector", "health": "Health Sector",
    "national-security": "National Security Sector",
    "public-administration": "Public Administration and International Relations Sector",
    "social-protection": "Social Protection, Culture and Recreation Sector"}


def millions(value, *, nil="-"):
    """As their tables print it: 1,048.04, and a dash for nothing."""
    if not value:
        return nil
    shown = f"{abs(Decimal(value)) / 1_000_000:,.2f}"
    return f"({shown})" if value < 0 else shown


class Paper(reader.Report):
    """Pages of titles and tables, in the order they were put down."""

    def __init__(self, page_count):
        self.path, self.page_count = Path("made-up.pdf"), page_count
        self.words, self.cells = defaultdict(list), defaultdict(list)
        self._texts, self._tables, self.count = {}, {}, 0

    def _next(self):
        self.count += 1
        return float(self.count)

    def say(self, page, words):
        self.words[page].append((self._next(), words))

    def table(self, page, rows):
        self.cells[page].append((self._next(), rows))
        return rows

    def text(self, page):
        return "\n".join(words for _, words in self.words[page])

    def _placed(self, page):
        return self.cells[page]

    def _height_of(self, caption):
        return next(at for at, words in self.words[caption.page] if words.startswith(f"Table {caption.number}"))

    def row(self, page_rows, label):
        return next(row for _, rows in self.cells[page_rows] for row in rows if row and row[0] == label)

    def close(self):
        pass


def print_cover(paper, record):
    paper.say(1, f"REPUBLIC OF KENYA\nOffice of the Controller of Budget\n{COVERS[record['level']]}")
    months = {None: "", "first-3-months": "FOR THE FIRST THREE MONTHS ", "first-6-months": "FOR THE FIRST SIX MONTHS ",
              "first-9-months": "FOR THE FIRST NINE MONTHS "}[record["part"]]
    paper.say(1, f"{months}FY {record['year']}")


def print_county_table(paper, kind, entry):
    def cells(row):
        return ["-" if column is None else "" if column in kind.percent and row.get(column) is None
                else str(row[column]) if column in kind.percent else str(row[column] or "-") if column in kind.counts
                else millions(row[column]) for column in kind.columns]
    first = entry["pages"][0]
    paper.say(first, f"{entry['table']}: {TITLES[kind.name]}")
    for page in entry["pages"]:
        rows = [["County", "Arrears as of 1 July 2025", *[""] * (len(kind.columns) - 2), "Arrears as of 30 June 2026"]]
        rows += [[budget_records.county_name(slug), *cells(row)] for slug, row in entry["rows"].items() if row["page"] == page]
        if entry["printed_total"]["page"] == page:
            rows.append(["Total", *cells(entry["printed_total"])])
        paper.table(page, rows)


def county(record):
    """The counties' report, without the chapters on each county: those have readers of their own."""
    paper = Paper(900)
    print_cover(paper, record)
    for kind in reader.COUNTY_TABLES:
        if kind.name in record["tables"]:
            print_county_table(paper, kind, record["tables"][kind.name])
    return paper


def print_annex(paper, name, page, rows, total):
    paper.say(page, f"Annex XI: MDAs {name} by Sector")
    paper.table(page, [
        ["Sector", "Revised Gross\nEstimates (Kshs.)", "Net Estimates\n(Kshs.)", "Exchequer Issues\n(Kshs.)", "Expenditure\n(Kshs.)", "%"],
        *[[HEADINGS[group], f"{row['given']:,}", "1", "1", f"{row['spent']:,}", "9"] for group, row in rows.items()],
        ["MDAs Total", f"{total['given']:,}", "1", "1", f"{total['spent']:,}", "9"]])


def national(record):
    paper = Paper(440)
    print_cover(paper, record)
    for what in ("budget_stages", "unpaid_bills"):
        if record.get(what):
            paper.say(record[what]["page"], record[what]["quotes"][0] + ".")
    sectors = {sector["id"]: sector for sector in record["sectors"]}
    for at, (group, heading) in enumerate(HEADINGS.items(), 2):
        sector = sectors[group]
        offices = sorted(sector["offices"], key=lambda office: float(office["table"].split("4.")[1]))
        paper.say(offices[0]["page"], f"4.{at}. {heading}")
        for office in offices:
            paper.say(office["page"], f"{office['table']}: The {office['name']} Programme and Sub-Programme Performance")
            lines = [(p["line"], p["given"], p["spent"]) for p in sector["parts"] if p.get("part_of") == office["name"]]
            lines.append(("All the rest", office["given"] - sum(g for _, g, _ in lines), office["spent"] - sum(s for *_, s in lines)))
            paper.table(office["page"], [["Programmes", "Sub-Pro-\ngrammes", *[""] * 7], *[
                ["Programme", name, "-", "-", millions(given), "-", "-", millions(spent), "9"] for name, given, spent in lines],
                ["TOTAL", None, "-", "-", millions(office["given"]), "-", "-", millions(office["spent"]), "9"]])
        for promise in sector["promises"]:
            paper.say(promise["page"], "Key Performance Indicators")
            paper.table(promise["page"], [["Programme", promise["indicator"], f"{promise['promised']:,}", promise["delivered_printed"]]])
    for name, side in (("Development Expenditure", "development"), ("Recurrent Expenditure", "recurrent"), ("Expenditure", None)):
        rows = {group: sector[side] if side else sector for group, sector in sectors.items()}
        total = {key: sum(row[key] for row in rows.values()) for key in ("given", "spent")}
        print_annex(paper, name, next(iter(rows.values()))["page"], rows, total)
    return paper


def read(paper, record, monkeypatch, *, streams=None, before=None, **more):
    monkeypatch.setattr(reader, "Report", lambda path: paper)
    if record["level"] == "county":
        monkeypatch.setattr(reader, "_streams", lambda report, first: record.get("income_streams") if streams is None else streams())
        monkeypatch.setattr(reader, "_money_score", lambda report, own_income: record.get("money_score"))
    return reader.read_report(Path("made-up.pdf"), **{"kind": record["level"], "year": record["year"],
                                                       "part": record["part"] or "", "before": before, **more})
