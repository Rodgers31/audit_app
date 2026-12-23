"""Count fully read, reviewed OAG editions for the published findings series."""

from collections import defaultdict
from dataclasses import dataclass
import re

from pydantic import BaseModel, Field
from sqlalchemy import and_, case, distinct, func, or_, select
from sqlalchemy.orm import Session

from models import Audit, Country, DocumentStatus, DocumentType, Extraction, SourceDocument
from seeding.domains.audits.observation import accepted_editions
from seeding.domains.audits.scope import AuditSourceScopeError
from seeding.extractors.oag_blue_book import extraction_is_current
from seeding.pdf_artifact import ARTIFACT_KEY, BINDING_KEY, artifact_matches_document
from seeding.source_cache import SourceCacheRefused, reviewed_sources
from services.audit_citations import report_page_url
from services.audit_report_links import finding_report
from services.publication_gate import publishable_audit_criterion


class AuditReportEdition(BaseModel):
    title: str
    url: str
    sha256: str
    fiscal_year: str
    #: ``url`` identifies the edition and is no longer an address that works.
    #: This one opens the report, or our page saying it isn't online.
    open_url: str | None = None
    #: Why the publisher's own file can't be opened. None when it can.
    url_absent_reason: str | None = None


class AuditReportCoverage(BaseModel):
    reports_read: int | None = None
    basis: str | None = None
    reason: str | None = None
    reports: list[AuditReportEdition] = Field(default_factory=list)


@dataclass(frozen=True)
class ReviewedReport:
    url: str
    sha256: str
    md5: str
    fiscal_year: str
    kind: str
    pages: int | None

    @property
    def audit_year(self) -> int:
        return int(self.fiscal_year.split("/")[1])

    @property
    def extractor(self) -> str:
        return "oag_county_volume" if self.pages is not None else "oag_blue_book"


def reviewed_inventory() -> dict[int, list[ReviewedReport]]:
    county_volumes = accepted_editions()
    inventory = defaultdict(list)
    for url, edition in reviewed_sources("reviewed").items():
        county = county_volumes.get(url)
        if county:
            report = ReviewedReport(
                url, edition["sha256"], edition["md5"], county["fiscal_year"],
                county["institution"], county["pages"],
            )
        else:
            # The legacy authority pins three URLs without structured periods.
            filename = url.rsplit("/", 1)[1]
            periods = re.findall(r"(?<!\d)(20\d{2})-(20\d{2})(?!\d)", filename)
            if len(periods) != 1 or int(periods[0][0]) + 1 != int(periods[0][1]):
                raise AuditSourceScopeError("Unrecognized reviewed legacy report period")
            kind = next((kind for marker, kind in (
                ("NATIONAL-GOVERNMENT-", "national"),
                ("COUNTY-EXECUTIVES", "executives"),
                ("COUNTY-ASSEMBLIES", "assemblies"),
            ) if marker in filename), None)
            if kind is None:
                raise AuditSourceScopeError("Unrecognized reviewed legacy report identity")
            report = ReviewedReport(url, edition["sha256"], edition["md5"], "/".join(periods[0]), kind, None)
        inventory[report.audit_year].append(report)
    return inventory


def _completed_read(document: SourceDocument, report: ReviewedReport) -> int | None:
    """Accept the published edition's durable parser receipt, including explicit zero."""
    meta = document.meta
    if (
        document.doc_type != DocumentType.AUDIT
        or document.status != DocumentStatus.AVAILABLE
        or document.publisher != "Office of the Auditor-General"
        or document.md5 != report.md5
        or not isinstance(meta, dict)
        or meta.get("extracted_md5") != report.md5
        or meta.get("dataset_id") != (
            "oag_national_audits" if report.kind == "national" else "oag_county_audits"
        )
    ):
        return None
    if ARTIFACT_KEY in meta:
        artifact = meta[ARTIFACT_KEY]
        if not artifact_matches_document(artifact, document) or artifact["sha256"] != report.sha256:
            return None

    stats = meta.get("extraction_stats")
    attempt = meta.get("last_extraction_attempt")
    has_completed_attempt = isinstance(attempt, dict) and attempt.get("status") == "complete"
    if (
        ("last_extraction_attempt" in meta and not has_completed_attempt)
        or not isinstance(stats, dict)
        or stats.get("fiscal_year") != report.fiscal_year
        or ("partial" in stats and stats["partial"] is not False)
        or type(stats.get("findings")) is not int
        or stats["findings"] < 0
        or not stats["findings"] and not has_completed_attempt
        or type(stats.get("rejected_cid")) is not int
        or stats["rejected_cid"] != 0
    ):
        return None
    if report.pages is not None:
        discovery = meta.get("oag_discovery")
        if (
            not isinstance(discovery, dict)
            or discovery.get("fiscal_year") != report.fiscal_year
            or discovery.get("kind") != report.kind
            or discovery.get("listed_at") != f"https://www.oagkenya.go.ke/{report.fiscal_year.replace('/', '-')}-county-government-audit-reports/"
            or stats.get("extractor") != report.extractor
            or stats.get("volume_kind") != report.kind
            or stats.get("pages") != report.pages
            or stats.get("contents_entries") != 47
            or stats.get("chapters_attributed") != 47
            or stats.get("partial") is not False
            or any(stats.get(key) != [] for key in ("refused", "missing_counties", "unreadable_chapter_pages"))
        ):
            return None
    elif not has_completed_attempt:
        return None
    elif report.kind == "national":
        if not extraction_is_current(document):
            return None
    elif (
        type(meta.get("extractor_version")) is not int or meta["extractor_version"] < 3
        or stats.get("votes_seen") != 47
    ):
        # FY2020/21's separately reviewed legacy replay stamped version 3.
        return None
    return stats["findings"]


