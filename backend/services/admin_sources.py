"""What we hold from each source the night reads, and what needs the owner's look.

Every answer is read from the rows the site itself uses. What the rows don't
say is ``None``, and a part that can't be read is ``"held": None``: the page
then says so, and the rest still answers.
"""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from datetime import date, datetime, timezone
from typing import Any, Callable, Optional

from sqlalchemy import and_ as sa_and, func
from sqlalchemy.orm import Session, contains_eager

from models import (
    Audit, BudgetLine, CountyDebtObservation, DebtCategory, DebtTimeline, DocumentStatus, EconomicIndicator, Entity,
    EntityType, FiscalPeriod, FiscalSummary, GDPData, ImfWeoObservation, IngestionJob, Loan, PopulationData,
    QuickQuestion, RevenueBySource, SourceDocument,
)
from routers.admin_operations import error_count_expression, job_projection
from routers.data_freshness import _publication_day, _reviewed_reports
from seeding.config import SeedingSettings
from services import budget_records, needs_a_look, publication_gate as gate
from services.audit_citations import report_page_url, safe_source_url
from services.nights import NIGHT_SOURCES, last_due, read_night, read_nights
from services.publishers import controller_of_budget_criterion
from services.source_evidence import publisher_inventory_criterion

logger = logging.getLogger(__name__)

#: These have a page too, but the night doesn't read them.
OTHER_SOURCES = ("county_borrowing", "cra", "opendata")
SOURCES = (*NIGHT_SOURCES, *OTHER_SOURCES)
#: How long one source may take before the load stops it. The nightly workflow doesn't change it, and a test says so.
LIMIT_MINUTES = SeedingSettings.model_fields["domain_timeout_seconds"].default / 60
#: How far back "last read" looks. The nights answer no further.
LAST_READ_WITHIN = 31

#: How often each report comes out. Left out where nothing we hold says so.
COMES_OUT = {
    "counties_budget": "Every three months", "pending_bills": "Every three months",
    "national_budget": "Every three months", "stalled_projects": "Every three months",
    "audits": "Every year", "fiscal_summary": "Every year", "national_debt": "Every month",
    "revenue_by_source": "Every year", "economic_indicators": "Every month", "national_gdp": "Every year",
    "imf_weo": "Twice a year, in April and October", "population": "Every ten years", "cra": "Every year",
    "opendata": "Every year",
}


@dataclass(frozen=True)
class Report:
    """The newest report behind a source's figures, in the words the page shows."""

    words: str
    url: Optional[str] = None
    page: Optional[int] = None
    #: The day the publisher gives, and never one worked out from a file's own time
    published: Optional[date] = None
    counties: Optional[int] = None


# ── Small helpers ────────────────────────────────────────────────────────────

_PARTS = {"": "Yearly", "Q1": "First quarter", "H1": "Half-year", "9M": "Nine-month"}
_QUARTER_ENDS = {(6, 30): "", (9, 30): "Q1", (12, 31): "H1", (3, 31): "9M"}


def _year(label: Optional[str]) -> Optional[str]:
    """``FY2025/26``, ``FY 2025/26 Q1`` and ``2025/26`` are all "2025/26"."""
    found = re.search(r"(\d{4})/(\d{2})\b", label or "")
    return f"{found[1]}/{found[2]}" if found else None


def _part(label: str) -> Optional[str]:
    """Which part of the year a stored period is, in a word, or nothing for one we don't know."""
    return _PARTS.get(label.partition("/")[2][2:].strip().upper())


def _month(day: date) -> str:
    return f"{day:%B %Y}"


def _iso(moment: Optional[datetime]) -> Optional[str]:
    if moment is None:
        return None
    moment = moment.replace(tzinfo=timezone.utc) if moment.tzinfo is None else moment.astimezone(timezone.utc)
    return moment.isoformat(timespec="seconds").replace("+00:00", "Z")


def _one_page(pages) -> Optional[int]:
    """The page, when every figure is on the same one."""
    found = {int(number[0]) if (number := re.findall(r"\d+", str(page))) else None for page in pages if page}
    return found.pop() if len(found) == 1 else None


def published_on(url: Optional[str], meta: Any = None) -> Optional[date]:
    """The day the publisher put this exact report out, where somebody or something read it."""
    for key in (*budget_records.COUNTY_REPORTS, *budget_records.NATIONAL_REPORTS):
        if budget_records.load(key)["url"] == url:
            return _publication_day(budget_records.load(key)["published"])
    for report in _reviewed_reports():
        if url in report["urls"]:
            return None if report.get("only_a_file_time") else _publication_day(report["published"])
    return _publication_day(meta.get("release_date")) if isinstance(meta, dict) else None


