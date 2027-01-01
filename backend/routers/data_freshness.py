"""
Data Freshness Router — reports how recent each data source is.

GET /api/v1/data/freshness

All three recency signals describe reports the live database holds:

* ``last_updated`` — the source document's PUBLICATION date (when the
  publisher released the data), from SourceDocument provenance or, for a
  report the database holds, from the dates read at the publisher in
  ``data/reference/source_publication_dates.json``. This is what drives the fresh/stale/outdated status, so a nightly ETL run can
  no longer make a year-old report look "fresh".
* ``last_checked`` — latest verified successful download with a recorded
  checksum; informational only. Registration is not a successful download.
* ``covers_through`` — the most recent fiscal period / observation year
  present in accepted records from that publisher.
* ``latest_accepted_edition`` — a uniquely identifiable document behind
  that period, when its exact title and direct URL are available.

Status is frequency-aware: "fresh" means within roughly one expected
publication cycle for the source's update_frequency.
"""

import json
import logging
import re
import sys
from datetime import date, datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import List, Optional
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import func, literal
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Session

from cache.redis_cache import cached
from services import budget_records
from services.audit_citations import safe_source_url
from services.publication_gate import publishable_audit_criterion
from services.publishers import CONTROLLER_OF_BUDGET, controller_of_budget_criterion

sys.path.insert(0, str(Path(__file__).parent.parent))

from seeding.domains.counties_budget.publication import (
    PDF_EXTRACTOR, WPDM_ANNUAL_URL, WPDM_EXTRACTOR, matches_wpdm_receipt, reviewed_wpdm_artifact,
)
from services.source_evidence import (
    downloaded_document_criterion,
    publisher_inventory_criterion,
)

try:
    from database import get_db
    from models import (
        Audit,
        BudgetLine,
        Country,
        DebtTimeline,
        Extraction,
        FiscalPeriod,
        GDPData,
        Loan,
        SourceDocument,
    )

    DATABASE_AVAILABLE = True
except Exception:
    DATABASE_AVAILABLE = False

    def get_db():
        return None


router = APIRouter(prefix="/api/v1/data", tags=["Data Quality"])
logger = logging.getLogger(__name__)


# ── response models ──────────────────────────────────────────────


class AcceptedEdition(BaseModel):
    source_document_id: int
    title: str
    url: str
    coverage_period: str


class SourceFreshness(BaseModel):
    source: str
    label: str
    last_updated: Optional[str] = None  # source PUBLICATION date (drives status)
    last_checked: Optional[str] = None  # successful verified download, not registration
    covers_through: Optional[str] = None
    latest_accepted_edition: Optional[AcceptedEdition] = None
    update_frequency: str
    status: str  # fresh | stale | outdated | unknown


class FreshnessResponse(BaseModel):
    sources: List[SourceFreshness]


# ── source config (static metadata — NOT coverage) ──────────────
# `publisher_pattern` selects explicit publisher aliases (no substring matches).
# `domain` determines which data table we query to learn the latest
# period covered. `update_frequency` is purely descriptive.
#
# `covers_through` is intentionally NOT stored here — it is computed
# from the database so the API never lies about recency.

SOURCE_CONFIG = [
    {
        "source": "COB",
        "label": "Controller of Budget",
        "publisher_pattern": "Controller of Budget",
        "domain": "budget",
        "update_frequency": "Quarterly",
    },
    {
        "source": "OAG",
        "label": "Office of the Auditor General",
        "publisher_pattern": "Auditor%General",
        "domain": "audit",
        "update_frequency": "Annually",
    },
    {
        "source": "KNBS",
        "label": "Kenya National Bureau of Statistics",
        "publisher_pattern": "KNBS|Bureau of Statistics",
        "domain": "economic",
        "update_frequency": "Annually",
    },
    {
        "source": "Treasury",
        "label": "National Treasury",
        "publisher_pattern": "Treasury",
        "domain": "debt",
        "update_frequency": "Quarterly",
    },
    {
        "source": "CBK",
        "label": "Central Bank of Kenya",
        "publisher_pattern": "Central Bank",
        "domain": "debt",
        "update_frequency": "Monthly",
    },
    {
        "source": "CRA",
        "label": "Commission on Revenue Allocation",
        "publisher_pattern": "CRA|Revenue Allocation",
        "domain": "budget",
        "update_frequency": "Annually",
    },
]


