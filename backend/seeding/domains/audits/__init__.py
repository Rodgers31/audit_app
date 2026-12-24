"""Audit findings seeding domain — registry-driven Layers 2→3→4.

The old path here discovered OAG PDFs, regex-scraped "findings" out of
concatenated page text in one pass, and persisted them with no page
numbers, no extractions rows and no md5 — which is how a report's cover
page (89.6% unmapped glyphs) became audit row 902. That path is gone.

The current flow, per dataset in the Layer-1 source registry:

1. **Fetch (L2)** — ``fetch_documents.fetch_document`` downloads the PDF,
   records md5/content_type/http_status/file_path/last_verified_at, and
   only then marks the document AVAILABLE.
2. **Extract (L3)** — the dataset's registered parser writes one
   ``extractions`` row per finding with its page number. No parser
   registered → the dataset is fetched and registered, never guessed at.
3. **Load (L4)** — ``loader.load_blue_book_extractions`` turns extractions
   into ``audits`` rows carrying ``extraction_id``/``page_ref``/
   ``source_hash``/``confidence_score``/``basis``, then lets
   ``services/publication_gate.py`` write the ``publishable`` verdict.

Discovery, per dataset:

* Both read the Auditor-General's new website once (``seeding/oag_discovery.py``)
  and match a report by its fingerprint, never its title.
* **County** (``oag_county_audits``): a volume for a new year is registered in
  ``source_documents`` before anything is downloaded. The combined volumes
  (executives, assemblies) are then processed newest fiscal year first, inside
  a start budget, with a commit after each so the next run resumes where this
  one stopped.
* **National** (``oag_national_audits``): the reports already registered. One
  we don't hold is named in the job record and the log, not read in.

The addresses our volumes were registered under are gone for good. Their bytes
come from a copy whose fingerprint we check every night
(``seeding/held_reports.py``). No checked copy means an error, as before.

Nothing here invents a URL.
"""

from __future__ import annotations

import logging
from copy import deepcopy
import time
from datetime import datetime, timezone
from typing import Dict, List, Optional

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ... import freshness
from ...config import SeedingSettings
from ...http_client import create_http_client
from ...registries import register_domain
from ...source_registry import SOURCE_REGISTRY, SourceDataset
from ...types import DomainRunContext, DomainRunResult
from . import fetcher  # retained for its FY-derivation helpers + tests
from .transport import OfficialSiteClient

logger = logging.getLogger("seeding.audits")

# Never-fetched national documents attempted per run — bounds nightly wall-clock.
_MAX_NEW_DOCUMENTS_PER_RUN = 3


def _extracted_something(ext_stats: dict) -> bool:
    """Did the parser write or change rows, rather than skip a current document?

    Fails towards committing: stats that do not say "skipped" are treated as
    work, because an unneeded commit costs a round trip and a missed one costs
    the night's re-extraction.
    """
    if not ext_stats:
        return False
    if ext_stats.get("skipped_unchanged") or ext_stats.get("reason") in (
        "already_extracted",
        "already_extracted_by_delegate",
    ):
        return False
    return True


def _known_document_urls(session: Session, dataset: SourceDataset) -> List[str]:
    """URLs already registered in source_documents for this dataset."""
    from models import SourceDocument

    rows = session.execute(
        select(SourceDocument.url).where(
            SourceDocument.url.isnot(None),
            # A report on the new site is served at /audit-reports/<name>/view.
            or_(SourceDocument.url.ilike("%.pdf"),
                SourceDocument.url.like("%/audit-reports/%/view")),
            SourceDocument.publisher.ilike("%auditor%general%"),
        )
    ).all()
    urls = []
    for (url,) in rows:
        low = (url or "").lower()
        if all(kw in low for kw in dataset.match_keywords):
            urls.append(url)
    # A bounded queue must keep the same retry order across runs. SQL row
    # order without ORDER BY is not stable, especially after registrations.
    return sorted(set(urls))


def _registered_volumes(session: Session) -> Dict[str, dict]:
    """``{url: discovery facts}`` for combined county volumes registered by
    an earlier run.

    Lets a night on which OAG's listing is unreachable still resume the
    backlog it already knows about, instead of processing nothing.
    """
    from models import SourceDocument

    from ...oag_discovery import VOLUME_KINDS

    out: Dict[str, dict] = {}
    rows = session.execute(
        select(SourceDocument.url, SourceDocument.meta).where(
            SourceDocument.url.isnot(None),
            SourceDocument.publisher.ilike("%auditor%general%"),
        )
    ).all()
    for url, meta in rows:
        facts = (meta or {}).get("oag_discovery") or {}
        if facts.get("kind") in VOLUME_KINDS and facts.get("fiscal_year"):
            out[url] = facts
    return out


def _oldest_attempt_first(session: Session, candidates: List[tuple[str, str]]) -> List[tuple[str, str]]:
    """Share retry slots across national and older county reports."""
    from models import SourceDocument

    urls = [url for _, url in candidates]
    rows = session.execute(
        select(SourceDocument.url, SourceDocument.meta).where(
            SourceDocument.url.in_(urls)
        )
    ).all() if urls else []
    attempted_at = {}
    for url, meta in rows:
        facts = meta if isinstance(meta, dict) else {}
        attempt = facts.get("last_extraction_attempt")
        value = facts.get("last_audit_schedule_attempt_at")
        if not isinstance(value, str):
            value = attempt.get("attempted_at") if isinstance(attempt, dict) else None
        attempted_at[url] = value if isinstance(value, str) else ""
    return sorted(
        candidates,
        key=lambda item: (
            attempted_at.get(item[1], ""),
            0 if item[0] == "oag_national_audits" else 1,
            item[1],
        ),
    )