def _report(words: str, document: Any, *, page: Optional[int] = None, counties: Optional[int] = None) -> Report:
    url = document.url if document is not None else None
    return Report(words, report_page_url(url, page) if safe_source_url(url) else None, page,
                  published_on(url, document.meta if document is not None else None), counties)


# ── What we hold, one reader for each source ─────────────────────────────────

def _controller_budget(db: Session, kind: str, where) -> Optional[Report]:
    newest = (
        db.query(FiscalPeriod.id, FiscalPeriod.label, BudgetLine.source_document_id,
                 func.count(func.distinct(BudgetLine.entity_id)).label("places"))
        .select_from(BudgetLine)
        .join(FiscalPeriod, BudgetLine.period_id == FiscalPeriod.id)
        .join(Entity, BudgetLine.entity_id == Entity.id)
        .join(SourceDocument, BudgetLine.source_document_id == SourceDocument.id)
        .filter(where, controller_of_budget_criterion(SourceDocument.publisher), publisher_inventory_criterion())
        .group_by(FiscalPeriod.id, FiscalPeriod.label, FiscalPeriod.start_date, FiscalPeriod.end_date,
                  BudgetLine.source_document_id)
        .order_by(FiscalPeriod.start_date.desc(), FiscalPeriod.end_date.desc(), func.count(BudgetLine.id).desc(),
                  BudgetLine.source_document_id.desc())
        .first()
    )
    if newest is None:
        return None
    part, year = _part(newest.label), _year(newest.label)
    words = f"{part} {kind} report, {year}" if part and year else f"{kind.capitalize()} report, {newest.label}"
    return _report(words, db.get(SourceDocument, newest.source_document_id),
                   counties=newest.places if kind == "county" else None)


def _county_budgets(db: Session) -> Optional[Report]:
    return _controller_budget(db, "county", Entity.type == EntityType.COUNTY)


def _national_spending(db: Session) -> Optional[Report]:
    return _controller_budget(db, "national", Entity.type != EntityType.COUNTY)


def _quarter_report(day: date) -> str:
    """A Controller of Budget county report, from the day its figures stop."""
    part = _QUARTER_ENDS.get((day.month, day.day))
    first = day.year if day.month > 6 else day.year - 1
    return f"{_PARTS[part]} county report, {first}/{(first + 1) % 100:02d}" if part is not None \
        else f"County report, to {day.day} {_month(day)}"


def _unpaid_bills(db: Session) -> Optional[Report]:
    as_at = gate.county_pending_reporting_date(db)
    if as_at is None:
        return None
    rows = [
        loan for loan in db.query(Loan).join(Loan.entity).options(contains_eager(Loan.entity))
        .filter(Entity.type == EntityType.COUNTY, Loan.debt_category == DebtCategory.PENDING_BILLS)
        if gate.county_pending_bills_row_is_published(loan) and gate.pending_bills_row_as_at(loan) == as_at
    ]
    documents = {loan.source_document_id for loan in rows}
    pages = [entry.get("page") for loan in rows for entry in gate._pending_bills_entries(loan)]
    return _report(_quarter_report(date.fromisoformat(as_at)),
                   db.get(SourceDocument, documents.pop()) if len(documents) == 1 else None,
                   page=_one_page(pages), counties=len({loan.entity_id for loan in rows}))


def _county_entities(db: Session, key: str) -> list[Any]:
    """One key of every county's own record, and never the rest of it."""
    return [value for (value,) in db.query(Entity.meta[key]).filter(Entity.type == EntityType.COUNTY) if value]


def _stalled_projects(db: Session) -> Optional[Report]:
    blocks = [block for block in _county_entities(db, "stalled_projects")
              if isinstance(block, dict) and isinstance(block.get("source"), dict)]
    newest = max((block["source"] for block in blocks), key=lambda source: source.get("as_of") or "", default=None)
    if newest is None or not newest.get("as_of"):
        return None
    url = newest.get("url")
    same = [block for block in blocks if block["source"].get("url") == url and block.get("rows")]
    words = _quarter_report(date.fromisoformat(newest["as_of"])).replace(" county report", " report")
    return Report(words, url if safe_source_url(url) else None, None, published_on(url), len(same))