def audit_report_coverage(
    db: Session, findings_per_year: dict[str, int], *, filtered: bool,
) -> dict[str, AuditReportCoverage]:
    if filtered:
        return {y: AuditReportCoverage(reason="filtered_findings_scope") for y in findings_per_year}
    try:
        inventory = reviewed_inventory()
    except (OSError, AuditSourceScopeError, SourceCacheRefused):
        return {y: AuditReportCoverage(reason="reviewed_inventory_unavailable") for y in findings_per_year}

    expected_urls = {report.url for reports in inventory.values() for report in reports}
    documents = defaultdict(list)
    for doc, country in db.execute(
        select(SourceDocument, Country.iso_code)
        .join(Country, SourceDocument.country_id == Country.id)
        .where(SourceDocument.url.in_(expected_urls))
    ):
        documents[doc.url].append((doc, country))

    if not documents:
        return {y: AuditReportCoverage(reason="report_read_unconfirmed") for y in findings_per_year}

    payload = Extraction.extracted_json
    extraction_year = payload["fiscal_year"].as_string()
    extraction_kind = payload["volume_kind"].as_string()
    binding_present = (
        payload.has_key(BINDING_KEY)
        if db.get_bind().dialect.name == "postgresql"
        else func.json_type(payload, "$." + BINDING_KEY).isnot(None)
    )
    binding_sha = case((
        binding_present, func.coalesce(payload[BINDING_KEY]["artifact"]["sha256"].as_string(), ""),
    ))
    extractor_names = ("oag_county_volume", "oag_blue_book", "oag_county_audit")
    document_ids = [doc.id for rows in documents.values() for doc, _ in rows]
    extracted = defaultdict(list)
    extraction_identity = (Extraction.source_document_id, Extraction.extractor, extraction_year, extraction_kind, binding_sha)
    for source_id, extractor, fy, kind, sha, count in db.execute(
        select(*extraction_identity, func.count())
        .where(
            Extraction.source_document_id.in_(document_ids),
            Extraction.extractor.in_(extractor_names),
        )
        .group_by(*extraction_identity)
    ):
        extracted[source_id].append((extractor, fy, kind, sha, count))

    # Reconcile adopted rows and the chart's publication scope independently.
    # Withheld findings still prove adoption when the precise extraction matches.
    adopted = defaultdict(list)
    published = defaultdict(dict)
    for year, source_id, extractor, fy, count, matched, public_count in db.execute(
        select(
            Audit.audit_year, Audit.source_document_id, Extraction.extractor, extraction_year,
            func.count(Audit.id), func.count(distinct(Extraction.id)),
            func.count(case((publishable_audit_criterion(), Audit.id))),
        ).outerjoin(Extraction, and_(
            Audit.extraction_id == Extraction.id,
            Audit.source_document_id == Extraction.source_document_id,
        )).where(
            or_(Audit.audit_year.in_(inventory), Audit.source_document_id.in_(document_ids)),
        ).group_by(Audit.audit_year, Audit.source_document_id, Extraction.extractor, extraction_year)
    ):
        adopted[source_id].append((year, extractor, fy, count, matched))
        if public_count:
            published[year][source_id] = published[year].get(source_id, 0) + public_count

    result = {year: AuditReportCoverage(reason="reviewed_inventory_unavailable") for year in findings_per_year}
    for year, expected in inventory.items():
        key = str(year)
        receipts = []
        sources = set()
        if len({r.kind for r in expected}) != len(expected) or len({r.sha256 for r in expected}) != len(expected):
            if key in result:
                result[key] = AuditReportCoverage(reason="duplicate_report_identity")
            continue
        for report in expected:
            registrations = documents[report.url]
            if len(registrations) != 1:
                break
            doc, country = registrations[0]
            if country != "KEN":
                break
            count = _completed_read(doc, report)
            stored_extractions = extracted[doc.id]
            stored_audits = adopted[doc.id]
            if (
                count is None or sum(n for _, _, _, _, n in stored_extractions) != count
                or sum(n for _, _, _, n, _ in stored_audits) != count
                or any(
                    (audit_year, ext, fy) != (year, report.extractor, report.fiscal_year) or n != matched
                    for audit_year, ext, fy, n, matched in stored_audits
                )
                or any(
                    ext != report.extractor or fy != report.fiscal_year
                    or (report.pages is not None and kind != report.kind)
                    or sha not in (None, report.sha256)
                    for ext, fy, kind, sha, _ in stored_extractions
                )
            ):
                break
            sources.add(doc.id)
            receipts.append(AuditReportEdition(
                title=doc.title, url=report.url, fiscal_year=report.fiscal_year, sha256=report.sha256,
                open_url=report_page_url(report.url, None),
                url_absent_reason=(finding_report(report.url, None) or {}).get("url_absent_reason"),
            ))
        if len(receipts) != len(expected):
            if key in result:
                result[key] = AuditReportCoverage(reason="report_read_unconfirmed")
            continue

        year_rows = published[year]
        if (
            sum(year_rows.values()) != findings_per_year.get(key, 0)
            or not sources.issuperset(year_rows)
        ):
            result[key] = AuditReportCoverage(reason="finding_scope_mismatch")
            continue
        result[key] = AuditReportCoverage(
            reports_read=len(receipts), basis="reviewed_oag_report_editions", reports=receipts,
        )
    return result