def _record_scheduled_attempt(session: Session, doc) -> None:
    """Persist a retry turn before a slow fetch or extraction can time out."""
    if doc.meta is not None and not isinstance(doc.meta, dict):
        raise ValueError(f"document {doc.id}: malformed metadata; retry not scheduled")
    doc.meta = {
        **(doc.meta or {}),
        "last_audit_schedule_attempt_at": datetime.now(timezone.utc).isoformat(),
    }
    session.commit()


def register_discovered_documents(
    session: Session,
    *,
    country_id: int,
    dataset: SourceDataset,
    discovery,
    source_manifest=None,
) -> Dict[str, int]:
    """Record every discovered county document in ``source_documents``.

    Registered BEFORE anything is downloaded, so each is citable by URL
    whether or not it is ever extracted. A new row is ``FAILED`` with no
    ``http_status`` until bytes land, the convention ``fetch_document`` already
    uses ("AVAILABLE is earned"). ``metadata.registration`` says it was
    discovered and not fetched, so the two are never confused with a real
    fetch failure. The per-county FY2021/22 reports are registered but not
    extracted. That year's combined volumes carry the same text, and
    extracting both would publish every finding twice.
    """
    from ...oag_discovery import document_name
    from models import DocumentStatus, DocumentType, SourceDocument

    from .scope import parse_manifest, verify_registered, AuditSourceScopeError

    entries = parse_manifest(source_manifest)
    if entries is not None:
        if dataset != SOURCE_REGISTRY["oag_county_audits"]:
            raise AuditSourceScopeError(
                "registration requires the county audits dataset"
            )
        allowed = {e["source_url"] for e in entries}
        offered = [d.url for d in discovery.documents]
        if len(offered) != len(set(offered)) or set(offered) != allowed:
            raise AuditSourceScopeError(
                "registration offered an unlisted or duplicate source"
            )
        expected = {e["source_url"]: e for e in entries}
        if any(
            d.fiscal_year != expected[d.url]["fiscal_year"]
            or d.kind != expected[d.url]["institution"]
            or d.listed_at != expected[d.url]["listed_at"]
            for d in discovery.documents
        ):
            raise AuditSourceScopeError("registration offered a different edition")
        verify_registered(
            session,
            entries,
            country_id=country_id,
            publisher=dataset.publisher,
            doc_type=DocumentType[dataset.doc_type],
        )

    offered = [*discovery.documents, *discovery.held]
    by_url = {
        d.url: d
        for d in session.execute(
            select(SourceDocument).where(
                SourceDocument.url.in_([doc.url for doc in offered])
            )
        ).scalars()
    } if offered else {}
    # A volume we hold keeps the facts it was registered with. A new database
    # has no such row, and must not look complete without it.
    held = {doc.url for doc in discovery.held}
    offered = [
        doc for doc in offered
        if doc.url not in held or doc.url not in by_url
        or not (by_url[doc.url].meta or {}).get("oag_discovery")
    ]

    counts = {"registered_new": 0, "updated": 0, "unchanged": 0}
    now = datetime.now(timezone.utc)
    for found in offered:
        facts = found.as_meta()
        row = by_url.get(found.url)
        if row is None:
            session.add(
                SourceDocument(
                    country_id=country_id,
                    publisher=dataset.publisher,
                    title=document_name(found.url),
                    url=found.url,
                    fetch_date=now,
                    doc_type=DocumentType[dataset.doc_type],
                    status=DocumentStatus.FAILED,
                    last_seen_at=now,
                    meta={
                        "dataset_id": dataset.dataset_id,
                        "oag_discovery": facts,
                        "registration": "discovered_not_fetched",
                    },
                )
            )
            counts["registered_new"] += 1
            continue
        meta = dict(row.meta or {})
        row.last_seen_at = now
        if meta.get("oag_discovery") != facts:
            meta["oag_discovery"] = facts
            meta.setdefault("dataset_id", dataset.dataset_id)
            row.meta = meta
            counts["updated"] += 1
        else:
            counts["unchanged"] += 1
    session.flush()
    return counts


def _rests_on_nothing(session: Session, url: str) -> bool:
    """An old address, gone for good, that no finding of ours comes from.

    Two county summaries were fetched and declined every night. There is
    nothing to keep and nothing to fetch. One WITH findings is not covered
    here: it is attempted, and its failure is an error.
    """
    from models import Audit, SourceDocument
    from services.audit_report_links import is_retired_address, report_for_url

    if not is_retired_address(url) or report_for_url(url) is not None:
        return False
    return session.execute(
        select(Audit.id).join(SourceDocument, SourceDocument.id == Audit.source_document_id)
        .where(SourceDocument.url == url).limit(1)
    ).first() is None