# Approx one publication cycle (days) per declared update frequency.
_CYCLE_DAYS = {"Monthly": 45, "Quarterly": 135, "Annually": 400}


def _freshness_status(
    last_updated: Optional[date], frequency: str = "", *, verified_instant: bool = False
) -> str:
    """Frequency-aware status: fresh within ~1 publication cycle, stale within
    ~2.5 cycles, outdated beyond — so an annually-published report is not
    judged against a 45-day window (nor a monthly series given a year's grace).
    """
    if last_updated is None:
        return "unknown"
    delta = (date.today() - last_updated).days
    cycle = _CYCLE_DAYS.get(frequency, 90)
    # A verified publisher timestamp can fall on tomorrow's local calendar
    # date after its UTC instant has already passed. Unverified dates retain
    # the strict future-date refusal.
    if delta < 0 and not (verified_instant and delta == -1):
        return "unknown"
    if delta <= cycle:
        return "fresh"
    if delta <= cycle * 2.5:
        return "stale"
    return "outdated"


# ── per-domain coverage lookups ──────────────────────────────────


def _latest_period_label_for_budget(
    db: Session, publisher_pattern: str
) -> Optional[str]:
    """Latest fiscal-period label present in BudgetLine rows whose source
    document was published by the given organisation."""
    return (
        db.query(FiscalPeriod.label)
        .join(BudgetLine, BudgetLine.period_id == FiscalPeriod.id)
        .join(
            SourceDocument,
            BudgetLine.source_document_id == SourceDocument.id,
        )
        .filter(_publisher_criterion(publisher_pattern))
        .filter(BudgetLine.publishable.is_(True))
        # A full fiscal year and its interim report can share a start date.
        .order_by(
            FiscalPeriod.start_date.desc(),
            FiscalPeriod.end_date.desc(),
            FiscalPeriod.id.desc(),
        )
        .limit(1)
        .scalar()
    )


def _latest_period_label_for_audit(
    db: Session, publisher_pattern: str
) -> Optional[str]:
    """Latest fiscal-period label present in Audit rows for a given publisher."""
    return (
        db.query(FiscalPeriod.label)
        .join(Audit, Audit.period_id == FiscalPeriod.id)
        .join(SourceDocument, Audit.source_document_id == SourceDocument.id)
        .filter(publishable_audit_criterion())
        .filter(_publisher_criterion(publisher_pattern))
        .order_by(
            FiscalPeriod.start_date.desc(),
            FiscalPeriod.end_date.desc(),
            FiscalPeriod.id.desc(),
        )
        .limit(1)
        .scalar()
    )


def _latest_coverage_for_debt(db: Session, publisher_pattern: str) -> Optional[str]:
    """Latest sourced timeline observation. A loan's issue date is a contract
    date, not the coverage date of the outstanding-debt observation."""
    timeline_year = (
        db.query(func.max(DebtTimeline.year))
        .join(SourceDocument, DebtTimeline.source_document_id == SourceDocument.id)
        .filter(
            _publisher_criterion(publisher_pattern), DebtTimeline.publishable.is_(True)
        )
        .scalar()
    )
    if timeline_year:
        return str(timeline_year)
    return None


