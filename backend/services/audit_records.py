"""Findings, counts, verdicts, ministry groups and the day's auditor's words.

The routes in ``routers/audit_records.py`` are thin; the reading is here. Two
rules hold everywhere: audit amounts are never added up, and a report that was
not read to its end gives no national findings or counts, only the reason.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from typing import Dict, Iterable, List, Optional, Sequence

from sqlalchemy import or_

from models import Audit, Country, Entity, EntityType, SourceDocument
from seeding.extractors.oag_accounts import same_issue
from services import audit_accounts, audit_plain_words
from services.audit_citations import report_page_url
from services.audit_derived import national_report_unfinished
from services.publication_gate import publishable_audit_criterion

logger = logging.getLogger(__name__)

LEVELS = ("serious", "warning", "note")
LEVEL_OF = {"critical": "serious", "warning": "warning", "info": "note"}

NOT_READ_TO_THE_END = "report_not_read_to_the_end"
NOT_READ = "no_findings_read_for_this_year"
NO_CHECKED_WORDS = "no_checked_words_yet"

KENYA = timezone(timedelta(hours=3))

#: The finding itself says the auditor raised it before. Anything vaguer is
#: left unsaid.
_RAISED = re.compile(
    r"\b(raised|reported|highlighted|noted|observed|pointed out)\b[^.]{0,60}"
    r"\b(previous|prior|last)\b[^.]{0,20}\b(year|audit|report)"
    r"|\b(previous|prior) years?\b[^.]{0,6} (audit )?reports?\b"
    r"|\brecurr(ing|ent)\b",
    re.IGNORECASE,
)


class UnknownPlace(LookupError):
    """The address names a county, group or year that doesn't exist."""


def year_label(audit_year: Optional[int]) -> Optional[str]:
    return f"{audit_year - 1}/{audit_year % 100:02d}" if audit_year else None


def audit_year_of(year: str) -> int:
    found = re.fullmatch(r"(20\d\d)[/-](\d\d)", year or "")
    if not found or (int(found[1]) + 1) % 100 != int(found[2]):
        raise UnknownPlace(f"year {year!r}")
    return int(found[1]) + 1


def report_link(url: Optional[str], page: Optional[int]) -> Optional[dict]:
    """The report's title, the page and the address that opens it."""
    try:
        from services.audit_report_links import finding_report
    except ImportError:
        finding_report = None
    if finding_report is not None:
        linked = finding_report(url, page)
        if linked is not None:
            return linked
    held = audit_accounts.report_for_url(url)
    if held is None:
        return None
    return {
        "title": held["title"], "page": page, "url": report_page_url(url, page),
        "url_absent_reason": None, "copy_url": None,
        "size_mb": round(held["size_bytes"] / 1_000_000, 1),
    }


# --- places ---------------------------------------------------------------


def _county_names(db) -> Dict[str, dict]:
    """Every Kenyan county row, by its short name."""
    found: Dict[str, dict] = {}
    for entity_id, name in (
        db.query(Entity.id, Entity.canonical_name)
        .join(Country, Entity.country_id == Country.id)
        .filter(Entity.type == EntityType.COUNTY, Country.iso_code == "KEN")
    ):
        key = audit_accounts.county_key(name)
        place = found.setdefault(key, {"ids": [], "name": _county_name(key)})
        place["ids"].append(entity_id)
    known = audit_accounts.county_years()[0]["counties"]
    return {key: place for key, place in found.items() if key in known}


def _group(slug: str) -> dict:
    found = next((g for g in audit_accounts.groups() if g["slug"] == slug), None)
    if found is None:
        raise UnknownPlace(f"group {slug!r}")
    return found


# --- rows -----------------------------------------------------------------


class _Row:
    """One stored finding, without its text until a page needs it."""

    __slots__ = ("id", "entity_id", "reference", "page", "paragraph", "level", "year",
                 "document_id", "url", "key", "account", "assembly", "text", "title", "auditee", "amount")

    def __init__(self, raw):
        self.id, self.entity_id, self.reference = raw.id, raw.entity_id, raw.external_reference
        self.page = audit_plain_words.page_number(raw.page_ref)
        self.paragraph = audit_plain_words.paragraph_number(raw.external_reference)
        self.level = LEVEL_OF[getattr(raw.severity, "value", raw.severity)]
        self.year = year_label(raw.audit_year)
        self.document_id = raw.source_document_id
        self.key = self.account = self.assembly = self.text = self.title = self.auditee = self.amount = None