def _audit_findings(db: Session) -> Optional[Report]:
    newest = (
        db.query(FiscalPeriod.id, FiscalPeriod.label).join(Audit, Audit.period_id == FiscalPeriod.id)
        .filter(gate.publishable_audit_criterion())
        .order_by(FiscalPeriod.start_date.desc(), FiscalPeriod.end_date.desc()).first()
    )
    if newest is None:
        return None
    found = (
        db.query(Entity.type, Audit.source_document_id, func.count(Audit.id))
        .join(Entity, Audit.entity_id == Entity.id)
        .filter(gate.publishable_audit_criterion(), Audit.period_id == newest.id)
        .group_by(Entity.type, Audit.source_document_id).all()
    )
    kinds = {kind == EntityType.COUNTY for kind, _, _ in found}
    words = "County and national reports" if len(kinds) == 2 else "County reports" if True in kinds else "National report"
    counts = {document: count for _, document, count in found}
    documents = db.query(SourceDocument).filter(SourceDocument.id.in_(counts)).all()
    # Several reports make up a year. Open the newest one whose date we know, or the one with the most findings.
    main = max(documents, key=lambda doc: (published_on(doc.url, doc.meta) or date.min, counts[doc.id]), default=None)
    return _report(f"{words}, {_year(newest.label) or newest.label}", main)


def _yearly_budget_totals(db: Session) -> Optional[Report]:
    row = db.query(FiscalSummary).order_by(FiscalSummary.fiscal_year.desc()).first()
    if row is None:
        return None
    document = row.source_document
    from_treasury = document is not None and "treasury" in document.publisher.lower()
    return _report(f"{'Budget estimates' if from_treasury else 'Budget'}, {_year(row.fiscal_year) or row.fiscal_year}",
                   document, page=_one_page([row.page_ref]))


def _who_kenya_owes(db: Session) -> Optional[Report]:
    from services.treasury_national_debt import latest_treasury_stock_edition

    newest = latest_treasury_stock_edition(db)
    if newest is None:
        loans = (db.query(Loan.id).join(Entity, Loan.entity_id == Entity.id)
                 .filter(Entity.type == EntityType.NATIONAL, Loan.debt_category != DebtCategory.PENDING_BILLS))
        if loans.first():
            raise LookupError("debt is held, and not from a bulletin we have checked")
        return None
    stock, document = newest
    return _report(f"Debt bulletin, {_month(date.fromisoformat(stock['as_of']))}", db.get(SourceDocument, document))


def _debt_over_the_years(db: Session) -> Optional[Report]:
    row = db.query(DebtTimeline).order_by(DebtTimeline.year.desc()).first()
    if row is None:
        return None
    # The newest year may stop in June. The cell it was read from says which month.
    evidence = row.meta.get("source_evidence") if isinstance(row.meta, dict) else None
    spots = [item["locator"] for item in evidence or [] if isinstance(item, dict) and isinstance(item.get("locator"), dict)
             and re.match(rf"{row.year}-\d\d\b", str(item["locator"].get("cell")))]
    until = _month(date(row.year, int(str(spots[0]["cell"])[5:7]), 1)) if spots else str(row.year)
    return _report(f"Statistical bulletin, to {until}", row.source_document,
                   page=_one_page(spot.get("page") for spot in spots))


def _taxes_by_type(db: Session) -> Optional[Report]:
    row = (
        db.query(RevenueBySource).join(SourceDocument, RevenueBySource.source_document_id == SourceDocument.id)
        .filter(func.lower(SourceDocument.publisher) == "kenya revenue authority",
                RevenueBySource.amount_billion_kes.isnot(None))
        .order_by(RevenueBySource.fiscal_year.desc(), RevenueBySource.id.desc()).first()
    )
    return row and _report(f"Yearly result, {_year(row.fiscal_year) or row.fiscal_year}", row.source_document)


def _prices_and_jobs(db: Session) -> Optional[Report]:
    row = (db.query(EconomicIndicator).filter(EconomicIndicator.indicator_type == "inflation_rate_12m")
           .order_by(EconomicIndicator.indicator_date.desc()).first())
    return row and _report(f"Inflation, {_month(row.indicator_date)}", row.source_document)


def _size_of_the_economy(db: Session) -> Optional[Report]:
    row = (db.query(GDPData).filter(GDPData.entity_id.is_(None), GDPData.quarter.is_(None))
           .order_by(GDPData.year.desc()).first())
    return row and _report(str(row.year), row.source_document)


