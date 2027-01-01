"""Figures a post can start from, each from the same code as the public page.

Nothing here works a figure out from scratch. A figure is offered only when the
site shows it and we know the report and the page it is printed on. The report's
own names for its tables and rows, and the Auditor-General's totals for all
counties, are in ``data/reference/post_figures.json``.

``find`` goes the other way: from a post's words and sources back to its figure,
so a draft written last month is checked against today's figure.
"""
from __future__ import annotations

import json
import logging
import re
import threading
import time
import unicodedata
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal
from functools import lru_cache
from pathlib import Path
from typing import Callable, Dict, Iterable, List, Optional, Tuple
from urllib.parse import urlsplit

from services import audit_accounts, audit_records, budget_records, fiscal_records

logger = logging.getLogger(__name__)

GROUPS = ("counties", "audits", "debt", "budget")
PER_PAGE = 20
#: Reading every finding takes about a second, and findings change once a night at most.
FINDINGS_KEPT_SECONDS = 600
REFERENCE = Path(__file__).resolve().parents[1] / "data" / "reference" / "post_figures.json"

MILLIONS, BILLIONS = "In millions of shillings", "In billions of shillings"
#: Words we never use about an audit finding. A figure that would need one is not offered.
NOT_OURS_TO_SAY = re.compile(r"\b(stole|stolen|theft|lost|looted)\b|!", re.I)
SMALL_NUMBERS = ("no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten")


@dataclass(frozen=True)
class Figure:
    """``public`` is what the page gets. The rest is for sorting and searching."""

    public: dict
    kind: str
    as_of: str
    #: What a post's words must hold to be about this figure
    marks: Tuple[str, ...]
    #: Names people would type to find it
    names: Tuple[str, ...] = field(default=())


@lru_cache(maxsize=1)
def reference() -> dict:
    return json.loads(REFERENCE.read_text(encoding="utf-8"))


# ── Writing a figure down ───────────────────────────────────────────────────


def _rounded(value, places: str = "1") -> Decimal:
    return Decimal(str(value)).quantize(Decimal(places), ROUND_HALF_UP)


def _plain(value: Decimal) -> str:
    """``36.00`` is 36 and ``16.50`` is 16.5."""
    text = f"{value:,f}"
    return text.rstrip("0").rstrip(".") if "." in text else text


def money(kes, digits: int = 1) -> str:
    """``KES 86.9 billion``. Trillions have two digits, as on the Debt page."""
    size = abs(Decimal(str(kes)))
    if size >= Decimal("999.95e9"):
        return f"KES {_plain(_rounded(Decimal(str(kes)) / 10**12, '0.01'))} trillion"
    if size >= Decimal("999.95e6"):
        return f"KES {_plain(_rounded(Decimal(str(kes)) / 10**9, '0.1' if digits == 1 else '0.01'))} billion"
    return f"KES {_plain(_rounded(Decimal(str(kes)) / 10**6, '0.1'))} million"


def short_money(kes) -> str:
    """``14.58B``, for the small space on a picture."""
    return money(kes, 2).replace("KES ", "").replace(" trillion", "T").replace(" billion", "B").replace(" million", "M")


def in_full(kes) -> str:
    return f"KES {int(kes):,}"


def _day(value: str) -> str:
    """``30 June 2026``"""
    year, month, day = value.split("-")
    names = ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
             "November", "December")
    return f"{int(day)} {names[int(month) - 1]} {year}"


def _tag(name: str) -> str:
    """``Murang’a`` becomes ``Muranga``."""
    flat = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    return "".join(part[:1].upper() + part[1:] for part in re.split(r"[^A-Za-z0-9]+", re.sub(r"['’]", "", flat)) if part)


def _table(title: str, key: str, *, number: Optional[str] = None) -> Optional[str]:
    """The report's own name for a table. None when nobody has read it there."""
    name = reference()["tables"].get(title, {}).get(key)
    return f"{number}. {name}" if name and number else name


