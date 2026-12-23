"""What the audit half of a county's money score goes by.

The auditor's own verdict on the county executive, for the newest audited year.
``county_audit_signals`` describes the findings themselves. Its status names say
how serious those are, and no opinion is inferred from them.
"""
import re
from collections import defaultdict
from datetime import date
from urllib.parse import urlsplit

from sqlalchemy import case, func

from models import Audit, Extraction, FiscalPeriod, SourceDocument
from types import SimpleNamespace
from services.audit_accounts import newest_county_verdict, reports
from services.audit_citations import (
    audited_institution,
    extraction_json_type,
    report_page_url,
    string_extraction_payloads,
)
from services.audit_derived import is_unmodified_label, modified_opinion_from_heading
from services.publication_gate import (
    annual_fiscal_year as fiscal_year,
    publishable_audit_criterion,
)


def county_audit_signals(db, entity_ids, *, display_grade):
    """Batch metadata only; latest valid executive FY, worst severity in that FY.

    A latest-period scope/period conflict withholds that period, without
    falling back. Unknown periods are counted explicitly. Multiple documents
    of the same executive/FY contribute findings to the maximum severity;
    distinct citations are counted and sampled, so ties need no ingestion/ID priority.
    """
    if not entity_ids:
        return {}
    # Rank only narrow identity columns. Ranking the complete evidence rows
    # carries provenance through a wide sort and can spill to disk.
    carriers = (
        db.query(
            Audit.id.label("audit_id"),
            func.row_number().over(
                partition_by=Audit.source_document_id,
                order_by=Audit.id,
            ).label("document_row"),
        )
        .filter(Audit.entity_id.in_(entity_ids), publishable_audit_criterion())
        .subquery()
    )
    rows = (
        db.query(
            Audit.extraction_id,
            extraction_json_type(
                Extraction.extracted_json, db.get_bind().dialect.name
            ).label("extraction_payload_type"),
            Audit.entity_id,
            Audit.severity,
            Audit.provenance,
            Audit.audit_opinion,
            Audit.publishable,
            Audit.quarantine_reason,
            Audit.source_document_id,
            Audit.page_ref,
            FiscalPeriod.label,
            FiscalPeriod.start_date,
            FiscalPeriod.end_date,
            SourceDocument.url,
            Extraction.source_document_id.label("extraction_source_document_id"),
            # Keep document/audit evidence in one statement snapshot, but
            # transfer shared metadata once instead of once per finding.
            case(
                (carriers.c.document_row == 1, SourceDocument.meta),
                else_=None,
            ).label("meta"),
            Extraction.extracted_json["entity_name"].as_string().label("entity_name"),
            Extraction.extracted_json["auditee"].as_string().label("auditee"),
            Extraction.extracted_json["volume_kind"].as_string().label("volume_kind"),
            Extraction.extracted_json["fiscal_year"].as_string().label("fiscal_year"),
            Extraction.extracted_json["opinion"].as_string().label("extracted_opinion"),
            Extraction.extracted_json["heading"].as_string().label("extracted_heading"),
        )
        .join(carriers, carriers.c.audit_id == Audit.id)
        .outerjoin(FiscalPeriod, Audit.period_id == FiscalPeriod.id)
        .join(SourceDocument, Audit.source_document_id == SourceDocument.id)
        .outerjoin(Extraction, Audit.extraction_id == Extraction.id)
        .all()
    )
    serialized = string_extraction_payloads(db, rows)
    document_metadata = {
        row.source_document_id: row.meta for row in rows if row.meta is not None
    }
    hydrated = []
    for row in rows:
        fields = dict(row._mapping)
        fields["meta"] = document_metadata.get(row.source_document_id)
        if row.extraction_id in serialized:
            fields.update({
                key: serialized[row.extraction_id].get(key)
                for key in ("entity_name", "auditee", "volume_kind", "fiscal_year")
            })
            fields["extracted_opinion"] = serialized[row.extraction_id].get("opinion")
            fields["extracted_heading"] = serialized[row.extraction_id].get("heading")
        hydrated.append(SimpleNamespace(**fields))
    rows = hydrated
    from models import Entity

    names = dict(
        db.query(Entity.id, Entity.canonical_name).filter(Entity.id.in_(entity_ids))
    )
    grouped = defaultdict(list)
    for row in rows:
        if display_grade(row):
            grouped[row.entity_id].append(row)
    return {eid: select_audit_signal(grouped[eid], names[eid]) for eid in entity_ids}