def _latest_coverage_for_economic(db: Session, publisher_pattern: str) -> Optional[str]:
    """Latest economic observation — max GDPData.year linked to a publisher's
    source documents; never borrow another publisher's global maximum."""
    year = (
        db.query(func.max(GDPData.year))
        .join(
            SourceDocument,
            GDPData.source_document_id == SourceDocument.id,
        )
        .filter(_publisher_criterion(publisher_pattern), GDPData.publishable.is_(True))
        .scalar()
    )
    return str(year) if year else None


def _covers_through(db: Session, cfg: dict) -> Optional[str]:
    """Dispatch to the right per-domain lookup based on cfg['domain']."""
    domain = cfg["domain"]
    pattern = cfg["publisher_pattern"]
    try:
        if domain == "budget":
            return _latest_period_label_for_budget(db, pattern)
        if domain == "audit":
            return _latest_period_label_for_audit(db, pattern)
        if domain == "debt":
            return _latest_coverage_for_debt(db, pattern)
        if domain == "economic":
            return _latest_coverage_for_economic(db, pattern)
    except Exception as exc:  # pragma: no cover — defensive; never leak DB errors
        logger.warning(
            "covers_through lookup failed for source=%s domain=%s: %s",
            cfg.get("source"),
            domain,
            exc,
        )
    return None


def _publisher_criterion(pattern: str):
    # Publisher codes must match named organisations, not arbitrary substrings
    # ("democratic" and "scraped" both contain CRA).
    if pattern == CONTROLLER_OF_BUDGET:
        return controller_of_budget_criterion(SourceDocument.publisher)
    aliases = {
        "Auditor%General": ("office of the auditor general", "auditor general", "oag"),
        "KNBS|Bureau of Statistics": ("knbs", "kenya national bureau of statistics"),
        "Treasury": (
            "national treasury",
            "the national treasury",
            "kenya national treasury",
            "national treasury kenya",
            "national treasury of kenya",
        ),
        "Central Bank": ("central bank of kenya", "cbk"),
        "CRA|Revenue Allocation": ("cra", "commission on revenue allocation"),
    }
    name = func.lower(func.trim(func.replace(SourceDocument.publisher, "-", " ")))
    return name.in_(aliases.get(pattern, (pattern.lower(),)))


def _accepted_document_ids(db: Session, domain: str):
    """Only rows admitted by the domain's publication gate count as coverage."""
    models = {
        "budget": (BudgetLine,),
        "audit": (Audit,),
        "debt": (Loan, DebtTimeline),
        "economic": (GDPData,),
    }[domain]
    ids = set()
    for model in models:
        criterion = (
            publishable_audit_criterion()
            if model is Audit
            else model.publishable.is_(True)
        )
        ids.update(
            row[0]
            for row in db.query(model.source_document_id)
            .filter(criterion)
            .distinct()
            .all()
            if row[0]
        )
    return ids


def _publication_date_documents(db: Session):
    metadata = SourceDocument.meta
    # A present null claim is invalid. It cannot inherit the legacy bare-date
    # behavior that applies when the publisher receipt key is absent.
    if db.get_bind().dialect.name == "sqlite":
        proof_declared = func.json_type(metadata, "$.publication_date_evidence").is_not(None)
    else:
        proof_declared = metadata.has_key("publication_date_evidence")
    return db.query(
        SourceDocument.id,
        SourceDocument.url,
        metadata["publication_date"].label("publication_date"),
        metadata["publication_date_evidence"].label("publication_date_evidence"),
        metadata["sha256"].label("document_checksum"),
        proof_declared.label("proof_declared"),
        Country.iso_code.label("country_iso"),
    ).outerjoin(Country, Country.id == SourceDocument.country_id)


def _source_publication_date(
    db: Session, publisher_pattern: str, domain: str
) -> Optional[date]:
    """Explicit publisher dates of accepted data, never registration/fetch dates."""
    ids = _accepted_document_ids(db, domain)
    if not ids:
        return None
    documents = (
        _publication_date_documents(db)
        .filter(
            _publisher_criterion(publisher_pattern),
            SourceDocument.id.in_(ids),
            publisher_inventory_criterion(),
        )
        .all()
    )
    return max(_document_publication_days(db, documents).values(), default=None)