def _forecasts(db: Session) -> Optional[Report]:
    from services.weo_debt_history import reviewed_ratio_release, reviewed_weo_snapshot

    newest = reviewed_weo_snapshot(db)
    release = reviewed_ratio_release(newest[1], newest[0]) if newest else None
    if release is None:
        # Held, and not one of the editions we have checked, so its date isn't known.
        return Report("World Economic Outlook") if db.query(ImfWeoObservation.id).first() else None
    return Report("World Economic Outlook", release.workbook_url, None, _publication_day(release.published_at))


def _population(db: Session) -> Optional[Report]:
    counties = (db.query(PopulationData).join(Entity, PopulationData.entity_id == Entity.id)
                .filter(Entity.type == EntityType.COUNTY))
    row = counties.order_by(PopulationData.year.desc()).first()
    if row is None:
        return None
    return _report("2019 census" if row.year == 2019 else str(row.year), row.source_document,
                   counties=counties.filter(PopulationData.year == row.year).count())


def _governors(db: Session) -> Optional[Report]:
    from seeding.extractors.cog_governors import SOURCE_URL

    # A name with no note of where it was read came from our own old list, not from theirs.
    named = len(_county_entities(db, "governor_provenance"))
    return Report(f"Current list, {named} governor{'' if named == 1 else 's'}", SOURCE_URL) if named else None


def _learn_pages(db: Session) -> Optional[Report]:
    ours = db.query(func.count(QuickQuestion.id)).filter(QuickQuestion.is_active.is_(True)).scalar()
    return Report(f"{ours} question{'' if ours == 1 else 's'}") if ours else None


def _by_address(words: str, *urls: str) -> Callable[[Session], Optional[Report]]:
    def read(db: Session) -> Optional[Report]:
        document = (db.query(SourceDocument).filter(SourceDocument.url.in_(urls))
                    .order_by(SourceDocument.id.desc()).first())
        return document and _report(words, document)
    return read


def _county_borrowing(db: Session) -> Optional[Report]:
    row = db.query(CountyDebtObservation).order_by(CountyDebtObservation.as_at.desc()).first()
    if row is None:
        return None
    return _report(f"County loans, to {row.as_at.day} {_month(row.as_at)}", db.get(SourceDocument, row.source_document_id),
                   page=_one_page([row.page_ref]))


def _readers() -> dict[str, Callable[[Session], Optional[Report]]]:
    from seeding.domains.cra.source import URL as CRA_REPORT
    from seeding.domains.opendata.source import REPORT_URL, URL as SURVEY_TABLE

    return {
        "counties_budget": _county_budgets, "pending_bills": _unpaid_bills, "national_budget": _national_spending,
        "stalled_projects": _stalled_projects, "audits": _audit_findings, "fiscal_summary": _yearly_budget_totals,
        "national_debt": _who_kenya_owes, "debt_timeline": _debt_over_the_years, "revenue_by_source": _taxes_by_type,
        "economic_indicators": _prices_and_jobs, "national_gdp": _size_of_the_economy, "imf_weo": _forecasts,
        "population": _population, "county_officials": _governors, "learning_hub": _learn_pages,
        "county_borrowing": _county_borrowing, "cra": _by_address("Sharing of revenue, 2026/27", CRA_REPORT),
        "opendata": _by_address("Economic Survey, 2026", SURVEY_TABLE, REPORT_URL),
    }


def _held(db: Session, source: str) -> tuple[Optional[bool], Optional[Report]]:
    """Whether we hold a report from it, and which. ``None`` when that can't be read."""
    try:
        report = _readers()[source](db)
    except Exception as error:  # one table that can't be read must not hide the other sources
        logger.warning("What we hold from %s could not be read: %s", source, type(error).__name__)
        db.rollback()
        return None, None
    return report is not None, report


def _as_answer(held: Optional[bool], report: Optional[Report]) -> dict:
    return {"held": held, "report": report and {
        "words": report.words, "url": report.url, "page": report.page,
        "published": report.published.isoformat() if report.published else None,
        "counties": report.counties,
    }}


def read_sources(db: Session) -> dict:
    """The newest report from each source the night reads."""
    return {"sources": [{"source": source, **_as_answer(*_held(db, source))} for source in NIGHT_SOURCES]}