def _figure(*, key: str, group: str, kind: str, as_of: str, sentence: str, says: str, hashtags: Iterable[str],
            page_url: str, picture: dict, publisher: str, label: str, page: Optional[int], url: Optional[str],
            proof: dict, early: bool, marks: Iterable[str], names: Iterable[str] = ()) -> Optional[Figure]:
    """One figure, or None when there is no report page to check it against."""
    if not url or not page:
        return None
    source = f"Source: {publisher}, page {page}." + (" Early figure." if early else "")
    # The figure, what it means, and where it is from, each on its own line.
    words = "\n\n".join((*re.split(r"(?<=\.)\s+(?=[A-Z0-9])", says, maxsplit=1), source))
    if NOT_OURS_TO_SAY.search(f"{sentence} {words}"):
        logger.warning("A figure was left out because of its words: %s", key)
        return None
    return Figure(
        public={
            "key": key, "group": group, "sentence": sentence, "words": words, "hashtags": list(hashtags),
            "page_url": page_url,
            "picture": {"style": "big", "top": "", "big": "", "bottom": "", "parts": [], **picture},
            "source": {"label": label, "page": page, "url": url if "#page=" in url else f"{url}#page={page}"},
            "proof": {"shown": None, "printed": None, "unit": None, "table": None, "row": None, "quote": None,
                      "in_full": None, **proof},
            "early": early,
        },
        kind=kind, as_of=as_of, marks=tuple(marks), names=tuple(names),
    )


def _part(label: str, value, amount=None) -> dict:
    return {"label": label, "value": str(value), "amount": None if amount is None else float(amount)}


# ── Counties: bills and spending ────────────────────────────────────────────


def _county_figures() -> List[Optional[Figure]]:
    year = budget_records.periods()["default_county_year"]
    found: List[Optional[Figure]] = []
    record = budget_records.counties(year)
    for county in record["counties"]:
        county = {**county, "period": record["period"]}
        found += [_bills(county), _bills_share(county), _county_spending(county)]
    return found


def _county_place(county: dict) -> dict:
    return {
        "row": reference()["printed_county"].get(county["id"], county["name"]),
        "address": f"/counties/{county['id']}-county", "tag": f"{_tag(county['name'])}County",
    }


def _bills(county: dict) -> Optional[Figure]:
    bills, place, name = county["unpaid_bills"], _county_place(county), county["name"]
    if not bills["total_kes"]:
        return None
    amount, source = money(bills["total_kes"]), bills["source"]
    year = county["period"]["label"]
    return _figure(
        key=f"county-unpaid-bills:{county['id']}:{year}", group="counties", kind="county-unpaid-bills",
        as_of=bills["as_of"], sentence=f"{name} County owes {amount} in unpaid bills.",
        says=f"{name} County owes {amount} in unpaid bills. That is work, goods and other costs it has not paid for, "
             f"as at {_day(bills['as_of'])}.",
        hashtags=["PendingBills", place["tag"]], page_url=place["address"],
        picture={"top": f"{name} County owes", "big": amount, "bottom": "in unpaid bills", "art": "bills"},
        publisher=source["publisher"], label=f"{source['publisher']}, {year}", page=source["page"], url=source["link"],
        proof={"shown": amount, "printed": f"{Decimal(bills['total_kes']) / 10**6:,.2f}", "unit": MILLIONS,
               "table": _table(source["title"], source["table"], number=source["table"]), "row": place["row"],
               "in_full": in_full(bills["total_kes"])},
        early=False, marks=(name, amount), names=(name,),
    )