@lru_cache(maxsize=1)
def _reviewed_reports() -> tuple:
    """Publication dates read from each publisher, with where each was read."""
    path = Path(__file__).resolve().parents[1] / "data" / "reference" / "source_publication_dates.json"
    return tuple(json.loads(path.read_text(encoding="utf-8"))["reports"])


def _holds_controller_report(db: Session) -> bool:
    """Does the database hold one of the reports that budget-records serves?"""
    return db.query(SourceDocument.id).filter(
        controller_of_budget_criterion(SourceDocument.publisher),
        publisher_inventory_criterion(),
        SourceDocument.url.in_(budget_records.report_urls()),
    ).first() is not None


def _reviewed_publication_date(db: Session, cfg: dict) -> Optional[date]:
    """The publisher's own date for a report this site holds, or None.

    Few stored documents carry a date with a receipt, which left every source
    "unknown" (#934). A reviewed date is used only while the database holds
    that exact report, so a publisher we have nothing from stays unknown.
    """
    held = {
        url for (url,) in db.query(SourceDocument.url).filter(
            _publisher_criterion(cfg["publisher_pattern"]),
            publisher_inventory_criterion(),
            SourceDocument.url.isnot(None),
        )
    }
    days = [
        _publication_day(report["published"])
        for report in _reviewed_reports()
        if report["source"] == cfg["source"] and held.intersection(report["urls"])
    ]
    if cfg["source"] == "COB" and held.intersection(budget_records.report_urls()):
        # Its newest report is served from budget-records, not from the database.
        days.append(_publication_day(budget_records.latest_publication()["published"]))
    return max((day for day in days if day), default=None)


def _publication_day(raw: object) -> Optional[date]:
    # Keep partial, invalid, and future dates out of publication age and ordering.
    if not isinstance(raw, str) or not re.fullmatch(
        r"\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?",
        raw,
    ):
        return None
    try:
        published_at = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        # An offset may put a future instant on yesterday's calendar date.
        # Treat unzoned publication metadata as UTC for this fail-closed check.
        published_utc = (
            published_at.replace(tzinfo=timezone.utc)
            if published_at.tzinfo is None
            else published_at.astimezone(timezone.utc)
        )
    except (ValueError, OverflowError):
        return None
    return published_at.date() if published_utc <= datetime.now(timezone.utc) else None


def _document_publication_days(db: Session, documents, *, wpdm_only=False) -> dict[int, date]:
    days, pending = {}, []
    for doc in documents:
        day = _publication_day(doc.publication_date)
        if day is None:
            continue
        if not doc.proof_declared:
            # Preserve the legacy asserted-date contract for existing sources.
            if doc.url != WPDM_ANNUAL_URL:
                days[doc.id] = day
            continue
        proof = doc.publication_date_evidence
        if (
            type(proof) is not dict or type(proof.get("extraction_id")) is not int
            or type(proof.get("version")) is not int or proof["version"] != 1
            or proof.get("publication_date") != day.isoformat()
            or not isinstance(proof.get("digest"), str) or not re.fullmatch("[0-9a-f]{64}", proof["digest"])
            or proof["digest"] != doc.document_checksum or proof.get("request_url") != doc.url
            or not isinstance(proof.get("locator"), dict) or not safe_source_url(doc.url)
        ):
            continue
        pending.append((doc, day, proof))
    if not pending:
        return days
    extractions = {
        item.id: item for item in db.query(
            Extraction.id,
            Extraction.source_document_id,
            Extraction.page_number,
            Extraction.extractor,
            Extraction.extracted_json["response_receipt"].label("publication_receipt"),
        ).filter(Extraction.id.in_({proof["extraction_id"] for _, _, proof in pending}))
    }
    for doc, day, proof in pending:
        extraction = extractions.get(proof["extraction_id"])
        if wpdm_only and (extraction is None or extraction.extractor != WPDM_EXTRACTOR):
            continue
        if _matches_publication_receipt(doc, day, proof, extraction):
            days[doc.id] = day
    return days


