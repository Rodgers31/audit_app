"""The page a report is about: is it one of ours, what it is called, and what the site says there.

``frontend/lib/corrections/contracts.ts`` writes the same addresses. Both are
checked against ``tests/fixtures/correction_pages.json``, so they can't drift apart.
"""
from __future__ import annotations

import asyncio
import logging
import re
from dataclasses import dataclass
from urllib.parse import parse_qsl, urlencode, urlsplit

from models import Audit, BudgetLine, DebtTimeline, EconomicIndicator, FiscalPeriod, GDPData, Loan, PovertyIndex, RevenueBySource, SourceDocument
from seeding.source_observations import SourceObservationUnavailable
from services import audit_accounts, audit_plain_words, audit_records, post_figures
from services.public_report_view import ReportViewUnavailable, public_report_view
from services.publication_gate import publishable_audit_criterion

logger = logging.getLogger(__name__)

FOUND = "What the auditor found"
#: Every public page with one fixed address, by the name readers know it by.
PAGES = {
    "/": "The front page", "/about": "About AuditGava", "/accessibility": "Accessibility",
    "/accountability/unaccounted-funds": "Money not accounted for", "/audits": "Audits",
    "/audits/ministries": "Ministries", "/budget": "Budget", "/corrections": "Corrections", "/counties": "Counties",
    "/counties/compare": "Counties side by side", "/debt": "National debt", "/learn": "Learn",
    "/learn/auditor-general-guide": "What the auditor does", "/learn/budget-guide": "Follow this year’s budget",
    "/learn/county-money-guide": "How your county gets its money", "/learn/glossary": "Words made simple",
    "/learn/government": "Who does what", "/learn/quiz": "Test what you know", "/learn/videos": "Videos",
    "/learn/why-it-matters": "Why this matters", "/privacy": "Privacy Policy", "/sources": "Data and sources",
    "/terms": "Terms of Use", "/transparency": "Follow the money",
}
COUNTY_TABS = {"money": "Money", "auditor": FOUND, "scores": "Scores"}
_COUNTY = re.compile(r"/counties/([a-z0-9]+(?:-[a-z0-9]+)*)")
_MINISTRY = re.compile(r"/audits/ministries/([a-z0-9]+(?:-[a-z0-9]+)*)")
_FIGURE = re.compile(r"/sources/figures/([a-z_]+)/([1-9][0-9]{0,9})")
_REPORT = re.compile(r"/reports/([a-z_]+)/([1-9][0-9]{0,9})")
_KEY, _YEAR = r"oag:[a-f0-9]{12}:p[1-9][0-9]{0,4}:[1-9][0-9]{0,4}b?", r"20[0-9]{2}-[0-9]{2}"
#: The parts of an address that say which figure a reader was looking at, in the order they are written.
#: Anything else is dropped before it reaches us: an address can carry a login or somebody's search.
_COUNTY_PARTS = {"tab": "|".join(COUNTY_TABS), "year": _YEAR, "office": "executive|assembly", "finding": _KEY}
_MINISTRY_PARTS = {"office": r"[0-9]{1,6}(?:-[0-9]{1,4})?", "finding": _KEY}
_PARTS = {
    "/audits": {"place": r"[a-z0-9]+(?:-[a-z0-9]+)*", "year": r"20[0-9]{2}/[0-9]{2}", "finding": _KEY},
    "/budget": {"year": _YEAR}, "/transparency": {"year": _YEAR},
    "/counties/compare": {"ids": r"[a-z0-9-]{1,40}(?:,[a-z0-9-]{1,40}){1,2}"},
}
_FIGURES = {
    "budget_lines": (BudgetLine, "Budget allocation"), "loans": (Loan, "Debt still owed"),
    "gdp_data": (GDPData, "Economic output"), "economic_indicators": (EconomicIndicator, "Economic figure"),
    "poverty_indices": (PovertyIndex, "Share living in poverty"), "debt_timeline": (DebtTimeline, "Total public debt"),
    "revenue_by_source": (RevenueBySource, "Money received by source"),
}
_REPORTS = {"national_budget": "national budget", "revenue_by_source": "taxes", "audits": "audit",
            "pending_bills": "unpaid bills", "counties_budget": "county budget"}


@dataclass(frozen=True)
class Target:
    path: str
    parts: dict