def _bills_share(county: dict) -> Optional[Figure]:
    bills, place, name = county["unpaid_bills"], _county_place(county), county["name"]
    given = county["spending"]["given_kes"]
    if not bills["total_kes"] or not given:
        return None
    share = Decimal(bills["total_kes"]) / given * 100
    whole = int(_rounded(share))
    if whole < 1:
        return None
    source, year = bills["source"], county["period"]["label"]
    picture = {"style": "bar", "big": f"{whole} of every 100 shillings",
               "bottom": f"is what {name} owes its suppliers, set against a year’s budget",
               "parts": [_part("Owed", whole, share), _part("The rest of the budget", 100 - whole, 100 - share)]}
    if share > 100:
        # More than a whole budget can't be drawn as a part of one.
        picture.update(big=f"{whole} for every 100 shillings", parts=[])
    return _figure(
        key=f"county-bills-share:{county['id']}:{year}", group="counties", kind="county-bills-share",
        as_of=bills["as_of"], sentence=f"{name} owes suppliers {whole} shillings for every 100 in a year’s budget",
        says=f"{name} County owes its suppliers {whole} shillings for every 100 in its {year} budget. "
             f"That is {money(bills['total_kes'])} in unpaid bills.",
        hashtags=["PendingBills", place["tag"]], page_url=place["address"], picture=picture,
        publisher=source["publisher"], label=f"{source['publisher']}, {year}", page=source["page"], url=source["link"],
        proof={"shown": f"{whole} of every 100", "printed": _plain(_rounded(share, "0.01")),
               "unit": "Bills as a per cent of the year’s budget",
               "table": _table(source["title"], source["table"], number=source["table"]), "row": place["row"]},
        early=False, marks=(name, f"{whole} shillings for every 100"), names=(name,),
    )


def _county_spending(county: dict) -> Optional[Figure]:
    spending, place, name = county["spending"], _county_place(county), county["name"]
    if spending["spent_pct_printed"] is None or not spending["given_kes"]:
        return None
    share = Decimal(spending["spent_kes"]) / spending["given_kes"] * 100
    whole, source, year = int(_rounded(share)), spending["source"], county["period"]["label"]
    if whole > 100:
        return None
    return _figure(
        key=f"county-spending:{county['id']}:{year}", group="counties", kind="county-spending",
        as_of=source["as_of"], sentence=f"{name} County spent {whole} of every 100 shillings in its {year} budget",
        says=f"{name} County spent {whole} of every 100 shillings in its {year} budget. "
             f"It had {money(spending['given_kes'])} to spend and used {money(spending['spent_kes'])}.",
        hashtags=["CountyBudget", place["tag"]], page_url=place["address"],
        picture=_spent_picture(whole, share, f"is what {name} County spent of its {year} budget"),
        publisher=source["publisher"], label=f"{source['publisher']}, {year}", page=source["page"], url=source["link"],
        proof={"shown": f"{whole} of every 100", "printed": f"{spending['spent_pct_printed']:.2f}",
               "unit": "Spent, as a per cent of the budget",
               "table": _table(source["title"], source["table"], number=source["table"]), "row": place["row"]},
        early=False, marks=(name, f"spent {whole} of every 100"), names=(name,),
    )


def _spent_picture(whole: int, share: Decimal, bottom: str) -> dict:
    return {"style": "bar", "big": f"{whole} of every 100 shillings", "bottom": bottom, "tone": "good",
            "parts": [_part("Spent", whole, share), _part("Not spent", 100 - whole, 100 - share)]}


# ── Budget: what the national offices spent ─────────────────────────────────


def _budget_figures() -> List[Optional[Figure]]:
    year = budget_records.periods()["national"][0]["year"]
    record = budget_records.national(year)
    label = record["period"]["label"]
    everyone = _national_spending(
        "all", "Ministries and national offices", record["ministries"], label, "MDAs Total", ("ministries", "budget"))
    return [everyone] + [
        _national_spending(group["id"], group["name"], group, label,
                           reference()["printed_sector"].get(group["id"]), (group["name"],))
        for group in record["groups"]
    ]