#: The score's word for each of the auditor's verdicts.
_VERDICT_STATUS = {
    "clean": "clean",
    "parts": "qualified",
    "wrong": "adverse",
    "unjudged": "disclaimer",
}


def scored_audit(signal, county_name):
    """The verdict to score, with its year and report.

    It used to be read from the most serious finding, so Makueni lost points
    although its accounts were the only clean ones. A county missing from the
    newest list still goes by its findings.
    """
    verdict = newest_county_verdict(county_name)
    if verdict is None:
        return {
            "status": signal["status"],
            "measurement_basis": signal["measurement_basis"],
            "source_period": signal["source_period"],
            "source_url": signal["source_url"],
            "absent_reason": signal["absent_reason"],
        }
    report = next((r for r in reports() if r["sha256"] == verdict["report"]["sha256"]), None)
    return {
        "status": _VERDICT_STATUS[verdict["verdict"]],
        "measurement_basis": "auditor_verdict",
        "source_period": f"FY{verdict['year']}",
        "source_url": report_page_url(report["url"], verdict["page"]) if report else None,
        "absent_reason": None,
    }


def _opinion_code(label):
    if not isinstance(label, str):
        return None
    label = " ".join(label.casefold().split())
    if is_unmodified_label(label) or label in ("unmodified", "unqualified"):
        return "clean"
    basis = modified_opinion_from_heading(label)
    if basis:
        return basis.casefold()
    return {
        "qualified": "qualified",
        "qualified opinion": "qualified",
        "adverse": "adverse",
        "adverse opinion": "adverse",
        "disclaimer": "disclaimer",
        "disclaimer of opinion": "disclaimer",
    }.get(label)


def _readable(url):
    """The address that opens the report. The stored one may be dead, and still names it."""
    return report_page_url(url, None) or url


def _published_executive_opinion(rows, period):
    """Require a single explicit opinion in the cited executive report material."""
    by_opinion = defaultdict(set)
    for row, _, _ in rows:
        if (getattr(row, "publishable", None) is not True
                or getattr(row, "quarantine_reason", None)
                or row.extraction_source_document_id != row.source_document_id):
            continue
        parsed_url = urlsplit(row.url or "")
        if not (parsed_url.scheme == "https"
                and parsed_url.hostname in ("oagkenya.go.ke", "www.oagkenya.go.ke")
                and parsed_url.netloc == parsed_url.hostname
                and parsed_url.path.casefold().endswith(".pdf")):
            continue
        stored = _opinion_code(row.audit_opinion)
        extracted = _opinion_code(row.extracted_opinion)
        heading = modified_opinion_from_heading(row.extracted_heading)
        direct_opinions = {code for code in (extracted, heading.casefold() if heading else None) if code}
        if len(direct_opinions) > 1 or (stored and direct_opinions and stored not in direct_opinions):
            return None
        for code in direct_opinions:
            by_opinion[code].add(row.url)
    if len(by_opinion) != 1:
        return None
    code, urls = next(iter(by_opinion.items()))
    return {"code": code, "fiscal_period": period, "sources": sorted(map(_readable, urls))}