def _kept_without_copy(session: Session, url: str) -> Optional[dict]:
    """A report nobody has any more, when every finding in it is already ours.

    Both 2020/21 county volumes went with the publisher's old site before our
    store kept them. Reading them again is impossible, so failing every night
    over it would only hide a real failure and stop the pages refreshing. Only a
    report declared lost in ``oag_reports.json`` qualifies, and only when its row
    is that exact file, read to the end, with every finding extracted and loaded.
    """
    from sqlalchemy import func

    from models import Audit, Extraction, SourceDocument
    from services.audit_report_links import report_for_url

    from ...pdf_artifact import ARTIFACT_KEY, artifact_matches_document

    report = report_for_url(url)
    if report is None or not report.copy_lost:
        return None
    doc = session.execute(select(SourceDocument).where(SourceDocument.url == url)).scalar_one_or_none()
    meta = doc.meta if doc is not None and isinstance(doc.meta, dict) else {}

    def part(key):
        return meta[key] if isinstance(meta.get(key), dict) else {}

    findings = part("extraction_stats").get("findings")
    if (not meta or not doc.md5 or meta.get("extracted_md5") != doc.md5
            or not artifact_matches_document(part(ARTIFACT_KEY), doc)
            or part(ARTIFACT_KEY)["sha256"] != report.sha256
            or part("last_extraction_attempt").get("status") != "complete"
            or type(findings) is not int or findings <= 0):
        return None
    for table in (Extraction, Audit):
        held = session.execute(select(func.count(table.id)).where(table.source_document_id == doc.id)).scalar_one()
        if held != findings:
            return None
    return {"key": report.key, "title": report.title, "findings": findings}


def _load_kept(session: Session, url: str, settings: SeedingSettings, context: DomainRunContext) -> dict:
    """Load a lost report again from what was read out of it.

    That needs no copy, and it is how a better rule for the amounts or the years
    reaches findings we can never read again. It may change them, never add or
    drop one.
    """
    from models import SourceDocument

    from .loader import load_blue_book_extractions

    doc = session.execute(select(SourceDocument).where(SourceDocument.url == url)).scalar_one()
    stats = load_blue_book_extractions(session, doc, settings, context)
    if stats.created or stats.skipped or stats.errors:
        raise RuntimeError(f"loading the kept findings of document {doc.id} again added {stats.created} "
                           f"and skipped {stats.skipped}: {'; '.join(stats.errors[:3])}")
    return {"updated": stats.updated, "unchanged": stats.unchanged}


def _discovered_urls(client, dataset: SourceDataset) -> tuple[List[str], dict]:
    """Reports to add to the national queue, and how reading the site went."""
    diagnostics = {"attempted_queries": 0, "successful_queries": 0, "failures": []}
    try:
        discovered = fetcher.discover_national_reports(
            client, diagnostics=diagnostics
        )
    except Exception as exc:
        diagnostics["failures"].append(
            f"reports: {type(exc).__name__}: {str(exc)[:160]}"
        )
        discovered = []
    urls = [
        u
        for u in discovered
        if all(kw in u.lower() for kw in dataset.match_keywords)
    ]
    diagnostics["status"] = (
        "completed" if not diagnostics["failures"]
        else "partial" if diagnostics["successful_queries"] else "failed"
    )
    diagnostics["candidate_count"] = len(urls)
    for failure in diagnostics["failures"]:
        logger.warning("OAG national discovery failed (%s)", failure)
    return urls, diagnostics