def _national_spending(slug: str, name: str, money_row: dict, year: str, row: Optional[str],
                       names: Tuple[str, ...]) -> Optional[Figure]:
    if not money_row["given_kes"] or money_row["spent_kes"] is None:
        return None
    share = Decimal(money_row["spent_kes"]) / money_row["given_kes"] * 100
    whole, source = int(_rounded(share)), money_row["source"]
    if whole > 100:
        return None
    who = name if slug == "all" else f"The {name[0].lower() + name[1:]} offices"
    return _figure(
        key=f"national-spending:{slug}:{year}", group="budget",
        kind="national-spending" if slug == "all" else "national-group-spending", as_of=source["as_of"],
        sentence=f"{who} spent {whole} of every 100 shillings in their {year} budget",
        says=f"{who} spent {whole} of every 100 shillings in their {year} budget. "
             f"They had {money(money_row['given_kes'])} to spend and used {money(money_row['spent_kes'])}.",
        hashtags=["KenyaBudget"], page_url="/budget",
        picture=_spent_picture(whole, share, f"is what {who[0].lower() + who[1:]} spent of their {year} budget"),
        publisher=source["publisher"], label=f"{source['publisher']}, {year}", page=source["page"], url=source["link"],
        proof={"shown": f"{whole} of every 100", "printed": str(whole), "unit": "Spent, as a per cent of the budget",
               "table": _table(source["title"], "sectors"), "row": row},
        early=False, marks=(who, f"spent {whole} of every 100"), names=names,
    )


# ── Debt ────────────────────────────────────────────────────────────────────


def _publisher(source: dict) -> str:
    return re.sub(r"^The ", "", source["publisher"])


def _debt_figures() -> List[Optional[Figure]]:
    return [_debt_payments(), *_debt_total()]


def _debt_payments() -> Optional[Figure]:
    record = fiscal_records.debt_payments()
    newest, source = record["years"][-1], record["sources"]["table"]
    whole, left = int(_rounded(newest["pct_of_revenue"])), newest["left_of_100"]
    early, year = newest["status"] == "early", newest["year"]
    says = f"{whole} of every 100 shillings the government raised in {year} went to paying debt."
    if len(record["years"]) > 3:
        before = record["years"][-4]
        says += f" Three years earlier it was {_rounded(before['pct_of_revenue'])}."
    return _figure(
        key=f"debt-payments:{year}", group="debt", kind="debt-payments", as_of=source["as_of"],
        sentence=f"{whole} of every 100 shillings the government raised went to debt in {year}", says=says,
        hashtags=["KenyaDebt"], page_url="/debt",
        picture={"style": "note", "top": f"{whole} of every 100 shillings the government raised went to debt",
                 "bottom": f"{left} were left for everything else",
                 "parts": [_part("Debt", whole, newest["pct_of_revenue"]),
                           _part("Everything else", left, 100 - Decimal(str(newest["pct_of_revenue"])))]},
        publisher=_publisher(source), label=f"Treasury, {year}", page=source["page"], url=source["link"],
        proof={"shown": f"{whole} of every 100", "printed": str(newest["pct_of_revenue"]),
               "unit": "As a percentage of revenues", "table": _table(source["title"], "payments"),
               "row": "Total debt services"},
        early=early, marks=(f"{whole} of every 100", "debt"), names=("debt", "Treasury", "loans"),
    )


def _debt_total() -> List[Optional[Figure]]:
    record = fiscal_records.debt_overview()
    total, share = record["total"], record["share"]
    source, amount = total["source"], money(total["amount_kes"])
    month = _day(total["as_of"]).split(" ", 1)[1]
    each = f"KES {int(_rounded(Decimal(share['per_household_kes']) / 1000)) * 1000:,}"
    printed = Decimal(total["amount_kes"]) / 10**9
    shared = dict(
        group="debt", as_of=total["as_of"], hashtags=["KenyaDebt"], page_url="/debt", publisher=_publisher(source),
        label=f"Treasury, {month}", page=source["page"], url=source["link"], early=total["status"] == "early",
        proof={"shown": amount, "printed": f"{printed:,.2f}", "unit": BILLIONS, "row": "Total public debt stock",
               "in_full": in_full(total["amount_kes"])},
        names=("debt", "Treasury", "loans"),
    )
    people = _plain(_rounded(Decimal(share["population"]) / 10**6, "0.1"))
    return [
        _figure(key=f"debt-total:{total['as_of'][:7]}", kind="debt-total", sentence=f"Kenya owes {amount}",
                says=f"Kenya owes {amount}, as at {_day(total['as_of'])}. "
                     f"{_rounded(total['domestic_pct'])} of every 100 shillings of it is owed to lenders in Kenya.",
                picture={"top": "Kenya owes", "big": amount, "bottom": f"as at {_day(total['as_of'])}"},
                marks=("Kenya owes", amount), **shared),
        _figure(key=f"debt-per-household:{total['as_of'][:7]}", kind="debt-per-household",
                sentence=f"Kenya’s debt comes to {each} for each household",
                says=f"Kenya owes {amount}. Shared out between {people} million people, with {share['household_size']} "
                     f"in each home, that is {each} for each household.",
                picture={"top": "Kenya’s debt comes to", "big": each, "bottom": "for each household"},
                marks=(amount, each), **shared),
    ]