def read_page(page: str) -> Target | None:
    """The page an address opens, or None when it isn't written exactly as our own form writes it."""
    url = urlsplit(page)
    try:
        fields = parse_qsl(url.query, keep_blank_values=True, max_num_fields=8)
    except ValueError:
        return None
    parts = dict(fields)
    if (len(parts) != len(fields) or page != url.path + (f"?{urlencode(parts)}" if parts else "")):
        return None
    if _REPORT.fullmatch(url.path):
        return Target(url.path, parts)
    if url.path in PAGES:
        allowed = _PARTS.get(url.path, {})
    elif _COUNTY.fullmatch(url.path):
        allowed = _COUNTY_PARTS
    elif _MINISTRY.fullmatch(url.path):
        allowed = _MINISTRY_PARTS
    elif (figure := _FIGURE.fullmatch(url.path)) and figure[1] in _FIGURES:
        allowed = {}
    else:
        return None
    if [name for name in allowed if name in parts] != list(parts):
        return None
    return Target(url.path, parts) if all(re.fullmatch(allowed[name], value) for name, value in parts.items()) else None


def _identifier(value: str | None) -> int | None:
    if value is None or not re.fullmatch(r"[1-9][0-9]{0,9}", value):
        return None
    number = int(value)
    return number if number <= 2_147_483_647 else None


def _county(db, county_id: str):
    # The county page's own handling of old links, looked up when asked: main registers this router.
    from main import _resolve_county_entity
    from services.county_identity import official_county_code

    if county_id.isdigit() and len(county_id) > 10:
        return None
    county = _resolve_county_entity(db, county_id)
    return county if county is not None and official_county_code(county.canonical_name) is not None else None


def _county_name(county) -> str:
    """The name the county's own page has: "Nairobi County", also where the record says "Nairobi City County"."""
    name = audit_records._county_name(audit_accounts.county_key(county.canonical_name))
    return f"{name.replace(chr(39), '’')} County"


def read_finding(db, key: str) -> dict | None:
    """One finding as the site shows it now, or None when it isn't on the site."""
    _, report_key, page, _ = key.split(":")
    report = next((held for held in audit_accounts.reports() if held["key"] == report_key), None)
    if report is None:
        return None
    documents = {row.id: row.url for row in db.query(SourceDocument.id, SourceDocument.url)
                 .filter(SourceDocument.url.contains(report["file"], autoescape=True))}
    rows = db.query(Audit).filter(Audit.source_document_id.in_(documents), publishable_audit_criterion(),
                                  Audit.page_ref.contains(page[1:], autoescape=True))
    row = next((row for row in rows if audit_plain_words.finding_key(
        documents[row.source_document_id], row.page_ref, row.external_reference) == key), None)
    if row is None:
        return None
    url, year = documents[row.source_document_id], audit_records.year_label(row.audit_year)
    county = report["scope"] == "county"
    # Paragraph numbers start again in every report, so only the national one's lead to an office.
    account = None if county or not year else audit_accounts.account_of_paragraph(
        year, audit_plain_words.paragraph_number(row.external_reference))
    amount = audit_plain_words.stored_finding_amount(row, url, county=county)
    linked = audit_records.report_link(url, audit_plain_words.page_number(row.page_ref))
    return {"place": _county_name(row.entity) if county else account and account["name"], "group": account and account.get("group"),
            "entity_id": row.entity_id, "year": year, "amount": amount and post_figures.money(amount, 2),
            "report_url": linked and linked["url"]}


def _finding_is_there(db, target: Target, county=None, group: str | None = None) -> bool:
    key = target.parts.get("finding")
    if key is None:
        return True
    finding = read_finding(db, key)
    return bool(finding and (county is None or finding["entity_id"] == county.id)
                and (group is None or finding["group"] == group))


def _figure_exists(db, table, record_id) -> bool:
    model = _FIGURES.get(table, (None,))[0]
    if record_id is None or model is None:
        return False
    # The evidence page also serves intentionally unverified observations.
    # Require the exact retrievable row, rather than requiring a good verdict.
    query = db.query(model.id).filter(model.id == record_id)
    if model is BudgetLine:
        query = query.join(FiscalPeriod, BudgetLine.period_id == FiscalPeriod.id)
    return query.one_or_none() is not None


def _report_exists(db, domain, document_id, params) -> bool:
    if document_id is None or params.keys() - {"view", "entity", "record", "snapshot"}:
        return False
    entity, record = _identifier(params.get("entity")), _identifier(params.get("record"))
    if ("entity" in params and entity is None) or ("record" in params and record is None):
        return False
    try:
        public_report_view(db, domain=domain, document_id=document_id, view=params.get("view"),
                           snapshot=params.get("snapshot"), entity=entity, record=record)
    except SourceObservationUnavailable as failure:
        if failure.operational:
            raise
        return False
    except (ReportViewUnavailable, ValueError, TypeError, KeyError):
        return False
    return True