def _rows(db, *, scope: str, entity_ids=None, year=None, votes=None, office=None) -> List[_Row]:
    """Every published finding in scope: identity and level, no text."""
    query = db.query(
        Audit.id, Audit.entity_id, Audit.external_reference, Audit.page_ref,
        Audit.severity, Audit.audit_year, Audit.source_document_id,
    ).filter(publishable_audit_criterion(), Audit.external_reference.isnot(None))
    if scope == "county":
        query = query.filter(Audit.entity_id.in_(entity_ids))
        if office:
            letter = "A" if office == "assembly" else "E"
            query = query.filter(or_(
                Audit.external_reference.like(f"OAG-CV-%-{letter}%"),
                # The 2020/21 volumes number their counties like ministries. Sorted below.
                Audit.external_reference.like("OAG-BB-2020/2021-%"),
            ))
    else:
        national = [f"OAG-BB-{long}-" for long in _national_long_years(year)]
        if not national:
            return []
        if votes:
            national = [f"{start}V{vote}-" for start in national for vote in votes]
        query = query.filter(or_(*(Audit.external_reference.startswith(s) for s in national)))
    if year:
        query = query.filter(Audit.audit_year == audit_year_of(year))
    rows = [_Row(raw) for raw in query]
    urls = dict(
        db.query(SourceDocument.id, SourceDocument.url)
        .filter(SourceDocument.id.in_({row.document_id for row in rows}))
    ) if rows else {}
    kept = []
    for row in rows:
        row.url = urls.get(row.document_id)
        report = audit_accounts.report_for_url(row.url)
        if report is None or row.page is None or row.paragraph is None:
            continue
        if scope == "county":
            row.assembly = _is_assembly(row.reference, report)
            if office and row.assembly != (office == "assembly"):
                continue
        row.key = f"oag:{report['key']}:p{row.page}:{audit_plain_words.paragraph_label(row.reference)}"
        if scope == "national":
            row.account = audit_accounts.account_of_paragraph(row.year, row.paragraph)
        kept.append(row)
    return kept


def _national_long_years(year: Optional[str]) -> List[str]:
    years = [year] if year else audit_accounts.national_years()
    return [f"{y[:4]}/20{y[-2:]}" for y in years if y in audit_accounts.national_years()]


def _chunks(values: Sequence, size: int = 500):
    for at in range(0, len(values), size):
        yield values[at : at + size]


def _load_words(db, rows: Iterable[_Row], *, county: bool) -> None:
    """The auditor's words, heading and amount for these rows."""
    wanted = {row.id: row for row in rows if row.text is None}
    for ids in _chunks(list(wanted)):
        for raw in db.query(
            Audit.id, Audit.finding_text,
            Audit.provenance[0]["title"].as_string().label("title"),
            Audit.provenance[0]["auditee"].as_string().label("auditee"),
        ).filter(Audit.id.in_(ids)):
            row = wanted[raw.id]
            row.text, row.title, row.auditee = raw.finding_text or "", raw.title, raw.auditee
            row.amount = audit_plain_words.finding_amount(
                row.title, row.text, county=county, key=row.key
            )


def _place_in_report(row: _Row) -> tuple:
    return (-int(row.year[:4]), LEVELS.index(row.level), row.url, row.page, row.paragraph, row.id)


def _by_level(row: _Row) -> tuple:
    return (LEVELS.index(row.level), *_place_in_report(row))


def _by_amount(row: _Row) -> tuple:
    return (row.amount is None, -(row.amount or 0), *_place_in_report(row))


def _tally(rows: Iterable[_Row]) -> dict:
    count = Counter(row.level for row in rows)
    return {**{level: count[level] for level in LEVELS}, "total": sum(count.values())}


def _unfinished(db, rows: Iterable[_Row]) -> bool:
    return any(national_report_unfinished(db, doc) for doc in {row.document_id for row in rows})


def _national_gap(db, rows: List[_Row]) -> Optional[str]:
    if not rows:
        return NOT_READ
    return NOT_READ_TO_THE_END if _unfinished(db, rows) else None


# --- words ----------------------------------------------------------------