# ── Audits ──────────────────────────────────────────────────────────────────


def _verdict_figure() -> Optional[Figure]:
    record = audit_records.verdicts(scope="county")
    newest = record["years"][0]
    year, counts = newest["year"], newest["counts"]
    clean = [(place["name"].replace("'", "’"), verdict) for place in record["places"] for verdict in place["verdicts"]
             if verdict["year"] == year and verdict["verdict"] == "clean"]
    if len(clean) != counts["clean"] or not clean:
        # With no clean county there is no row to open and check.
        return None
    report, total = clean[0][1]["report"], counts["total"]
    if len(clean) == 1:
        name = clean[0][0]
        sentence = f"Only {name} got a clean report, out of {total} counties"
        says = f"Only {name} got a clean report from the auditor for {year}, out of {total} counties."
        big, row, marks = name, name, (name, "clean report", str(total))
    else:
        sentence = f"{len(clean)} of {total} counties got a clean report"
        says = f"{len(clean)} of {total} counties got a clean report from the auditor for {year}."
        big, row, marks = f"{len(clean)} clean", ", ".join(name for name, _ in clean), (f"{len(clean)} of {total}",)
    says += f" The auditor found problems in the accounts of the other {total - len(clean)}."
    return _figure(
        key=f"county-verdicts:{year}", group="audits", kind="county-verdicts", as_of=_audit_date(year),
        sentence=sentence, says=says, hashtags=["KenyaAudit"], page_url="/audits",
        picture={"style": "stamp", "top": f"{len(clean)} of {total} counties got a clean report", "big": big,
                 "parts": [_part("Clean", len(clean), len(clean)), _part("Not clean", total - len(clean), total - len(clean))]},
        publisher="Auditor-General", label=f"Auditor-General, {year}", page=report["page"], url=report["url"],
        proof={"shown": f"{len(clean)} of {total}", "printed": "Unmodified", "unit": "The auditor’s word for clean",
               "table": _table(report["title"], "clean"), "row": row},
        early=False, marks=marks, names=(*(name for name, _ in clean), "verdict", "clean"),
    )


def _audit_date(year: str) -> str:
    """The end of the year an audit covers."""
    return f"20{year[-2:]}-06-30"