def _matches_publication_receipt(doc, day, proof, extraction) -> bool:
    if doc.url == WPDM_ANNUAL_URL:
        if (doc.country_iso != "KEN" or not reviewed_wpdm_artifact(doc.url, proof.get("digest"))
                or extraction is None or extraction.source_document_id != doc.id):
            return False
        if extraction.extractor == WPDM_EXTRACTOR:
            return extraction.page_number is None and matches_wpdm_receipt(proof, extraction.publication_receipt)

    url = urlsplit(doc.url)
    page = proof["locator"].get("page")
    if (
        url.scheme != "https" or url.hostname not in ("cob.go.ke", "www.cob.go.ke")
        or url.port not in (None, 443)
        or type(page) is not int or page not in (1, 2, 3)
        or not proof["locator"].get("text_span")
        or extraction is None or extraction.source_document_id != doc.id or extraction.page_number != page
        or extraction.extractor != PDF_EXTRACTOR
    ):
        return False
    receipt = extraction.publication_receipt
    if not isinstance(receipt, dict):
        return False
    byte_check = receipt.get("byte_check")
    acquired_day = _publication_day(receipt.get("acquired_at"))
    observation = {key: value for key, value in proof.items() if key != "extraction_id"}
    return (
        receipt.get("parser_version") == extraction.extractor
        and receipt.get("source_kind") == "pdf"
        and type(receipt.get("status")) is int and receipt["status"] == 200
        and str(receipt.get("content_type", "")).split(";")[0].strip().lower() == "application/pdf"
        and receipt.get("request_url") == receipt.get("response_url") == doc.url
        and receipt.get("digest") == proof["digest"] and receipt.get("observations") == [observation]
        and isinstance(byte_check, dict) and byte_check.get("status") == "matched"
        and byte_check.get("sha256") == proof["digest"] and bool(receipt.get("storage_key"))
        and acquired_day is not None and day <= acquired_day
    )


def _latest_accepted_edition(
    db: Session, cfg: dict, period: Optional[str]
) -> Optional[AcceptedEdition]:
    """Resolve a single recorded document behind the latest accepted coverage."""
    if period is None:
        return None

    domain = cfg["domain"]
    model = {
        "budget": BudgetLine,
        "audit": Audit,
        "debt": DebtTimeline,
        "economic": GDPData,
    }[domain]
    linked = db.query(model.source_document_id)
    if domain in ("budget", "audit"):
        linked = linked.join(FiscalPeriod, model.period_id == FiscalPeriod.id).filter(
            FiscalPeriod.label == period
        )
    else:
        linked = linked.filter(model.year == int(period))
    accepted = (
        publishable_audit_criterion()
        if domain == "audit"
        else model.publishable.is_(True)
    )
    fallback_key = "national_debt_title_is_display_fallback"
    metadata = SourceDocument.meta
    if db.get_bind().dialect.name == "sqlite":
        # SQLite projects a JSON boolean as 1 or 0. Check its JSON type
        # to distinguish true from the number 1 or the string "true".
        display_fallback = func.json_type(metadata, f"$.{fallback_key}") == "true"
    else:
        display_fallback = metadata[fallback_key] == literal(True, type_=JSONB)
    documents = (
        _publication_date_documents(db).add_columns(
            SourceDocument.title,
            display_fallback.label("display_fallback"),
        )
        .filter(
            SourceDocument.id.in_(linked.filter(accepted).statement),
            _publisher_criterion(cfg["publisher_pattern"]),
            publisher_inventory_criterion(),
        )
        .all()
    )
    if not documents:
        return None
    if len(documents) > 1:
        # A newer check or newer registration cannot break an edition tie.
        publication_days = _document_publication_days(db, documents)
        days = [publication_days.get(doc.id) for doc in documents]
        if None in days:
            return None
        newest = max(days)
        if days.count(newest) != 1:
            return None
        doc = documents[days.index(newest)]
    else:
        doc = documents[0]

    if (
        not doc.title.strip()
        or doc.display_fallback is True
        or not safe_source_url(doc.url)
    ):
        return None
    # A homepage, publisher listing, or rolling API cannot identify an edition.
    if not urlsplit(doc.url).path.lower().endswith((".pdf", ".xls", ".xlsx", ".csv")):
        if not (cfg["source"] == "COB" and domain == "budget" and doc.url == WPDM_ANNUAL_URL
                and doc.id in _document_publication_days(db, [doc], wpdm_only=True)):
            return None
    return AcceptedEdition(
        source_document_id=doc.id,
        title=doc.title.strip(),
        url=doc.url,
        coverage_period=period,
    )