def resolve_correction_target(db, page: str) -> bool:
    """Is this a page, and a finding, that the site shows right now?"""
    target = read_page(page)
    if target is None:
        return False
    if target.path in PAGES:
        return _finding_is_there(db, target)
    if match := _COUNTY.fullmatch(target.path):
        county = _county(db, match[1])
        return county is not None and _finding_is_there(db, target, county=county)
    if match := _MINISTRY.fullmatch(target.path):
        return any(group["slug"] == match[1] for group in audit_accounts.groups()) and _finding_is_there(db, target, group=match[1])
    if match := _FIGURE.fullmatch(target.path):
        return _figure_exists(db, match[1], _identifier(match[2]))
    match = _REPORT.fullmatch(target.path)
    return _report_exists(db, match[1], _identifier(match[2]), target.parts)


# ── For the admin ────────────────────────────────────────────────────────────


def office_kind(page: str) -> str:
    """Whose reply it says it is: the page tells us which kind of office it is about."""
    path = urlsplit(page).path
    return "county" if _COUNTY.fullmatch(path) and path not in PAGES else "ministry" if _MINISTRY.fullmatch(path) else "office"


def page_title(db, page: str) -> str:
    """What to call the page: "Nairobi County, What the auditor found"."""
    target = read_page(page)
    if target is None:
        return urlsplit(page).path
    if key := target.parts.get("finding"):
        finding = read_finding(db, key)
        if finding and finding["place"]:
            return f"{finding['place']}, {FOUND}"
    if target.path in PAGES:
        return PAGES[target.path]
    if match := _COUNTY.fullmatch(target.path):
        county, tab = _county(db, match[1]), COUNTY_TABS.get(target.parts.get("tab"))
        name = _county_name(county) if county is not None else match[1].replace("-", " ").title()
        return f"{name}, {tab}" if tab else name
    if match := _MINISTRY.fullmatch(target.path):
        group = next((group["name"] for group in audit_accounts.groups() if group["slug"] == match[1]), match[1])
        return f"{group}, {FOUND}"
    if match := _FIGURE.fullmatch(target.path):
        return _FIGURES.get(match[1], (None, "A figure"))[1]
    return f"A {_REPORTS.get(_REPORT.fullmatch(target.path)[1], 'source')} report"


_POST_GROUPS = {"/debt": "debt", "/budget": "budget", "/audits": "audits"}
_SHORT = {"county-unpaid-bills": "Unpaid bills", "county-bills-share": "Unpaid bills against the budget",
          "county-spending": "Budget spent"}


def _shown_figures(db, path: str, county=None) -> list[dict]:
    """The page's figures, from the same code that offers them for a post."""
    key = audit_accounts.county_key(county.canonical_name) if county is not None else None
    group, query = ("counties", key.replace("-", " ")) if key else (_POST_GROUPS.get(path), None)
    if group is None:
        return []
    found, page = [], 1
    while True:
        answer = post_figures.figures(db, group=group, q=query, page=page)
        for figure in answer["figures"]:
            home = urlsplit(figure["page_url"]).path
            if home == path or (key and audit_accounts.county_key(home.rsplit("/", 1)[-1]) == key):
                found.append({"name": _SHORT.get(figure["key"].split(":")[0], figure["sentence"])[:200],
                              "says": figure["proof"]["shown"], "report_url": figure["source"]["url"]})
        if not answer["has_more"]:
            return [figure for figure in found if figure["says"]]
        page += 1


def on_the_site(db, page: str) -> list[dict]:
    """What the site says on this page right now: ``[{name, says, report_url}]``. Read, never typed.

    Empty when the page has no figure we can read for the owner. They then open it and look.
    """
    target = read_page(page)
    if target is None:
        return []
    if key := target.parts.get("finding"):
        finding = read_finding(db, key)
        if finding is None:
            return []
        return [{"name": name, "says": finding[part], "report_url": finding["report_url"]}
                for name, part in (("Year", "year"), ("Amount", "amount")) if finding[part]]
    if target.path in PAGES:
        return _shown_figures(db, target.path)
    if match := _COUNTY.fullmatch(target.path):
        county = _county(db, match[1])
        return _shown_figures(db, target.path, county) if county is not None else []
    if match := _FIGURE.fullmatch(target.path):
        from routers.data_provenance import verify_data_point

        shown = asyncio.run(verify_data_point(match[1], entity_id=None, year=None, db=db, record_id=int(match[2]), measure=None))
        url = shown.source_url if str(shown.source_url or "").startswith(("https://", "http://")) else None
        return [{"name": _FIGURES[match[1]][1], "says": shown.value[:200], "report_url": url}] if shown.value else []
    return []