def _problem_figures() -> List[Optional[Figure]]:
    held = reference()["county_problems"]
    year, problems = held["year"], sorted(held["problems"], key=lambda p: -p["kes"])
    common = dict(group="audits", as_of=_audit_date(year), hashtags=["KenyaAudit"], page_url="/audits",
                  publisher="Auditor-General", label=f"Auditor-General, counties, {year}", url=held["report"], early=False)

    def proof(row: dict) -> dict:
        printed = next((m[0] for m in re.finditer(r"Kshs\.?\s?([\d,.]*\d)\s?Billion", row["quote"])
                        if Decimal(m[1].replace(",", "")) * 10**9 == row["kes"]), None)
        return {"shown": money(row["kes"], 2), "printed": printed, "quote": row["quote"]}

    top = problems[0]
    found = [_figure(
        key=f"county-problems:{year}", kind="county-problems", page=top["page"], proof=proof(top),
        sentence=f"{top['name']} are the auditor’s biggest county problem, at {money(top['kes'], 2)}",
        says=f"{top['name']} are the auditor’s biggest county problem for {year}, at {money(top['kes'], 2)} "
             f"in {top['counties']} counties. {top['says']}",
        picture={"style": "receipt", "top": "What the auditor questioned",
                 "parts": [_part(p["short"], short_money(p["kes"])) for p in problems[:4]]},
        marks=("auditor’s biggest county problem", money(top["kes"], 2)), names=("counties", "problems"), **common,
    )]
    for problem in problems:
        amount = money(problem["kes"], 2)
        where = (f"in {problem['counties']} counties" if problem["counties"] else
                 "in Nairobi alone" if problem["where"] == "Nairobi alone" else "in county governments")
        found.append(_figure(
            key=f"county-problem:{problem['id']}:{year}", kind="county-problem", page=problem["page"], proof=proof(problem),
            sentence=f"{problem['name']}: {amount} {where}",
            says=f"{problem['name']}: {amount} {where}, in the {year} audits. {problem['says']}",
            picture={"top": problem["name"], "big": amount, "bottom": where},
            marks=(problem["name"], amount), names=(problem["short"],), **common))
        worst = problem.get("worst")
        if worst:
            amount = money(worst["kes"], 2)
            sentence = worst["sentence"].format(amount=amount)
            found.append(_figure(
                key=f"county-problem:{problem['id']}:{worst['county'].lower()}:{year}", kind="county-problem-worst",
                page=worst["page"], proof=proof(worst), sentence=sentence,
                says=f"{sentence}. That is the highest of any county in the {year} audits.",
                picture={"top": problem["name"], "big": amount, "bottom": f"in {worst['county']}, the highest of any county"},
                marks=(worst["county"], amount), names=(worst["county"],), **common))
    return found


def _finding(finding: dict, *, place: str, kind: str, page_url: str, tags: List[str], names: Tuple[str, ...]) -> Optional[Figure]:
    """The largest finding of one place. Left out when we can't show the auditor printing that sum."""
    report, plain = finding["report"], finding["plain"] or {}
    if not report or not report["url"] or not finding["amount"] or not plain.get("title"):
        return None
    kes = Decimal(str(finding["amount"]["kes"]))
    printed = next((text for text in (f"{kes:,.0f}", f"{kes:,.2f}")
                    if text in (finding["text"] or "") or text in (plain.get("quote") or "")), None)
    if printed is None:
        return None
    year, title, amount = finding["year"], plain["title"].rstrip("."), money(kes, 2)
    page = reference()["sum_is_on_page"].get(finding["key"], report["page"])
    # Most titles already say the sum, such as "KES 6.85B". Saying it twice, rounded two ways, would look like two sums.
    said = next((m[0] for m in re.finditer(r"KES ([\d.]+)([BM])\b", title)
                 if abs(Decimal(m[1]) * {"B": 10**9, "M": 10**6}[m[2]] - kes) <= kes / 100), None)
    headline = title if said else f"{title} ({amount})"
    top = place[0].upper() + place[1:]
    return _figure(
        key=f"{kind}:{names[0]}:{year}", group="audits", kind=kind, as_of=_audit_date(year),
        sentence=f"Largest audit finding at {place}: {headline}" if kind == "office-finding"
        else f"{place}’s largest audit finding: {headline}",
        says=f"{title}. {'It' if said else f'At {amount}, it'} is the largest sum in the auditor’s {year} findings on {place}.",
        hashtags=tags, page_url=page_url, picture={"top": top, "big": amount, "bottom": title},
        publisher="Auditor-General", label=f"Auditor-General, {year}", page=page,
        url=re.sub(r"#page=\d+$", "", report["url"]),
        proof={"shown": said or amount, "printed": f"Kshs.{printed}", "quote": plain.get("quote"), "row": finding["heading"]},
        early=False, marks=(place, said or amount), names=names[1:] + (title,),
    )