@router.get("/freshness", response_model=FreshnessResponse)
@cached(ttl=120, key_prefix="data_freshness")
def get_data_freshness(db: Session = Depends(get_db)):
    """Return freshness information for each data source."""

    results: List[SourceFreshness] = []

    for cfg in SOURCE_CONFIG:
        last_checked_date: Optional[date] = None
        last_updated_date: Optional[date] = None
        covers_through: Optional[str] = None
        edition: Optional[AcceptedEdition] = None

        if DATABASE_AVAILABLE and db is not None:
            # Successful source-specific transport is distinct from registration,
            # domain-level jobs (which may concern another publisher), and acceptance.
            checked = (
                db.query(func.max(SourceDocument.last_verified_at))
                .filter(
                    _publisher_criterion(cfg["publisher_pattern"]),
                    downloaded_document_criterion(),
                )
                .scalar()
            )
            if checked:
                last_checked_date = (
                    checked.date() if isinstance(checked, datetime) else checked
                )
            last_updated_date = _source_publication_date(
                db, cfg["publisher_pattern"], cfg["domain"]
            )

            last_updated_date = max(
                (day for day in (last_updated_date, _reviewed_publication_date(db, cfg)) if day),
                default=None,
            )

            # Derived coverage (stays truthful as the DB grows).
            covers_through = _covers_through(db, cfg)
            edition = _latest_accepted_edition(db, cfg, covers_through)
            # The Controller of Budget's newest figures are served from budget-records,
            # not from the database, so the day they stop is read there (#934).
            if cfg["source"] == "COB" and covers_through is None and _holds_controller_report(db):
                covers_through = budget_records.latest_publication()["covers_to"]
            # The Treasury headline is registered separately from the yearly timeline.
            # Its closing date establishes coverage. Publication requires its own date.
            if cfg["source"] == "Treasury" and covers_through is None:
                from services.treasury_national_debt import latest_treasury_stock_edition

                treasury = latest_treasury_stock_edition(db)
                if treasury is not None:
                    stock, document_id = treasury
                    covers_through = stock["as_of"]
                    edition = AcceptedEdition(
                        source_document_id=document_id,
                        title=stock["source"]["title"],
                        url=stock["source"]["url"],
                        coverage_period=covers_through,
                    )

        results.append(
            SourceFreshness(
                source=cfg["source"],
                label=cfg["label"],
                last_updated=(
                    last_updated_date.isoformat() if last_updated_date else None
                ),
                last_checked=(
                    last_checked_date.isoformat() if last_checked_date else None
                ),
                covers_through=covers_through,
                latest_accepted_edition=edition,
                update_frequency=cfg["update_frequency"],
                status=_freshness_status(
                    last_updated_date,
                    cfg["update_frequency"],
                    verified_instant=last_updated_date is not None,
                ),
            )
        )

    return FreshnessResponse(sources=results)