def _matching(db, rows: List[_Row], q: str, names: Dict[int, str]) -> List[_Row]:
    """Rows that hold every word asked for, in the auditor's or the plain words."""
    terms = list(dict.fromkeys(q.lower().split()))[:6]
    if not terms:
        return rows
    in_text: Dict[int, set] = {}
    for ids in _chunks([row.id for row in rows], 2000):
        hits = [Audit.finding_text.icontains(term, autoescape=True) for term in terms]
        for raw in db.query(Audit.id, *hits).filter(Audit.id.in_(ids), or_(*hits)):
            in_text[raw[0]] = {term for term, hit in zip(terms, raw[1:]) if hit}
    kept = []
    for row in rows:
        entry = audit_plain_words.plain_entry(row.key) or {}
        second = entry.get("second") or {}
        words = " ".join(str(part or "") for part in (
            entry.get("title"), entry.get("happened"), second.get("text"), entry.get("answer"),
            row.account["name"] if row.account else names.get(row.entity_id),
        )).lower()
        found = in_text.get(row.id, set())
        if all(term in found or term in words for term in terms):
            kept.append(row)
    return kept


def _raised_the_year_before(db, rows: List[_Row]) -> set:
    """Ids of county findings whose heading the same office had the year before."""
    rows = [row for row in rows if row.title]
    if not rows:
        return set()
    years = {audit_year_of(row.year) - 1 for row in rows}
    before = set()
    for raw in db.query(
        Audit.entity_id, Audit.audit_year, Audit.external_reference, SourceDocument.url,
        Audit.provenance[0]["title"].as_string().label("title"),
    ).join(SourceDocument, SourceDocument.id == Audit.source_document_id).filter(
        publishable_audit_criterion(),
        Audit.entity_id.in_({row.entity_id for row in rows}), Audit.audit_year.in_(years),
    ):
        assembly = _is_assembly(raw.external_reference, audit_accounts.report_for_url(raw.url))
        before.add((raw.entity_id, raw.audit_year, assembly, _flat(raw.title)))
    return {
        row.id for row in rows
        if (row.entity_id, audit_year_of(row.year) - 1, row.assembly, _flat(row.title)) in before
    }


def _flat(title: object) -> str:
    return " ".join(re.findall(r"[a-z0-9]+", str(title or "").lower()))


def _is_assembly(reference: Optional[str], report: Optional[dict]) -> bool:
    """Whether a county finding is the assembly's: by its number, or by the volume that prints it.

    2020/21 numbers don't say, and most stored rows of that year name no office.
    """
    number = re.match(r"OAG-CV-[^-]+-([AE])\d", reference or "")
    return number[1] == "A" if number else (report or {}).get("kind") == "assemblies"


def _raised_before(row: _Row, repeated: set) -> Optional[bool]:
    """True when the report shows it. Not found is null, not "no"."""
    if row.id in repeated or _RAISED.search(row.text or ""):
        return True
    if row.account and row.title:
        issues = (i["title"] for e in row.account.get("earlier") or [] for i in e["issues"])
        if any(same_issue(row.title, issue) for issue in issues):
            return True
    return None


_PLAIN_FIELDS = ("title", "happened", "second", "answer", "quote", "amount_label", "parts")


def finding_json(row: _Row, *, places: Dict[int, tuple], repeated: set = frozenset()) -> dict:
    """One finding, in the shape every page shares."""
    entry = audit_plain_words.plain_entry(row.key)
    county, name = places.get(row.entity_id, (None, None)) if not row.account else (None, None)
    if row.account:
        office = row.account["name"]
    elif row.auditee:
        office = row.auditee
    else:
        office = f"County {'Assembly' if row.assembly else 'Executive'} of {name}"
    return {
        "key": row.key,
        "level": row.level,
        "year": row.year,
        "scope": "national" if row.account else "county",
        "county": county,
        "group": row.account["group"] if row.account else None,
        "account": row.account["id"] if row.account else None,
        "office": office,
        "heading": row.title,
        "text": audit_plain_words.split_heading(row.text, row.title),
        "plain": {name: entry.get(name) for name in _PLAIN_FIELDS} if entry else None,
        "amount": None if row.amount is None else {
            "kes": float(row.amount),
            "label": audit_plain_words.finding_amount_label(row.key, row.text),
        },
        "raised_before": _raised_before(row, repeated),
        "report": report_link(row.url, row.page),
    }