def _last_loaded(db: Session, source: str) -> Optional[dict]:
    for night in read_nights(db, LAST_READ_WITHIN)["nights"]:
        row = next(row for row in night["sources"] if row["source"] == source)
        if row["state"] == "loaded":
            figures = db.query(IngestionJob.items_processed).filter(IngestionJob.id == row["job_id"]).scalar()
            return {"at": row["finished_at"], "figures": figures}
    return None


def read_source(db: Session, source: str) -> Optional[dict]:
    """One source, or nothing for a name we don't know."""
    if source not in SOURCES:
        return None
    nightly = source in NIGHT_SOURCES
    answer = {"source": source, "nightly": nightly, "limit_minutes": LIMIT_MINUTES,
              "comes_out": COMES_OUT.get(source), **_as_answer(*_held(db, source))}
    if nightly:
        return {**answer, "last_read": _last_loaded(db, source), "last_record": None}
    newest = (db.query(IngestionJob.id).filter(IngestionJob.domain == source)
              .order_by(IngestionJob.started_at.desc(), IngestionJob.id.desc()).first())
    records = _records(db, [newest.id]) if newest else []
    return {**answer, "last_read": None, "last_record": records[0] if records else None}


# ── The record of a night, with the details that are safe to show ────────────

def _records(db: Session, ids: list[int]) -> list[dict]:
    rows = (db.query(IngestionJob, error_count_expression(db)).filter(IngestionJob.id.in_(ids))
            .order_by(IngestionJob.started_at, IngestionJob.id).all())
    return [job_projection(job, error_count=errors, metadata=job.meta) for job, errors in rows]


def read_record(db: Session, night: date) -> Optional[dict]:
    """Every record the night wrote, oldest first. No stored error text is in it."""
    found = read_night(db, night)
    if found is None:
        return None
    return {"night": found["night"], "records": _records(db, [row["job_id"] for row in found["sources"] if row["job_id"]])}


def night_of_record(db: Session, job_id: int) -> Optional[dict]:
    """Which source an old link to one record was about, and its night, if a night wrote it."""
    job = db.query(IngestionJob.domain, IngestionJob.started_at).filter(IngestionJob.id == job_id).first()
    if job is None:
        return None
    night = read_night(db, last_due(job.started_at.replace(tzinfo=timezone.utc)))
    wrote_it = night is not None and any(row["job_id"] == job_id for row in night["sources"])
    return {"source": job.domain if job.domain in SOURCES else None, "night": night["night"] if wrote_it else None}


# ── What needs a look ────────────────────────────────────────────────────────

#: The gate's own names for why it holds a finding back, as the owner reads them.
HELD_BACK = {
    "no_page_reference": "We have no page number, so readers couldn’t check it.",
    "finding_text_unreadable_cid": "The words came out of the PDF as code.",
    "source_document_has_no_url": "We have no link to the report, so readers couldn’t check it.",
    "source_document_has_invalid_url": "The link to the report is broken, so readers couldn’t check it.",
    "unclassified": "It didn’t pass our checks.",
}


def _opening(text: str, most: int = 170) -> str:
    """The first words of a finding, cut between two words."""
    text = " ".join(text.split())
    codes = re.match(r"(?:\(cid:\d+\)\s?){8}", text)
    if codes:
        return codes[0].strip()
    return text if len(text) <= most else text[:most].rsplit(" ", 1)[0].rstrip(".,;:") + "…"


def _findings(db: Session):
    """What the page shows of a finding, before asking which ones."""
    return (
        db.query(Audit.id, Audit.finding_text, Audit.page_ref, gate.why_held_back().label("why"),
                 Entity.type, Entity.canonical_name, FiscalPeriod.label, SourceDocument.url)
        .join(Entity, Audit.entity_id == Entity.id).join(FiscalPeriod, Audit.period_id == FiscalPeriod.id)
        .join(SourceDocument, Audit.source_document_id == SourceDocument.id)
    )


def _place_and_words(row) -> dict:
    return {
        "id": row.id,
        "place": "National government" if row.type == EntityType.NATIONAL else row.canonical_name,
        "year": _year(row.label) or row.label,
        "words": _opening(row.finding_text or ""),
    }