@register_domain("audits")
def run(
    session: Session, settings: SeedingSettings, context: DomainRunContext
) -> DomainRunResult:
    from .scope import (
        parse_manifest,
        discovery_for,
        receipt_for,
        verify_registered,
        verify_fetched,
        verify_extractions,
        AuditSourceScopeError,
    )

    # Validate at the handler boundary too: embedded callers do not pass argparse.
    source_entries = parse_manifest(context.audits_source_manifest)
    if (
        type(context.audits_observe_listing) is not bool
        or context.audits_observe_listing
        and (source_entries is None or context.dry_run)
    ):
        raise AuditSourceScopeError(
            "listing observation requires a non-dry bounded audits run"
        )
    if context.dry_run:
        # Embedded previews must not inherit a previous invocation's source
        # verdict. Discovery alone cannot certify refreshed financial data.
        freshness.reset("audits")
    selected = (
        {e["source_url"]: e for e in source_entries}
        if source_entries is not None
        else None
    )
    if source_entries is not None:
        context.audits_source_receipt = receipt_for(source_entries, raw=context.audits_source_manifest)
    scope_receipt = context.audits_source_receipt if selected is not None else None

    def bank():
        if scope_receipt is not None and context.job_id is not None:
            from models import IngestionJob

            job = session.get(IngestionJob, context.job_id)
            if job is None:
                raise AuditSourceScopeError("scoped ingestion job disappeared")
            job.meta = {
                **(job.meta or {}),
                "audit_source_scope": deepcopy(scope_receipt),
                **{
                    key: deepcopy(metadata[key])
                    for key in ("oag_county_discovery", "oag_county_observation")
                    if key in metadata
                },
            }
        session.commit()

    started_at = datetime.now(timezone.utc)
    errors: List[str] = []
    publisher_unavailable_errors: List[str] = []
    created = updated = processed = skipped = 0
    metadata: dict = {"documents": [], "deferred_documents": [], "deferred_discovery": [],
                      "checked_copies": [], "retired_documents": [],
                      "kept_without_copy": []}

    from models import Country

    country = session.execute(
        select(Country).where(Country.iso_code == "KEN")
    ).scalar_one_or_none()
    if country is None:
        return (
            DomainRunResult.empty(
                domain="audits", dry_run=context.dry_run, started_at=started_at
            )
            .with_error("Kenya country row missing — run bootstrap first")
            .mark_finished()
        )

    from models import DocumentStatus, DocumentType, SourceDocument

    from ... import held_reports
    from ...extractors import get_parser
    from ...extractors import oag_county_volume
    from ...oag_discovery import (
        FIRST_INGESTED_FISCAL_YEAR,
        KIND_SINGLE_ENTITY,
        classify_document,
        discover_county_audit_documents,
        document_name,
        fiscal_year_in_name,
        fy_start,
        is_oag_service_unavailable,
    )
    from .candidates import (
        split_county_audit_candidates,
        split_national_audit_candidates,
    )
    from ...extractors.oag_county_audit import (
        CountyAuditError as QuarantinedDocument,
    )
    from ...fetch_documents import fetch_document
    from .loader import load_blue_book_extractions

    if selected is not None:
        dataset = SOURCE_REGISTRY["oag_county_audits"]
        verify_registered(
            session,
            source_entries,
            country_id=country.id,
            publisher=dataset.publisher,
            doc_type=DocumentType[dataset.doc_type],
        )
        metadata["audit_source_scope"] = scope_receipt

    domain_start = time.monotonic()
    volume_urls: Dict[str, dict] = {}
    volume_report: Optional[dict] = None
    legacy_candidates: List[str] = []

    observation = None
    with create_http_client(settings) as client:
        site = OfficialSiteClient(client)
        # One bounded metadata acquisition per fiscal edition, including a
        # remembered refusal. Never refetch once per county or retry an outage.
        catalogue_receipts = {}
        def load_catalogue(period):
            from ...oag_report_catalogue import catalogue_url, fetch_catalogue_receipt
            if period not in catalogue_receipts:
                facts = {'url': catalogue_url(period)}
                try:
                    catalogue_receipts[period] = fetch_catalogue_receipt(client, period)
                    facts['status'] = 'captured'
                except Exception as exc:
                    catalogue_receipts[period] = None
                    facts.update(status='unavailable', reason=type(exc).__name__)
                    logger.warning('OAG catalogue unavailable: %s', type(exc).__name__)
                metadata.setdefault('oag_report_catalogues', {})[period] = facts
            return catalogue_receipts[period]

        if context.audits_observe_listing:
            from .observation import observe_listing, verify_adopted_volume

            # Fresh HTML observations must bypass the optional HTTP body cache.
            with create_http_client(
                settings.model_copy(update={"http_cache_enabled": False})
            ) as observer:
                observed_discovery, observation = observe_listing(observer)
            metadata["oag_county_discovery"] = observed_discovery.as_meta()
            metadata["oag_county_observation"] = observation
            bank()
            offered = {d.url: d for d in observed_discovery.volumes()}
            from ...county_audit_coverage import _discovered_volume_labels

            if (
                observed_discovery.errors
                or _discovered_volume_labels(observation["discovery"]) is None
                or not set(selected).issubset(offered)
            ):
                raise AuditSourceScopeError(
                    "publisher listing incomplete or selected editions changed"
                )
            for url, vol in offered.items():
                if url in selected:
                    if (vol.fiscal_year, vol.kind, vol.listed_at) != (
                        selected[url]["fiscal_year"],
                        selected[url]["institution"],
                        selected[url]["listed_at"],
                    ):
                        raise AuditSourceScopeError(
                            "selected publisher edition changed"
                        )
                else:
                    observation["adopted"].append(verify_adopted_volume(session, vol))
            bank()
        # New county volumes get first use of the bounded window. National
        # and older county retries then share the remaining start slots.
        for phase in (
            ("county_volumes",)
            if selected is not None
            else ("county_volumes", "older_documents")
        ):
            dataset_id = (
                "oag_county_audits" if phase == "county_volumes" else "oag_national_audits"
            )
            dataset = SOURCE_REGISTRY[dataset_id]
            parser = get_parser(dataset.parser_id)

            known = (
                [] if selected is not None else _known_document_urls(session, dataset)
            )
            if phase == "county_volumes":
                discovery = (
                    discovery_for(source_entries)
                    if selected is not None
                    else discover_county_audit_documents(site)
                )
                if not context.audits_observe_listing:
                    metadata["oag_county_discovery"] = (
                        {
                            "status": "not_performed_source_bounded",
                            "inventory_basis": "reviewed_retained_manifest",
                        }
                        if selected is not None
                        else discovery.as_meta()
                    )
                # An unreadable listing is not "OAG published nothing". Name it,
                # so the run reads COMPLETED_WITH_ERRORS rather than clean.
                errors.extend(
                    f"OAG county discovery: {e}" for e in discovery.errors
                )
                publisher_unavailable_errors.extend(
                    f"OAG county discovery: {e}" for e in discovery.unavailable_errors
                )
                if not context.dry_run:
                    metadata["oag_county_registration"] = register_discovered_documents(
                        session,
                        country_id=country.id,
                        dataset=dataset,
                        discovery=discovery,
                        source_manifest=context.audits_source_manifest,
                    )
                if selected is not None and not context.dry_run:
                    bank()  # only selected registrations/job receipt survive first-fetch timeout
                volume_urls = (
                    _registered_volumes(session)
                    if selected is None and not context.dry_run
                    else {}
                )
                for vol in discovery.held:
                    volume_urls.setdefault(vol.url, vol.as_meta())
                for vol in discovery.volumes():
                    volume_urls[vol.url] = vol.as_meta()
                ordered_volumes = sorted(
                    volume_urls,
                    key=lambda u: (
                        -fy_start(volume_urls[u]["fiscal_year"]),
                        0 if volume_urls[u]["kind"] == "executives" else 1,
                        u,
                    ),
                )
                # Documents registered before discovery existed (the FY2020/21
                # volumes the Blue Book walk owns) keep being offered. Anything
                # discovery has classified is decided by discovery. The
                # per-county reports are registered above and not re-fetched.
                discovered = {d.url for d in discovery.documents}
                legacy = []
                for u in known:
                    if u in discovered or u in volume_urls:
                        continue
                    name = document_name(u)
                    fy = fiscal_year_in_name(name)
                    if (
                        classify_document(u)[0] == KIND_SINGLE_ENTITY
                        and fy
                        and fy_start(fy) >= fy_start(FIRST_INGESTED_FISCAL_YEAR)
                    ):
                        # A per-county report for a year the combined volumes
                        # cover (document 2391: OAG re-uploaded it as "-1.pdf",
                        # so discovery no longer names this URL). The volume
                        # carries the same findings. Loading both would
                        # double-count them.
                        logger.info(
                            "Covered by the %s combined volumes, not re-fetched: %s",
                            fy,
                            name[:80],
                        )
                        continue
                    legacy.append(u)
                # Process current reports first. Older registered documents
                # remain eligible after the backlog, within the same start
                # window, so a refused old extraction cannot starve new work.
                candidates, rejected = split_county_audit_candidates(ordered_volumes)
                legacy_candidates, legacy_rejected = split_county_audit_candidates(legacy)
                rejected.extend(legacy_rejected)
                for url, why in rejected:
                    logger.info(
                        "Not a county audit, skipped before download (%s): %s",
                        why,
                        document_name(url)[:80],
                    )
                logger.info(
                    "%s: %d combined volume(s) (%s) + %d earlier document(s)",
                    dataset_id,
                    len(ordered_volumes),
                    ", ".join(
                        sorted({volume_urls[u]["fiscal_year"] for u in ordered_volumes})
                    )
                    or "none",
                    len(legacy),
                )
                volume_report = {
                    "discovered": len(ordered_volumes),
                    "start_budget_seconds": settings.audits_county_start_budget_seconds,
                    "processed": [],
                    "already_current": [],
                    "deferred": [],
                    "failed": [],
                    "partial": [],
                }
                candidates = [(dataset_id, url) for url in candidates]
                if selected is not None:
                    volume_report[
                        "inventory_basis"
                    ] = "reviewed_retained_manifest_not_live_discovery"
            else:
                if (
                    not context.dry_run
                    and time.monotonic() - domain_start
                    >= settings.audits_county_start_budget_seconds
                ):
                    # If the shared start window is spent, name this skipped
                    # discovery too.
                    metadata["deferred_discovery"].append(dataset_id)
                    metadata["oag_national_discovery"] = {
                        "status": "deferred", "reason": "start_budget",
                        "attempted_queries": 0, "successful_queries": 0,
                        "candidate_count": None, "failures": [],
                    }
                    discovered = []
                else:
                    discovered, national_discovery = _discovered_urls(site, dataset)
                    metadata["oag_national_discovery"] = national_discovery
                    errors.extend(
                        f"OAG national discovery: {failure}"
                        for failure in national_discovery["failures"]
                    )
                    publisher_unavailable_errors.extend(
                        f"OAG national discovery: {failure}"
                        for failure in national_discovery.get("unavailable_errors", ())
                    )
                # Filter and dedupe the whole discovery result before the
                # fetch cap. Otherwise a digest or repeated URL can consume a
                # slot and hide a real report from the backlog indefinitely.
                candidates, rejected = split_national_audit_candidates(
                    list(dict.fromkeys([*known, *discovered]))
                )
                known_urls = set(known)
                fresh_count = sum(url not in known_urls for url in candidates)
                for url, why in rejected:
                    logger.info(
                        "Not the Blue Book, skipped before download (%s): %s",
                        why,
                        document_name(url)[:80],
                    )
                logger.info(
                    "%s: %d known + %d newly discovered document(s)%s",
                    dataset_id,
                    len(known),
                    fresh_count,
                    "" if parser else " (no parser — fetch/register only)",
                )
                candidates = _oldest_attempt_first(
                    session,
                    [(dataset_id, url) for url in candidates]
                    + [("oag_county_audits", url) for url in legacy_candidates],
                )

            if context.dry_run:
                for dry_dataset in (
                    ("oag_county_audits",) if phase == "county_volumes"
                    else ("oag_national_audits", "oag_county_audits")
                ):
                    metadata["documents"].append({
                        "dataset": dry_dataset,
                        "phase": phase,
                        "candidates": [url for owner, url in candidates if owner == dry_dataset],
                    })
                continue

            new_national_attempts = 0
            for dataset_id, url in candidates:
                dataset = SOURCE_REGISTRY[dataset_id]
                parser = get_parser(dataset.parser_id)
                is_volume = url in volume_urls
                elapsed = time.monotonic() - domain_start
                if is_volume:
                    label = f"{volume_urls[url]['fiscal_year']} {volume_urls[url]['kind']}"
                    if elapsed >= settings.audits_county_start_budget_seconds:
                        # A current volume may still require a PDF cache read.
                        # Do not keep starting them after the cutoff either.
                        volume_report["deferred"].append(label)
                        if scope_receipt is not None:
                            scope_receipt["deferred"].append(url)
                        continue
                elif elapsed >= settings.audits_county_start_budget_seconds:
                    metadata["deferred_documents"].append(
                        {"dataset": dataset_id, "url": url, "reason": "start_budget"}
                    )
                    continue
                if not is_volume:
                    registered = session.execute(
                        select(SourceDocument).where(SourceDocument.url == url)
                    ).scalar_one_or_none()
                    # A provisional registration is still never-fetched. It
                    # must keep using a bounded new-document slot on retries;
                    # only verified PDF bytes take it out of that category.
                    never_fetched_national = (
                        dataset_id == "oag_national_audits"
                        and (registered is None or not (registered.md5 and registered.file_path))
                    )
                    if never_fetched_national:
                        if new_national_attempts >= _MAX_NEW_DOCUMENTS_PER_RUN:
                            metadata["deferred_documents"].append(
                                {"dataset": dataset_id, "url": url, "reason": "new_document_cap"}
                            )
                            continue
                        new_national_attempts += 1
                    if registered is None:
                        # Commit an honest source URL and retry turn before IO.
                        # The CLI rolls uncommitted fetcher rows back when its
                        # hard timeout interrupts the first download.
                        now = datetime.now(timezone.utc)
                        registered = SourceDocument(
                            country_id=country.id,
                            publisher=dataset.publisher,
                            title=document_name(url),
                            url=url,
                            fetch_date=now,
                            doc_type=DocumentType[dataset.doc_type],
                            status=DocumentStatus.FAILED,
                            last_seen_at=now,
                            meta={
                                "dataset_id": dataset_id,
                                "registration": "discovered_not_fetched",
                            },
                        )
                        session.add(registered)
                    if _rests_on_nothing(session, url):
                        metadata["retired_documents"].append(url)
                        logger.info("Gone from the publisher's site, and no finding of ours "
                                    "comes from it: %s", document_name(url)[:80])
                        continue
                    _record_scheduled_attempt(session, registered)
                try:
                    if selected is None:
                        try:
                            copy = held_reports.ensure_checked_copy(client, settings, url, site)
                        except held_reports.NoCheckedCopy:
                            kept = _kept_without_copy(session, url)
                            if kept is None:
                                raise
                            kept["loaded"] = _load_kept(session, url, settings, context)
                            metadata["kept_without_copy"].append(kept)
                            logger.warning("No copy of %s is left. All %d findings read from it are kept.",
                                           kept["title"], kept["findings"])
                            continue
                        if copy is not None:
                            metadata["checked_copies"].append(copy)
                    if scope_receipt is not None:
                        if url not in selected or dataset_id != "oag_county_audits":
                            raise AuditSourceScopeError(
                                "candidate escaped selected source scope"
                            )
                        scope_receipt["attempted"].append(url)
                    from contextlib import nullcontext

                    with session.begin_nested() if selected is not None else nullcontext():
                        doc = fetch_document(
                            session,
                            client,
                            settings,
                            url=url,
                            country_id=country.id,
                            publisher=dataset.publisher,
                            title=document_name(url),
                            doc_type=DocumentType[dataset.doc_type],
                            dataset_id=dataset_id,
                            acquisition_context=context,
                            max_seconds=(
                                settings.audits_volume_download_timeout_seconds
                                if is_volume
                                else None
                            ),
                        )
                        if selected is not None:
                            verify_fetched(
                                doc,
                                selected[url],
                                country_id=country.id,
                                publisher=dataset.publisher,
                                doc_type=DocumentType[dataset.doc_type],
                            )
                except Exception as exc:
                    if scope_receipt is not None:
                        scope_receipt["refused"].append(
                            {"url": url, "reason": str(exc)}
                        )
                        raise AuditSourceScopeError(
                            f"scoped fetch refused: {url}: {exc}"
                        ) from exc
                    message = f"fetch failed for {url}: {exc}"
                    errors.append(message)
                    if is_oag_service_unavailable(exc):
                        publisher_unavailable_errors.append(message)
                    if is_volume:
                        volume_report["failed"].append(f"{label}: fetch: {str(exc)[:160]}")
                        # The FAILED status and fetch_error are worth keeping.
                        bank()
                    continue

                doc_stat = {"dataset": dataset_id, "doc_id": doc.id, "url": url,
                            'parser_id': dataset.parser_id,
                            'extraction_outcome': 'pending' if parser is not None else 'not_requested'}
                from .acquisition import KEY as ORIGIN_KEY, PUBLISHER_ADDRESS_RETIRED
                origin = doc.meta.get(ORIGIN_KEY) if isinstance(doc.meta, dict) else None
                if origin is not None:
                    doc_stat['acquisition_origin'] = deepcopy(origin)
                    # The publisher's address is gone, and the bytes we read are
                    # the reviewed file by fingerprint: a fact, not a failure.
                    kept = (origin.get('reason') == PUBLISHER_ADDRESS_RETIRED
                            and origin.get('checked_copy') is True)
                    if origin.get('origin_qualified') is not True and not kept:
                        message = f"document {doc.id}: acquisition origin held ({origin.get('reason')})"
                        errors.append(message)
                        if origin.get("reason") == "publisher_unavailable":
                            publisher_unavailable_errors.append(message)
                if parser is not None:
                    try:
                        from ...extractors.reconciliation import extract_and_load
                        expected_findings = 0

                        def scoped_parser(session, doc, settings):
                            nonlocal expected_findings
                            review = getattr(context, "audits_reconciliation_review", None)
                            if review is not None and doc.id == 2542:
                                stats = parser(session, doc, settings, review=review)
                            else:
                                stats = parser(session, doc, settings)
                            from .refresh_outcome import verify_outcome
                            expected_findings = verify_outcome(session, doc, stats, dataset.parser_id)
                            if selected is not None:
                                verify_extractions(session, doc, selected[url], stats)
                            return stats

                        def scoped_loader(session, doc, settings, context, **kwargs):
                            stats = load_blue_book_extractions(
                                session, doc, settings, context, **kwargs
                            )
                            from ...refresh_completion import audit_load_count
                            if audit_load_count(vars(stats)) != expected_findings or expected_findings <= 0:
                                raise AuditSourceScopeError(
                                    f"audit load incomplete for doc {doc.id}: "
                                    f"expected {expected_findings} processed, got {stats.processed!r}"
                                )
                            return stats

                        ext_stats, load_stats = extract_and_load(
                            session,
                            doc,
                            settings,
                            context,
                            scoped_parser,
                            scoped_loader,
                        )
                        doc_stat["extractions"] = ext_stats
                        doc_stat['extraction_outcome'] = 'partial' if ext_stats.get('partial') else 'accepted'
                        if ext_stats.get("partial"):
                            errors.append(f"document {doc.id}: partial extraction; coverage incomplete")
                    except QuarantinedDocument as exc:
                        if scope_receipt is not None:
                            scope_receipt["refused"].append(
                                {"url": url, "reason": str(exc)}
                            )
                            raise AuditSourceScopeError(
                                f"scoped extraction refused: {label}: {exc}"
                            ) from exc
                        # A document the parser deliberately refused — a
                        # thematic or performance audit with no auditee, say.
                        # That is a SKIP with a reason, not an extraction
                        # failure: counting it as one marks a healthy run
                        # unhealthy and buries the real errors beside it.
                        doc_stat["skipped"] = getattr(exc, "reason", str(exc))
                        doc_stat['extraction_outcome'] = 'skipped'
                        logger.info(
                            "Skipping doc %s — parser refused it (%s)",
                            doc.id,
                            doc_stat["skipped"],
                        )
                        metadata["documents"].append(doc_stat)
                        if is_volume:
                            # A combined volume the extractor cannot place is
                            # 47 counties' findings missing. That is an error,
                            # not a skip.
                            errors.append(
                                f"county volume {label} refused: {exc}"
                            )
                            volume_report["failed"].append(f"{label}: {exc}")
                        continue
                    except Exception as exc:
                        from ...extractors.reconciliation import record_failed_attempt

                        doc_stat["extraction_attempt"] = record_failed_attempt(doc, exc)
                        errors.append(f"extract failed for doc {doc.id}: {exc}")
                        logger.exception("Extraction failed for doc %s", doc.id)
                        metadata["documents"].append(doc_stat)
                        if is_volume:
                            volume_report["failed"].append(
                                f"{label}: {type(exc).__name__}: {str(exc)[:160]}"
                            )
                        if scope_receipt is not None:
                            scope_receipt["refused"].append(
                                {"url": url, "reason": str(exc)}
                            )
                            bank()
                            raise AuditSourceScopeError(
                                f"scoped extraction refused: {label}: {exc}"
                            ) from exc
                        # Keep the failed-attempt receipt even if a later PDF
                        # exhausts the domain timeout. It never accepts the
                        # candidate extraction or overrides the review gate.
                        bank()
                        continue
                    processed += load_stats.processed
                    created += load_stats.created
                    updated += load_stats.updated
                    skipped += load_stats.skipped
                    errors.extend(load_stats.errors)
                    doc_stat["loaded"] = {
                        'processed': load_stats.processed,
                        "created": load_stats.created,
                        "updated": load_stats.updated,
                        "unchanged": load_stats.unchanged,
                        "skipped": load_stats.skipped,
                    }
                # Availability is a separate retained report scope, never an audit finding.
                from pathlib import Path
                from ...native_report_authority import capture_pdf_report, persist_native_report
                from ...pdf_evidence import receipt_for_pdf
                authority, authority_reason = None, "native_report_date_or_scope_unavailable"
                if doc.status == DocumentStatus.AVAILABLE and doc.file_path:
                    report_receipt = receipt_for_pdf(client, settings, Path(doc.file_path), doc.url, "native-report-input-v1",
                                                    session=session, context=context, domain='audits')
                    authority, authority_reason = capture_pdf_report(Path(doc.file_path), report_receipt, domain="audits",
                                                                   catalogue_loader=load_catalogue)
                doc_stat["native_report_authority_reason"] = authority_reason
                doc_stat["native_report_record_id"] = persist_native_report(
                    session, doc, authority, context=context, domain="audits")
                metadata["documents"].append(doc_stat)
                ext = doc_stat.get("extractions") or {}
                if is_volume:
                    from models import Extraction

                    counts = [ext.get(key, 0) for key in ("created", "skipped")]
                    valid_stats = (
                        all(type(n) is int and n >= 0 for n in counts)
                        and sum(counts) > 0
                        and ("partial" not in ext or type(ext["partial"]) is bool)
                    )
                    evidence = session.query(Extraction.id).filter_by(
                        source_document_id=doc.id, extractor=oag_county_volume.EXTRACTOR_ID
                    ).first()
                    if not valid_stats or evidence is None:
                        reason = f"{label}: no valid extraction outcome/evidence"
                        doc_stat["extraction_outcome"] = "invalid"
                        errors.append(reason)
                        volume_report["failed"].append(reason)
                        if scope_receipt is not None:
                            scope_receipt["refused"].append(
                                {"url": url, "reason": reason}
                            )
                            bank()
                            raise AuditSourceScopeError(reason)
                        bank()
                        continue
                if not is_volume and _extracted_something(ext):
                    # Bank it, as each volume is banked below. A change to the
                    # Blue Book walk re-reads national or FY2020/21 evidence.
                    # A later timeout must not make that work repeat nightly.
                    bank()
                if is_volume:
                    if ext.get("partial") or (parser is not None and (load_stats.errors or load_stats.skipped)):
                        volume_report["partial"].append(label)
                        if scope_receipt is not None:
                            scope_receipt["refused"].append(
                                {"url": url, "reason": "partial load"}
                            )
                            bank()
                            raise AuditSourceScopeError(f"scoped load partial: {label}")
                        bank()
                    elif ext.get("reason") == "already_extracted":
                        volume_report["already_current"].append(label)
                        if scope_receipt is not None:
                            scope_receipt["already_current"].append(url)
                            bank()
                    else:
                        volume_report["processed"].append(
                            f"{label}: {ext.get('created', 0)} finding(s)"
                        )
                        if scope_receipt is not None:
                            scope_receipt["processed"].append(url)
                        # Bank this volume. The CLI commits once, at the end,
                        # and rolls the whole domain back on a timeout, so
                        # without this a run that ran out of time mid-backlog
                        # would keep nothing and the next would start over.
                        bank()

    # Provenance: the audits domain is "live" only if at least one document
    # was actually fetched AND extracted this run. Registering a document
    # without extracting it is not live data.
    from ...freshness import mark_live, mark_partial, mark_refused

    if volume_report is not None:
        if observation is not None:
            volume_report[
                "inventory_basis"
            ] = "live_publisher_year_pages_plus_verified_adopted_state"
            volume_report["already_current"].extend(
                f"{proof['fiscal_year']} {proof['institution']}: verified adopted retained edition"
                for proof in observation["adopted"]
            )
            volume_report["discovered"] += len(observation["adopted"])
        metadata["county_volumes"] = volume_report
        logger.info(
            "oag_county_audits volumes: %d discovered; %d processed this run, "
            "%d already current, %d deferred to the next run (start budget "
            "%ss), %d failed, %d partial",
            volume_report["discovered"],
            len(volume_report["processed"]),
            len(volume_report["already_current"]),
            len(volume_report["deferred"]),
            volume_report["start_budget_seconds"],
            len(volume_report["failed"]),
            len(volume_report["partial"]),
        )
        if volume_report["deferred"]:
            logger.warning(
                "County volumes deferred to the next run: %s",
                "; ".join(volume_report["deferred"]),
            )
    if metadata["deferred_documents"] or metadata["deferred_discovery"]:
        logger.warning(
            "Audit scheduling deferred %d older document(s) and discovery for %s",
            len(metadata["deferred_documents"]),
            ", ".join(metadata["deferred_discovery"]) or "none",
        )

    extracted_docs = [
        d for d in metadata["documents"]
        if d.get("extractions") and d.get("extraction_outcome") != "invalid"
    ]
    deferred = bool(metadata['deferred_documents'] or metadata['deferred_discovery']
                    or volume_report and volume_report['deferred'])
    metadata['refresh_completion'] = {
        'complete': bool(extracted_docs and not errors and not deferred and not context.dry_run),
        'accepted_documents': len(extracted_docs),
        'errors': len(errors),
        'deferred': deferred,
    }
    if publisher_unavailable_errors:
        metadata['oag_publisher_unavailable_errors'] = publisher_unavailable_errors
    from ...refresh_completion import audit_inventory_complete
    coverage_complete = audit_inventory_complete(metadata, metadata['refresh_completion'], processed)
    metadata['refresh_completion']['complete'] = bool(
        metadata['refresh_completion']['complete'] and coverage_complete)
    if context.dry_run:
        # The preview deliberately stopped before fetch/extract/load above.
        # Its discovery errors still reach the CLI, but absence of extraction
        # is planned work rather than evidence that a fixture was served.
        metadata["dry_run_plan"] = {
            "mode": "discovery_only",
            "extraction": "not_requested",
            "publication": "not_requested",
        }
    elif extracted_docs:
        volumes_note = ""
        if volume_report is not None:
            volumes_note = (
                f"; county volumes {len(volume_report['processed'])} processed, "
                f"{len(volume_report['already_current'])} current, "
                f"{len(volume_report['deferred'])} deferred of "
                f"{volume_report['discovered']}"
            )
        detail = (
                f"{len(extracted_docs)} document(s) extracted; "
                f"{created} finding(s) created, {updated} updated{volumes_note}"
                f"; {len(metadata['checked_copies'])} read from a checked copy"
            )
        if errors or deferred or not coverage_complete:
            mark_partial('audits', reason='audit_refresh_incomplete', detail=detail)
        else:
            mark_live('audits', detail=detail)
    else:
        mark_refused(
            "audits",
            reason="no_document_accepted",
            detail=(
                f"{len(metadata['documents'])} document(s) seen, none "
                f"produced extractions"
            ),
        )

    return DomainRunResult(
        domain="audits",
        started_at=started_at,
        finished_at=datetime.now(timezone.utc),
        items_processed=processed,
        items_created=created,
        items_updated=updated,
        dry_run=context.dry_run,
        errors=errors,
        metadata=metadata,
    )


__all__ = ["run"]