def _as_json(db, rows: List[_Row], *, scope: str, places: Dict[int, tuple]) -> List[dict]:
    _load_words(db, rows, county=scope == "county")
    repeated = _raised_the_year_before(db, rows) if scope == "county" else set()
    return [finding_json(row, places=places, repeated=repeated) for row in rows]


# --- findings -------------------------------------------------------------


def _places(counties: Dict[str, dict]) -> Dict[int, tuple]:
    return {i: (key, place["name"]) for key, place in counties.items() for i in place["ids"]}


def _pick_counties(counties: Dict[str, dict], county: Optional[str]) -> Dict[str, dict]:
    if county is None:
        return counties
    key = audit_accounts.county_key(county)
    if key not in audit_accounts.county_years()[0]["counties"]:
        raise UnknownPlace(f"county {county!r}")
    return {key: counties[key]} if key in counties else {}


def findings(db, *, scope: str, county=None, group=None, office=None, year=None,
             level=None, q=None, sort="level", page=1, limit=20) -> dict:
    """One page of findings, and how many there are at each level.

    Sorting every county's findings by amount means reading all their words, so
    without a county, a year or a search it covers the newest year. ``year`` in
    the answer says so.
    """
    if scope == "county" and sort == "amount" and not (county or year or q):
        year = county_finding_years()[0]
    places: Dict[int, tuple] = {}
    if scope == "county":
        chosen = _pick_counties(_county_names(db), county)
        places = _places(chosen)
        rows = _rows(db, scope=scope, entity_ids=list(places), year=year, office=office)
        gap = None if rows or year is None or year in county_finding_years() else NOT_READ
    else:
        votes = _group(group)["votes"] if group else None
        if office and not group:
            votes = [office.split("-")[0]]
        rows = _rows(db, scope=scope, year=year, votes=votes)
        gap = _national_gap(db, rows)
        if office:
            rows = [row for row in rows if row.account and row.account["id"] == office]
    head = {
        "scope": scope, "county": next(iter({k for k, _ in places.values()}), None) if county else None,
        "group": group, "office": office, "year": year, "level": level, "q": q,
        "sort": sort, "page": page, "limit": limit,
    }
    if gap:
        return {**head, "total": None, "pages": None, "counts": None, "findings": [],
                "absent_reason": gap}
    if q:
        rows = _matching(db, rows, q, {i: name for i, (_, name) in places.items()})
    counts = _tally(rows)
    if level:
        rows = [row for row in rows if row.level == level]
    if sort == "amount":
        _load_words(db, rows, county=scope == "county")
        rows.sort(key=_by_amount)
    else:
        rows.sort(key=_by_level)
    shown = rows[(page - 1) * limit : page * limit]
    return {
        **head, "total": len(rows), "pages": -(-len(rows) // limit), "counts": counts,
        "findings": _as_json(db, shown, scope=scope, places=places), "absent_reason": None,
    }


def county_finding_years() -> List[str]:
    return [year["year"] for year in audit_accounts.county_years()]


# --- counts ---------------------------------------------------------------


def counts(db, *, scope: str, county=None, group=None, year=None) -> dict:
    """How many findings, by place, year and level. Never how much money."""
    if scope == "county":
        chosen = _pick_counties(_county_names(db), county)
        places = _places(chosen)
        rows = _rows(db, scope=scope, entity_ids=list(places), year=year)
        gap = None if rows else NOT_READ
        names = {key: place["name"] for key, place in chosen.items()}
        keyed = [(places[row.entity_id][0], row) for row in rows]
    else:
        votes = _group(group)["votes"] if group else None
        rows = _rows(db, scope=scope, year=year, votes=votes)
        gap = _national_gap(db, rows)
        keyed = [(row.account["id"], row) for row in rows if row.account]
        names = {row.account["id"]: row.account["name"] for row in rows if row.account}
    base = {"scope": scope, "county": county, "group": group, "year": year}
    if gap:
        return {**base, "counts": None, "years": [], "places": [], "absent_reason": gap}
    by_place: Dict[str, List[_Row]] = {name: [] for name in names}
    for key, row in keyed:
        by_place[key].append(row)
    return {
        **base,
        "counts": _tally(rows),
        "years": _yearly(rows),
        "places": [
            {"key": key, "name": names[key], "counts": _tally(held), "years": _yearly(held)}
            for key, held in sorted(by_place.items())
        ],
        "absent_reason": None,
    }


def _yearly(rows: List[_Row]) -> List[dict]:
    years = sorted({row.year for row in rows}, reverse=True)
    return [{"year": y, **_tally(row for row in rows if row.year == y)} for y in years]


# --- verdicts -------------------------------------------------------------


def _verdict(verdict: Optional[str], report: dict, page: Optional[int]) -> dict:
    held = next((r for r in audit_accounts.reports() if r["sha256"] == report["sha256"]), None)
    return {
        "verdict": verdict,
        "label": audit_accounts.LABELS.get(verdict),
        "report": report_link(held["url"], page) if held else {
            "title": report["title"], "page": page, "url": None,
            "url_absent_reason": "We hold this report but have no address that opens it.",
            "copy_url": None, "size_mb": None,
        },
    }


def _county_name(key: str) -> str:
    return "Murang'a" if key == "muranga" else key.replace("-", " ").title()


def verdicts(*, scope: str, year=None, county=None, group=None) -> dict:
    """The auditor's own lists. Nothing here is worked out from findings."""
    if scope == "county":
        held = audit_accounts.county_years()
        if year and year not in [y["year"] for y in held]:
            raise UnknownPlace(f"year {year!r}")
        keys = sorted(_pick_counties({k: {} for k in held[0]["counties"]}, county))
        years = [y for y in held if year in (None, y["year"])]
        return {
            "scope": scope,
            "labels": audit_accounts.LABELS,
            "years": [{
                "year": y["year"],
                "counts": _verdict_counts(row["verdict"] for row in y["counties"].values()),
                "basis": audit_accounts.county_bases().get(y["basis"], y["basis"]),
            } for y in years],
            "places": [{
                "key": key,
                "name": _county_name(key),
                "verdicts": [
                    {"year": y["year"], **_verdict(
                        y["counties"][key]["verdict"], y["report"], y["counties"][key]["page"]
                    )} for y in years if key in y["counties"]
                ],
            } for key in keys],
        }
    held_years = audit_accounts.national_years()
    if year and year not in held_years:
        raise UnknownPlace(f"year {year!r}")
    if group:
        _group(group)
    shown = year or held_years[0]
    report = audit_accounts.national_report(shown)
    accounts = [a for a in report["accounts"] if group in (None, a.get("group"))]
    return {
        "scope": scope,
        "labels": audit_accounts.LABELS,
        "year": shown,
        "group": group,
        "years": [{
            "year": y,
            "counts": _verdict_counts(
                a["verdict"] for a in audit_accounts.national_report(y)["accounts"]
                if group in (None, a.get("group"))
            ),
        } for y in held_years],
        "accounts": [{
            "id": a.get("id"), "name": a["name"], "kind": a.get("kind"), "group": a.get("group"),
            "chapter_page": a.get("page"),
            **_verdict(a["verdict"], report["report"], a["list_page"]),
        } for a in accounts],
    }


def _verdict_counts(found: Iterable[str]) -> dict:
    count = Counter(found)
    return {**{v: count[v] for v in audit_accounts.LABELS}, "total": sum(count.values())}


# --- ministry groups ------------------------------------------------------


def _accounts(db, slug: Optional[str]) -> tuple:
    """The newest report's accounts, each with its findings (or the reason why not)."""
    year = audit_accounts.national_years()[0]
    votes = _group(slug)["votes"] if slug else None
    rows = _rows(db, scope="national", year=year, votes=votes)
    gap = _national_gap(db, rows)
    held: Dict[str, List[_Row]] = {}
    if not gap:
        _load_words(db, rows, county=False)
        for row in rows:
            if row.account:
                held.setdefault(row.account["id"], []).append(row)
    return year, held, gap


def _account_json(account: dict, rows: List[_Row], gap: Optional[str], report: dict) -> dict:
    largest = min((row for row in rows if row.amount is not None), key=_by_amount, default=None)
    return {
        "id": account["id"],
        "name": account["name"],
        "kind": account["kind"],
        **_verdict(account["verdict"], report, account["list_page"]),
        "chapter_page": account["page"],
        "counts": None if gap else _tally(rows),
        "largest_finding": finding_json(largest, places={}) if largest else None,
    }


def ministries(db) -> dict:
    """The ten groups, each with its own offices and one finding from each."""
    year, held, gap = _accounts(db, None)
    report = audit_accounts.national_report(year)
    out = []
    for group in audit_accounts.groups():
        accounts = [a for a in report["accounts"] if a["group"] == group["slug"]]
        rows = [row for a in accounts for row in held.get(a["id"], [])]
        out.append({
            "slug": group["slug"], "name": group["name"],
            "verdicts": _verdict_counts(a["verdict"] for a in accounts),
            "counts": None if gap else _tally(rows),
            "offices": [_account_json(a, held.get(a["id"], []), gap, report["report"])
                        for a in accounts if a["kind"] == "office"],
        })
    return {
        "year": year,
        "years_held": audit_accounts.national_years(),
        "verdicts": _verdict_counts(a["verdict"] for a in report["accounts"]),
        "groups": out,
        "grouping_source": audit_accounts.group_source(),
        "absent_reason": gap,
    }


@lru_cache(maxsize=8)
def _earlier_names(year: str) -> Dict[str, str]:
    """A person's plain names for earlier problems, by the auditor's heading."""
    path = audit_plain_words.FOLDER / f"earlier-{year.replace('/', '-')}.json"
    try:
        return json.loads(path.read_text(encoding="utf-8"))["names"]
    except (OSError, ValueError, KeyError):
        logger.exception("Plain names file can't be read: %s", path.name)
        return {}


def ministry_group(db, slug: str) -> dict:
    """One group: offices, projects, and what earlier audits said is not fixed."""
    group = _group(slug)
    year, held, gap = _accounts(db, slug)
    report = audit_accounts.national_report(year)
    accounts = [a for a in report["accounts"] if a["group"] == slug]
    by_kind = {
        kind: [_account_json(a, held.get(a["id"], []), gap, report["report"])
               for a in accounts if a["kind"] == kind]
        for kind in ("office", "project", "other")
    }
    rows = [row for held_rows in held.values() for row in held_rows]
    largest = min((r for r in rows if r.amount is not None), key=_by_amount, default=None)
    plain_names = _earlier_names(year)
    return {
        "slug": slug, "name": group["name"], "year": year,
        "verdicts": _verdict_counts(a["verdict"] for a in accounts),
        "counts": None if gap else _tally(rows),
        "largest_finding": finding_json(largest, places={}) if largest else None,
        "offices": by_kind["office"], "projects": by_kind["project"], "others": by_kind["other"],
        "not_yet_fixed": [{
            "account": a["id"], "name": a["name"], "kind": a["kind"],
            "report": _verdict(None, report["report"], note["page"])["report"],
            "count": len(note["issues"]) or None,
            "count_absent_reason": None if note["issues"] else "listed_without_headings",
            "issues": [{"title": i["title"], "plain": plain_names.get(i["title"]),
                        "raised_again": i["raised_again"]} for i in note["issues"]],
            "text": note["text"],
        } for a in accounts for note in a.get("earlier") or []],
        "absent_reason": gap,
    }


# --- the day's words ------------------------------------------------------


def today_in_kenya() -> str:
    return datetime.now(KENYA).date().isoformat()


def daily_words(db, day: str) -> dict:
    """One county finding and one national one, the same for everyone that day.

    Only findings a person wrote plain words for: their amount, quote and page
    were checked. One whose quote or amount isn't in the stored text is passed over.
    """
    date.fromisoformat(day)
    counties = _places(_county_names(db))
    year = audit_accounts.county_years()[0]["year"]
    chosen = {}
    for scope in ("county", "national"):
        rows = _rows(db, scope=scope, entity_ids=list(counties), year=year)
        rows = [
            row for row in rows
            if (entry := audit_plain_words.plain_entry(row.key))
            and entry.get("amount") is not None and entry.get("quote")
        ]
        if scope == "national" and rows and _unfinished(db, rows):
            rows = []
        rows.sort(key=lambda row: hashlib.sha256(f"{day}{row.key}".encode()).hexdigest())
        chosen[scope] = None
        for row in rows[:10]:
            _load_words(db, [row], county=scope == "county")
            quoted = _flat(audit_plain_words.plain_entry(row.key)["quote"]) in _flat(row.text)
            if quoted and audit_plain_words.persons_amount(row.key, row.text) is not None:
                chosen[scope] = _as_json(db, [row], scope=scope, places=counties)[0]
                break
    return {
        "day": day, "year": year, **chosen,
        "absent_reason": None if any(chosen.values()) else NO_CHECKED_WORDS,
    }