def _finding_figures(db) -> List[Optional[Figure]]:
    found: List[Optional[Figure]] = []
    largest: Dict[str, dict] = {}
    for finding in audit_records.findings(db, scope="county", sort="amount", limit=100_000)["findings"]:
        if finding["amount"]:
            largest.setdefault(finding["county"], finding)
    names = {place["key"]: place["name"].replace("'", "’") for place in audit_records.verdicts(scope="county")["places"]}
    for key, finding in largest.items():
        found.append(_finding(finding, place=f"{names[key]} County", kind="county-finding",
                              page_url=f"/counties/{key}-county?tab=auditor", names=(key, names[key]),
                              tags=["KenyaAudit", f"{_tag(names[key])}County"]))
    offices = [(group, office) for group in audit_records.ministries(db)["groups"] for office in group["offices"]
               if office["largest_finding"]]
    offices.sort(key=lambda pair: -pair[1]["largest_finding"]["amount"]["kes"])
    for group, office in offices:
        place = f"the {office['name']}" if not office["name"].lower().startswith("the ") else office["name"].replace("The ", "the ", 1)
        found.append(_finding(office["largest_finding"], place=place, kind="office-finding",
                              page_url=f"/audits/ministries/{group['slug']}", tags=["KenyaAudit"],
                              names=(office["id"], office["name"], group["name"])))
    return found


# ── The whole list ──────────────────────────────────────────────────────────

_lock = threading.Lock()
_findings: Dict[str, tuple] = {}


def forget() -> None:
    """Read the findings again next time."""
    _findings.clear()


def _kept_findings(db, now: Callable[[], float] = time.monotonic) -> Optional[List[Figure]]:
    """None when they can't be read, so nobody takes a failed read for "no findings"."""
    where = str(db.get_bind().engine.url) if db is not None else ""
    with _lock:
        held = _findings.get(where)
        if held and now() - held[0] < FINDINGS_KEPT_SECONDS:
            return held[1]
        try:
            # Only this read is undone when it fails: turning posting on reads it while holding its locks.
            with db.begin_nested():
                read = [figure for figure in _finding_figures(db) if figure]
        except Exception as error:
            logger.error("The audit findings for posts can't be read: %s", type(error).__name__)
            return None
        _findings[where] = (now(), read)
        return read


@lru_cache(maxsize=1)
def _from_files() -> Tuple[Figure, ...]:
    """Every figure whose source is a file in this repository. They can't change while the server runs."""
    made = [*_debt_figures(), *_problem_figures(), _verdict_figure(), *_county_figures(), *_budget_figures()]
    return tuple(figure for figure in made if figure)


def _size(figure: Figure) -> float:
    amounts = [part["amount"] for part in figure.public["picture"]["parts"][:1] if part["amount"] is not None]
    full = figure.public["proof"]["in_full"]
    return float(full[4:].replace(",", "")) if full else amounts[0] if amounts else float("inf")


def _mixed(figures: Iterable[Figure]) -> List[Figure]:
    """Newest first, and one of each kind before a second of any, so 47 counties never fill the first page."""
    kinds: Dict[str, List[Figure]] = {}
    for figure in figures:
        kinds.setdefault(figure.kind, []).append(figure)
    placed = []
    for order, (kind, held) in enumerate(kinds.items()):
        if kind.startswith("county-unpaid") or kind.startswith("county-bills"):
            held.sort(key=_size, reverse=True)
        placed += [(turn, order, figure) for turn, figure in enumerate(held)]
    placed.sort(key=lambda row: (row[0], [-int(n) for n in row[2].as_of.split("-")], row[1]))
    return [figure for _, _, figure in placed]


def _flat(text: str) -> str:
    flat = unicodedata.normalize("NFKD", text.replace("’", "'")).encode("ascii", "ignore").decode() if text else ""
    return re.sub(r"\s+", " ", flat.lower().replace("ksh", "kes"))


def _searchable(text: str) -> str:
    return re.sub(r"[^a-z0-9. ]+", " ", _flat(re.sub(r"['’]", "", text)))