def select_audit_signal(rows, county_name):
    periods = defaultdict(list)
    excluded = defaultdict(int)
    for r in rows:
        payload = {
            k: getattr(r, k, None) for k in ("entity_name", "auditee", "volume_kind")
        }
        institution = audited_institution(
            payload, county_name=county_name, document_meta=r.meta
        )
        if institution and re.search(r"\bassembly\b", institution, re.I):
            excluded["county_assembly_excluded"] += 1
            continue
        fy = fiscal_year(r.label)
        if not fy:
            excluded["missing_or_ambiguous_audit_period"] += 1
            continue
        if (
            not r.start_date
            or not r.end_date
            or (
                r.start_date.date() != date(fy[0], 7, 1)
                or r.end_date.date() != date(fy[1], 6, 30)
            )
        ):
            periods[fy].append((r, "missing_or_ambiguous_audit_period", institution))
            continue
        entries = r.provenance if isinstance(r.provenance, list) else [r.provenance]
        meta = r.meta if isinstance(r.meta, dict) else {}
        stats = meta.get("extraction_stats")
        stats = stats if isinstance(stats, dict) else {}
        declared = [
            r.fiscal_year,
            stats.get("fiscal_year"),
            meta.get("fiscal_year"),
            meta.get("period_label"),
        ]
        declared += [
            e.get("fiscal_year") or e.get("period_label")
            for e in entries
            if isinstance(e, dict)
        ]
        conflict = any(v is not None and fiscal_year(v) != fy for v in declared)
        if conflict:
            periods[fy].append((r, "conflicting_audit_period", institution))
        elif not institution:
            periods[fy].append((r, "missing_or_conflicting_audit_institution", None))
        elif re.search(r"\bassembly\b", institution, re.I):
            excluded["county_assembly_excluded"] += 1
        else:
            periods[fy].append((r, None, institution))
    result = {
        "status": "pending",
        "severity": None,
        "source_period": None,
        "period_end": None,
        "source_url": None,
        "sources": [],
        "source_count": 0,
        "sources_truncated": False,
        "institution": None,
        "measurement_basis": "finding_severity",
        "official_opinion": False,
        "published_executive_opinion": None,
        "selection_policy": "latest_executive_fiscal_year_maximum_severity",
        "excluded": dict(sorted(excluded.items())),
        "absent_reason": "no_publishable_audit_signal",
    }
    if not periods:
        if excluded.get("missing_or_ambiguous_audit_period"):
            result["absent_reason"] = "missing_or_ambiguous_audit_period"
        return result
    fy = max(periods)
    chosen = periods[fy]
    result["source_period"] = f"FY{fy[0]:04d}/{fy[1] % 100:02d}"
    sources = {(r.source_document_id, r.url, r.page_ref) for r, _, _ in chosen}
    urls = {url for _, url, _ in sources}
    result.update(
        source_url=_readable(next(iter(urls))) if len(urls) == 1 else None,
        sources=[
            {"source_document_id": sid, "url": _readable(url), "page_ref": page}
            for sid, url, page in sorted(
                sources, key=lambda item: tuple(str(v or "") for v in item)
            )[:20]
        ],
        source_count=len(sources),
        sources_truncated=len(sources) > 20,
    )
    reasons = sorted({reason for _, reason, _ in chosen if reason})
    if reasons:
        result["absent_reason"] = reasons[0]
        return result
    result["published_executive_opinion"] = _published_executive_opinion(chosen, result["source_period"])
    ranks = {"info": 0, "warning": 1, "critical": 2}
    severities = {getattr(r.severity, "value", r.severity) for r, _, _ in chosen}
    if not severities or not severities <= ranks.keys():
        result["absent_reason"] = "unknown_audit_severity"
        return result
    severity = max(severities, key=ranks.get)
    result["period_end"] = date(fy[1], 6, 30).isoformat()
    result.update(
        status={"info": "clean", "warning": "qualified", "critical": "adverse"}[
            severity
        ],
        severity=severity,
        institution=f"County Executive of {county_name.removesuffix(' County')}",
        absent_reason=None,
    )
    return result