def read_held_back(db: Session, page: int, page_size: int) -> dict:
    rows = (
        _findings(db).filter(~gate.publishable_audit_criterion(), ~gate.retired_audit_fixture_criterion(),
                             ~gate._removed_after_review())
        .order_by(Audit.id).offset((page - 1) * page_size).limit(page_size).all()
    )
    total = gate.count_findings_to_decide(db)
    return {
        "total": total, "page": page, "page_size": page_size, "has_more": page * page_size < total,
        "items": [{
            **_place_and_words(row),
            "reason": {"code": row.why, "text": HELD_BACK[row.why]},
            "url": report_page_url(row.url, row.page_ref),
        } for row in rows],
    }


def list_deleted(db: Session, page: int, page_size: int) -> dict:
    """The findings an admin deleted, newest first. Each can be brought back."""
    deleted = needs_a_look.deleted_findings(db)
    start = (page - 1) * page_size
    shown = deleted[start:start + page_size]
    rows = {row.id: row for row in _findings(db).filter(Audit.id.in_([one for one, _ in shown]))}
    return {
        "total": len(deleted), "page": page, "page_size": page_size, "has_more": page * page_size < len(deleted),
        "items": [{**_place_and_words(rows[one]), "deleted_at": at} for one, at in shown if one in rows],
    }


def _unread(db: Session):
    """Failed files still on the list: not the ones an admin cleared."""
    return sa_and(SourceDocument.status == DocumentStatus.FAILED, SourceDocument.id.not_in(needs_a_look.looked_at(db)))


def _publisher_group(name: str) -> str:
    """Who a file came from. One office is stored under several spellings."""
    plain = name.lower().replace("-", " ")
    if "auditor general" in plain:
        return "Auditor-General"
    if "county treasury" in plain:
        return "County treasuries"
    if "treasury" in plain and "central bank" in plain:
        return "Treasury and Central Bank"
    return name


def read_unread_files(db: Session) -> dict:
    """Files we stored and could not read, counted by who published them."""
    unread = _unread(db)
    groups: dict[str, dict] = {}
    for publisher, count, first, last in (
            db.query(SourceDocument.publisher, func.count(SourceDocument.id), func.min(SourceDocument.created_at),
                     func.max(SourceDocument.created_at)).filter(unread).group_by(SourceDocument.publisher)):
        group = groups.setdefault(_publisher_group(publisher), {"count": 0, "first": [], "last": []})
        group["count"] += count
        group["first"] += [first] if first else []
        group["last"] += [last] if last else []
    used = (db.query(func.count(Audit.id)).join(SourceDocument, Audit.source_document_id == SourceDocument.id)
            .filter(unread, gate.publishable_audit_criterion()).scalar())
    return {
        "total": sum(group["count"] for group in groups.values()), "used_by_findings": used,
        # Clearing the list sends these back, so a file that fails in the meantime stays on it.
        "ids": [one for one, in db.query(SourceDocument.id).filter(unread).order_by(SourceDocument.id)],
        "groups": [{"publisher": name, "count": group["count"], "first_added": _iso(min(group["first"], default=None)),
                    "last_added": _iso(max(group["last"], default=None))}
                   for name, group in sorted(groups.items(), key=lambda item: (-item[1]["count"], item[0]))],
    }


def list_unread_files(db: Session, page: int, page_size: int) -> dict:
    files = db.query(SourceDocument.id, SourceDocument.title, SourceDocument.publisher, SourceDocument.url,
                     SourceDocument.created_at).filter(_unread(db))
    total = files.count()
    rows = (files.order_by(SourceDocument.created_at.desc(), SourceDocument.id.desc())
            .offset((page - 1) * page_size).limit(page_size))
    return {
        "total": total, "page": page, "page_size": page_size, "has_more": page * page_size < total,
        "items": [{"id": row.id, "title": row.title, "publisher": _publisher_group(row.publisher),
                   "added": _iso(row.created_at), "url": row.url if safe_source_url(row.url) else None} for row in rows],
    }


def read_needs_a_look(db: Session, page: int, page_size: int) -> dict:
    """Each part on its own: one that can't be read is ``None``, and never a 0."""
    def part(name: str, read: Callable[[], Any]) -> Any:
        try:
            return read()
        except Exception as error:
            logger.warning("What needs a look could not be read (%s): %s", name, type(error).__name__)
            db.rollback()
            return None

    return {
        "on_the_site": part("findings", lambda: db.query(func.count(Audit.id))
                            .filter(gate.publishable_audit_criterion()).scalar()),
        "held_back": part("held back", lambda: read_held_back(db, page, page_size)),
        "deleted": part("deleted", lambda: len(needs_a_look.deleted_findings(db))),
        "files": part("files", lambda: read_unread_files(db)),
    }