def figures(db, *, group: Optional[str] = None, q: Optional[str] = None, page: int = 1) -> dict:
    """One page of figures. ``unread`` names what could not be read, so a short list says why it is short."""
    found, unread = list(_from_files()), []
    if group in (None, "audits"):
        audits = _kept_findings(db)
        unread = ["audit_findings"] if audits is None else []
        found += audits or []
    found = [figure for figure in found if group in (None, figure.public["group"])]
    asked = _searchable(q or "").split()
    if asked:
        found = [figure for figure in found
                 if all(word in _searchable(" ".join((figure.public["sentence"], figure.public["source"]["label"], *figure.names)))
                        for word in asked)]
    found = _mixed(found)
    return {
        "figures": [figure.public for figure in found[(page - 1) * PER_PAGE: page * PER_PAGE]],
        "total": len(found), "page": page, "pages": max(1, -(-len(found) // PER_PAGE)), "unread": unread,
        "has_more": page * PER_PAGE < len(found),
    }


def figure(db, key: str) -> Optional[dict]:
    """One figure by its key, or None when the site no longer shows it."""
    for held in _from_files():
        if held.public["key"] == key:
            return held.public
    return next((held.public for held in _kept_findings(db) or [] if held.public["key"] == key), None)


#: The four shapes drawn under "Ideas from the site", and the kind of figure each one shows best
IDEAS = ("debt-payments", "county-verdicts", "county-problems", "county-bills-share")


def ideas(used: Iterable[str] = ()) -> List[dict]:
    """One figure of each shape, leaving out places and figures a post already has. Reads no database."""
    used, held = set(used), _mixed(_from_files())
    places = {name for figure in held if figure.public["key"] in used and figure.public["group"] == "counties"
              for name in figure.names}
    found = []
    for kind in IDEAS:
        fits = (figure.public for figure in held if figure.kind == kind and figure.public["key"] not in used
                and not places.intersection(figure.names)
                and (figure.public["picture"]["style"] != "bar" or figure.public["picture"]["parts"]))
        found += [public for public in [next(fits, None)] if public]
    return found


# ── From a post back to its figure ──────────────────────────────────────────


def _home(url: Optional[str]) -> str:
    return re.sub(r"^www\.", "", urlsplit(url or "").hostname or "")


def find(db, words: str, sources: Iterable[str]) -> Optional[dict]:
    """The figure a post's words are about: same publisher, same place and same amount. Otherwise None."""
    homes, text = {_home(url) for url in sources}, _flat(words)
    homes.discard("")
    if not homes or not text:
        return None

    def first(held: Iterable[Figure]) -> Optional[dict]:
        # The one with the most to match wins, so "for each household" is not taken for the total.
        fits = [figure for figure in held if _home(figure.public["source"]["url"]) in homes
                and all(_stands_in(mark, text) for mark in figure.marks)]
        return max(fits, key=lambda figure: sum(map(len, figure.marks))).public if fits else None

    return first(_from_files()) or (first(_kept_findings(db) or []) if "oagkenya.go.ke" in homes else None)


def _stands_in(mark: str, text: str) -> bool:
    """As a whole: ``6.9 billion`` does not stand in ``86.9 billion``."""
    return re.search(rf"(?<![\w.]){re.escape(_flat(mark))}(?![\w]|\.\d)", text) is not None


_MONTHS = r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
#: Numbers that say which report or when, and never what it found
_ONLY_WHICH_OR_WHEN = re.compile(
    rf"https?://\S+|#\w+|\b(?:fy\s*)?(?:19|20)\d\d\s*[/–-]\s*(?:20)?\d\d\b|\b\d{{1,2}}(?:st|nd|rd|th)?\s+{_MONTHS}\b(?:,?\s+\d{{4}})?"
    rf"|\b{_MONTHS}\s+\d{{1,2}}(?:st|nd|rd|th)?\b(?:,?\s+\d{{4}})?|\b(?:19|20)\d\d\b|\b(?:pages?|pp?\.|tables?|chapters?|volumes?|annex|part)\s*\d+(?:\.\d+)*"
    r"|\b(?:first|last)\s+\d+\s+months\b|\bq[1-4]\b|\b\d{1,2}[:.]\d\d\s*(?:am|pm)?\b(?=\s*(?:am|pm|eat))", re.I)


def needs_a_figure(words: str) -> bool:
    """True when the words hold no amount, share or count: they say a report is out, not what it found."""
    return re.search(r"\d", _ONLY_WHICH_OR_WHEN.sub(" ", words or "")) is None
