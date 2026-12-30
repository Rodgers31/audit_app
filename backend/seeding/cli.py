"""Command line interface for the seeding orchestration."""

from __future__ import annotations

import argparse
import logging
import math
import os
import signal
import sys
import threading
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable, Iterator, Optional, Sequence

from dotenv import load_dotenv

try:  # Avoid import-time cost if CLI unused
    from database import SessionLocal
except ImportError:  # pragma: no cover - defensive fallback
    SessionLocal = None  # type: ignore

from .config import SeedingSettings, get_settings
from .logging import configure_logging
from .registries import REGISTRY, load_builtin_domains
from .transport_budget import seconds_waited
from .types import DomainRunContext, DomainRunResult
from . import freshness, saved_reports

#: Module-level logger for helpers that run outside ``run_seed_command``'s
#: locally-configured one. ``configure_logging`` attaches handlers to the
#: "seeding" root, so records emitted here land in the same place.
logger = logging.getLogger("seeding")


def _knbs_failed_check(session, progress):
    from .domains.opendata import last_recorded_edition
    from .domains.opendata.discovery import FAILURE_RECEIPT_VERSION

    try:
        # A failed historical lookup must leave the actual FAILED job writable.
        with session.begin_nested():
            recorded = last_recorded_edition(session)
    except Exception:
        logger.warning("Unable to read last recorded KNBS edition for failed check")
        recorded = None
    if progress.checked_at is None:
        status = "not_checked"
    elif progress.completed:
        status = "ingestion_failed"
    else:
        status = "check_failed"
    return {
        "version": FAILURE_RECEIPT_VERSION,
        "status": status,
        "checked_at": progress.checked_at.isoformat() if progress.checked_at is not None else None,
        "public_qualification": "not_granted",
        "last_recorded_edition": recorded,
    }


def _validate_domain_result(result, *, domain, dry_run, started_at):
    """Validate the returned object before it can authorize a terminal write.

    Pydantic copies/constructs and later mutation bypass model validation. Do
    not coerce their values or mistake a missing return for an empty inventory.
    This is execution accounting; source completeness is a separate gate.
    """
    def refuse(reason):
        raise ValueError(f"Invalid domain result: {reason}")

    if type(result) is not DomainRunResult:
        refuse("DomainRunResult required")
    if result.model_extra:
        refuse("unknown result fields")
    if type(result.domain) is not str or result.domain != domain:
        refuse("domain mismatch")
    if type(result.dry_run) is not bool or result.dry_run is not dry_run:
        refuse("dry-run intent mismatch")
    counters = (result.items_processed, result.items_created, result.items_updated)
    if any(type(value) is not int or not 0 <= value <= 2147483647 for value in counters):
        refuse("bounded integer counters required")
    if result.items_created + result.items_updated > result.items_processed:
        refuse("changes exceed processed inventory")
    if type(result.errors) is not list or any(type(error) is not str or not error.strip() for error in result.errors):
        refuse("error list required")
    if type(result.metadata) is not dict:
        refuse("metadata object required")
    if result.metadata.keys() & {
        "seeding_claim_id", "dispatch_command_id", "dispatch_claim_token",
        "execution_plan", "receipt_retention", "source_mode", "source_detail",
        "source_fallback_reason", "publisher_edition", "since", "release_discovery_failure",
        saved_reports.KEY,
    }:
        refuse("runner-owned metadata")

    def json_value(value, ancestors, depth=0):
        if depth > 64:
            refuse("metadata nesting exceeds 64 levels")
        if type(value) in (str, int, bool, type(None)):
            return
        if type(value) is float and math.isfinite(value):
            return
        if type(value) not in (dict, list) or id(value) in ancestors:
            refuse("finite JSON metadata required")
        if type(value) is dict and any(type(key) is not str for key in value):
            refuse("string metadata keys required")
        children = value.values() if type(value) is dict else value
        for child in children:
            json_value(child, ancestors | {id(value)}, depth + 1)

    json_value(result.metadata, set())
    for stamp in (result.started_at, result.finished_at):
        if not isinstance(stamp, datetime) or stamp.tzinfo is None or stamp.utcoffset() is None:
            refuse("aware result timestamps required")
    if not started_at <= result.started_at <= result.finished_at <= datetime.now(timezone.utc):
        refuse("incoherent result timestamps")
    discovery_only = (
        domain == "audits" and dry_run is True and counters == (0, 0, 0)
        and result.metadata.get("dry_run_plan") == {
            "mode": "discovery_only", "extraction": "not_requested",
            "publication": "not_requested",
        }
    )
    if "dry_run_plan" in result.metadata and not discovery_only:
        refuse("unsupported discovery-only plan")
    source = freshness.get(domain)
    fixture_failure = (source.get("mode") == freshness.FIXTURE
                       and type(source.get("reason")) is str and bool(source["reason"].strip()))
    if result.items_processed == 0 and not result.errors and not discovery_only and not fixture_failure:
        refuse("no processed inventory")
    return discovery_only


def _parse_since(value: Optional[str]) -> Optional[datetime]:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError as exc:
        try:
            parsed = datetime.strptime(value, "%Y-%m-%d")
        except ValueError:
            msg = "--since must be ISO timestamp or YYYY-MM-DD"
            raise argparse.ArgumentTypeError(msg) from exc
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    else:
        parsed = parsed.astimezone(timezone.utc)
    return parsed


def _collect_domains(requested: Iterable[str], include_all: bool) -> Sequence[str]:
    available = REGISTRY.domains()
    if include_all:
        return available
    domains = list(dict.fromkeys(requested))
    unknown = [name for name in domains if name not in available]
    if unknown:
        raise ValueError(f"Unknown domain(s) requested: {', '.join(sorted(unknown))}")
    return domains


class DomainTimeoutError(BaseException):
    """Raised when a single domain handler exceeds its time budget.

    Subclasses ``BaseException`` (not ``Exception``) on purpose. Domain
    fetchers wrap each upstream call in ``except Exception`` to fall back to a
    fixture; a plain-``Exception`` timeout would be caught there, treated as
    "this one item failed", and the domain would keep running. Since the
    SIGALRM is one-shot, the budget would then be silently lost and the run
    would overrun the CI step timeout (issues #105-#113). As a
    ``BaseException`` it bypasses those handlers and propagates to
    ``run_seed_command``'s own handler, which catches it explicitly — the same
    reason ``KeyboardInterrupt``/``SystemExit`` are not ``Exception``s.
    """


@contextmanager
def _domain_timeout(seconds: int) -> Iterator[None]:
    """Abort the wrapped block with DomainTimeoutError after `seconds`.

    Uses POSIX SIGALRM so the timeout actually kills Python-level work
    (including `time.sleep`, `httpx` connect/read, and pdfplumber between
    its Python frames). Three preconditions must hold to install the
    handler; if any fail we silently yield without a timeout so callers
    in unsupported contexts degrade gracefully:

      * `seconds > 0`
      * SIGALRM exists (POSIX only — Windows has no equivalent)
      * we are on the main thread (CPython's `signal.signal` raises
        ValueError otherwise, which would crash rather than degrade).

    The seeding CLI always runs in the main thread in CI; the main-
    thread guard is there for pytest and embedded-runner scenarios
    that invoke the CLI from a worker thread.

    Caveat: code stuck in a blocking C extension call that never yields
    to Python (e.g. some tabula JVM bridge calls) won't be interruptible
    until it returns. In practice SIGALRM catches most real-world stalls
    we've seen.
    """
    if (
        seconds <= 0
        or not hasattr(signal, "SIGALRM")
        or threading.current_thread() is not threading.main_thread()
    ):
        yield
        return

    def _handler(signum, frame):  # pragma: no cover - signal path
        raise DomainTimeoutError(
            f"domain exceeded {seconds}s budget; aborted by the CLI"
        )

    previous = signal.signal(signal.SIGALRM, _handler)
    signal.alarm(seconds)
    try:
        yield
    finally:
        signal.alarm(0)
        signal.signal(signal.SIGALRM, previous)


def _post_commit_generation(factory, *, domain, ingestion_id, dry_run, deadline=None):
    """Hard phase caps share one deadline; later timeout preserves financial work."""
    from .generation_dispatch import COUNTERS, dispatch_committed_generation, dispatch_committed_report_generation, record_generation_timeout
    from .generation_limits import bounded_generation_envelope_seconds, generation_phase_seconds
    include_reports = os.environ.get('SOCIAL_REPORT_GENERATION_ENABLED','false') != 'false'
    remaining = None
    if deadline is not None:
        if type(deadline) not in (int, float):
            raise ValueError('Finite run deadline required')
        try:
            remaining = deadline-time.monotonic()
        except OverflowError:
            raise ValueError('Finite run deadline required') from None
    budget = bounded_generation_envelope_seconds(domain, include_reports=include_reports,
        remaining_seconds=remaining)
    if budget == 0:
        if dry_run is not False or os.environ.get('SOCIAL_GENERATION_HOOK_ENABLED','false') == 'false':
            return
        # No phase started. Preserve that known zero outcome rather than entering
        # the zero-second alarm path (which deliberately disables SIGALRM).
        record_generation_timeout(factory, domain=domain, ingestion_id=ingestion_id,
            financial_outcome={'state':'unavailable', 'reason':'generation_run_budget_exhausted',
                **dict.fromkeys(COUNTERS, 0)}, reports_started=False)
        return
    financial_outcome, reports_started = None, False
    generation_deadline = time.monotonic()+budget
    try:
        # Source selection and outcome persistence are inside each dispatch.
        # Neither may borrow the other phase's allowance or the cleanup reserve.
        with _domain_timeout(min(budget, generation_phase_seconds(domain))):
            financial_outcome = dispatch_committed_generation(factory, domain=domain,
                ingestion_id=ingestion_id, dry_run=dry_run, include_reports=False)
        if include_reports:
            report_budget = min(generation_phase_seconds(domain, reports=True),
                max(0, int(generation_deadline-time.monotonic())))
            if report_budget == 0:
                raise DomainTimeoutError('Generation run budget exhausted before reports')
            reports_started = True
            with _domain_timeout(report_budget):
                dispatch_committed_report_generation(factory, domain=domain, ingestion_id=ingestion_id, dry_run=dry_run)
    except DomainTimeoutError:
        record_generation_timeout(factory, domain=domain, ingestion_id=ingestion_id,
            financial_outcome=financial_outcome, reports_started=reports_started)


def _ensure_db_sessionlocal() -> None:
    if SessionLocal is None:
        raise RuntimeError("SessionLocal could not be imported from database module")


def _too_slow(domain: str, *, waited: float, elapsed: float) -> Optional[str]:
    """The error to record when the time went on outside sites, or None when it was ours.

    At least half of it must have been spent waiting for them. The audits save
    each report as they go, so stopping them never leaves their rows as they were.
    """
    if domain == "audits" or not elapsed > 0 or waited * 2 < elapsed:
        return None
    return f"stopped: {waited:.0f}s of {elapsed:.0f}s went on waiting for outside sites"


def _too_slow_meta(domain: str, error: str) -> dict:
    """What marks a stopped source as an outside gap; see ``publisher_outage``."""
    from .publisher_outage import KEY, TOO_SLOW
    from .refresh_completion import REQUIRED_DOMAINS

    return {
        KEY: [{"kind": TOO_SLOW, "error": error}],
        "source_mode": freshness.REFUSED,
        "source_fallback_reason": "publisher_too_slow",
        **({"refresh_completion": {"complete": False}} if domain in REQUIRED_DOMAINS else {}),
    }


def _record_dropped_domains(names, total_budget: float, elapsed: float, *, waited: float, execution_plan: dict) -> bool:
    """Leave an ingestion_jobs row for each domain the budget never reached.

    A domain that is never attempted used to write no row at all, so it was
    absent from the nightly's "--- Ingestion Job Results ---" summary AND
    invisible to ``check_ingestion_freshness``, which only judges domains that
    reported a run. On 2026-09-06 the 03:19 nightly stopped in
    ``pending_bills`` and silently dropped ``population``,
    ``revenue_by_source`` and ``stalled_projects``; the step's only red came
    from an unrelated bootstrap failure, and without it the run would have
    printed "All domains completed successfully."

    FAILED, not completed_with_errors: the workflow's exit-code check counts
    only ``status == 'failed'``, and a domain that did not run did not refresh.
    Best-effort — never mask the truncation itself by raising here.

    When slow outside sites used up the run, each is recorded as their gap
    instead. Returns whether that explains every one of them.
    """
    explained = True
    for name in names:
        error = _too_slow(name, waited=waited, elapsed=elapsed)
        explained = explained and error is not None
        _record_not_run(
            [name],
            error or f"not run: global seed budget of {total_budget:.0f}s was exhausted after {elapsed:.0f}s",
            {"dropped_by_global_budget": True, "execution_plan": execution_plan,
             **(_too_slow_meta(name, error) if error else {})},
            dry_run=False,
            reason="the global budget",
            outside=error is not None,
        )
    return explained


def _record_not_run(names, error: str, meta: dict, *, dry_run: bool, reason: str, outside: bool = False) -> None:
    """FAILED ``ingestion_jobs`` row per domain this invocation never ran (see above)."""
    if not names:
        return
    try:
        _ensure_db_sessionlocal()
        assert SessionLocal is not None
        now = datetime.now(timezone.utc)
        from models import IngestionJob, IngestionStatus
        from services.receipt_retention import not_observed_summary

        with SessionLocal() as session:
            for name in names:
                session.add(
                    IngestionJob(
                        domain=name,
                        status=IngestionStatus.COMPLETED_WITH_ERRORS if outside else IngestionStatus.FAILED,
                        dry_run=dry_run,
                        started_at=now,
                        finished_at=now,
                        items_processed=0,
                        items_created=0,
                        items_updated=0,
                        errors=[error],
                        meta={**meta, "receipt_retention": not_observed_summary()},
                    )
                )
            session.commit()
    except Exception:  # pragma: no cover - best-effort bookkeeping
        logger.exception(
            "Could not record %d domain(s) not run because of %s: %s",
            len(names),
            reason,
            ", ".join(names),
        )


def run_seed_command(args: argparse.Namespace, settings: SeedingSettings) -> int:
    logger = configure_logging(settings.log_level, settings.log_path)

    load_builtin_domains()

    try:
        domains = _collect_domains(args.domain or [], args.all)
    except ValueError as exc:
        logger.error("Domain validation failed", extra={"error": str(exc)})
        return 1

    from .domains.audits.scope import (
        read_manifest,
        parse_manifest,
        receipt_for,
        AuditSourceScopeError,
    )

    try:
        manifest_path = getattr(args, "audits_source_manifest", None)
        source_manifest = (
            read_manifest(manifest_path) if manifest_path is not None else None
        )
        source_entries = parse_manifest(source_manifest)
        observe_listing = getattr(args, "audits_observe_listing", False)
        if observe_listing and source_entries is None:
            raise AuditSourceScopeError(
                "--audits-observe-listing requires --audits-source-manifest"
            )
        if source_entries is not None and (args.all or list(domains) != ["audits"]):
            raise AuditSourceScopeError(
                "--audits-source-manifest requires only --domain audits"
            )
    except AuditSourceScopeError as exc:
        logger.error("Audit source scope refused: %s", exc)
        return 1

    dry_run = settings.dry_run_default if args.dry_run is None else args.dry_run
    review_id = getattr(args, "audits_reconciliation_review", None)
    if review_id is not None:
        from .extractors.reviewed_proposals import REVIEW_IDS
        if review_id not in REVIEW_IDS or "audits" not in domains or dry_run:
            logger.error("Source-checked review requires a live audits selection")
            return 1
    if not domains:
        logger.warning("No domains registered - nothing to do")
        return 0

    since = _parse_since(args.since)
    if observe_listing and dry_run:
        logger.error("--audits-observe-listing requires --no-dry-run")
        return 1

    status = 0

    # Materialise so we can index / slice / len for "remaining domains"
    # reporting, regardless of what _collect_domains returned.
    domains = list(domains)
    planned_domains = list(domains)

    # Global wall-clock budget for the whole `seed --all` run. The per-domain
    # SIGALRM guard below caps any single stuck domain, but it does nothing
    # about cumulative drift: enough slow-but-under-budget domains in a row
    # still blow past the CI step timeout, which SIGKILLs the process — failing
    # the step and skipping the downstream validation job. This deadline makes
    # the run stop itself cleanly first: we quit starting new domains once it
    # passes, and cap the in-flight domain's alarm at the time remaining.
    total_budget = settings.total_timeout_seconds
    loop_start = time.monotonic()
    loop_waited = seconds_waited()
    deadline = loop_start + total_budget if total_budget > 0 else None
    fair_progress = (getattr(args, "fair_progress", False) is True
                     and total_budget > 0 and len(domains) > 1 and not dry_run)
    if fair_progress:
        from .fair_progress import admission_order
        try:
            _ensure_db_sessionlocal()
            domains = admission_order(SessionLocal, domains)
        except Exception:
            logger.error("Bounded admission history unavailable; no domain started")
            _record_not_run(domains,
                "not run: bounded admission history unavailable",
                {"admission_history_refused": True}, dry_run=dry_run,
                reason="unavailable admission history")
            return 1
    if review_id is not None:
        # These explicit, one-off source repairs must get an opportunity.
        # Ordinary scheduled rotation and its persisted history stay intact.
        priority = [d for d in ("audits", "counties_budget") if d in domains]
        domains = [*priority, *(d for d in domains if d not in priority)]
    execution_plan = {
        "strategy": "least_recent_real_admission" if fair_progress else "requested_order",
        "planned_domains": planned_domains,
        "execution_order": domains,
        "total_budget_seconds": total_budget,
        "audits_reconciliation_review": review_id,
    }
    logger.info("Bounded domain admission plan", extra={"execution_plan": execution_plan})

    for index, domain in enumerate(domains):
        if deadline is not None and time.monotonic() >= deadline:
            skipped = domains[index:]
            logger.warning(
                "Global seed budget of %ss exhausted after %.0fs; "
                "skipping %d remaining domain(s): %s",
                total_budget,
                time.monotonic() - loop_start,
                len(skipped),
                ", ".join(skipped),
                extra={"skipped_domains": skipped},
            )
            # A partial run is not a successful one. Recorded and non-zero so
            # the drop is named in the summary and reddens the step; the
            # validation job is kept running by seed.yml's `!cancelled()`
            # rather than by this run misreporting itself. The exception is a
            # run that slow outside sites used up: those drops are named gaps.
            if not _record_dropped_domains(
                skipped, total_budget, time.monotonic() - loop_start,
                waited=seconds_waited() - loop_waited, execution_plan=execution_plan,
            ):
                status = 1
            break

        handler = REGISTRY.get(domain)
        if handler is None:
            logger.error(
                "Domain handler missing despite registry entry",
                extra={"domain": domain},
            )
            status = 1
            continue

        # Clear any provenance recorded by a previous domain so this run's
        # live-vs-fixture verdict cannot inherit a stale one.
        freshness.reset(domain)
        saved_reports.take()
        domain_start, domain_waited = time.monotonic(), seconds_waited()

        started_at = datetime.now(timezone.utc)
        result: Optional[DomainRunResult] = None
        job_id: Optional[int] = None
        # Set inside the try once we know the time left; referenced in the
        # except handler, so it must exist even if we fail before computing it.
        global_capped = False
        budget_exhausted = False
        context = DomainRunContext(
            since=since,
            dry_run=dry_run,
            audits_source_manifest=source_manifest,
            audits_observe_listing=observe_listing,
            audits_reconciliation_review=review_id,
            audits_source_receipt=receipt_for(source_entries, raw=source_manifest)
            if source_entries is not None
            else None,
        )

        _ensure_db_sessionlocal()
        assert SessionLocal is not None  # for type-checkers

        from .exclusion import enter_domain  # imports models; keep CLI import cheap

        try:
            ownership = enter_domain(SessionLocal, domain, dry_run)
        except Exception:
            logger.error("Domain ownership unavailable; no handler started", extra={"domain": domain})
            # Visible in the run summary and freshness checks, like a budget drop.
            _record_not_run(
                [domain],
                "not run: domain ownership unavailable; reconcile retained execution",
                {"ownership_refused": True},
                dry_run=dry_run,
                reason="unavailable domain ownership",
            )
            status = 1
            continue
        # The observation starts once ownership is held, so acquisition latency
        # never counts against the claim/observation timing check.
        started_at = datetime.now(timezone.utc)
        context.ownership = ownership

        retention_scope = None
        try:
            from services.receipt_retention import RetentionScope
            retention_scope = RetentionScope()
            with SessionLocal() as session:
                try:
                    # Create ingestion job record
                    from models import IngestionJob, IngestionStatus

                    job = IngestionJob(
                        domain=domain,
                        status=IngestionStatus.RUNNING,
                        dry_run=dry_run,
                        started_at=started_at,
                        items_processed=0,
                        items_created=0,
                        items_updated=0,
                        errors=[],
                        meta={
                            "since": since.isoformat() if since else None,
                            "seeding_claim_id": str(ownership.identity),
                            **(
                                {"audit_source_scope": context.audits_source_receipt}
                                if context.audits_source_receipt is not None
                                else {}
                            ),
                        },
                    )
                    session.add(job)
                    session.flush()
                    job_id = job.id
                    # Commit the RUNNING record immediately so it survives a
                    # later session.rollback() (e.g. on DomainTimeoutError or
                    # any other handler exception). Without this commit the
                    # job insert is inside the same transaction as the handler
                    # work, so rollback erases it and error_session.get(…)
                    # returns None, leaving no trace of the failed domain run.
                    session.commit()

                    context.job_id = job_id

                    # Per-domain timeout so one stuck domain (e.g. a stalled
                    # PDF parse in counties_budget) can't take down the whole
                    # `seed --all` run. Falls through to the except below,
                    # which rolls back the session, marks the job FAILED,
                    # and lets the outer loop move to the next domain.
                    #
                    # If a global budget is active, cap this domain's alarm at the
                    # time remaining so the in-flight domain can't push the run past
                    # the global deadline. `global_capped` records that the global
                    # budget (not this domain's own budget) is the binding limit, so
                    # a resulting timeout is treated as a clean stop, not a failure.
                    domain_budget = settings.domain_timeout_seconds
                    if deadline is not None:
                        remaining = int(deadline - time.monotonic())
                        if remaining < domain_budget:
                            domain_budget = max(1, remaining)
                            global_capped = True

                    with _domain_timeout(domain_budget):
                        result = handler(session=session, settings=settings, context=context)
                        discovery_only = _validate_domain_result(
                            result, domain=domain, dry_run=dry_run, started_at=started_at)
                    if context.audits_source_receipt is not None:
                        receipt = context.audits_source_receipt
                        if receipt["deferred"] or receipt["refused"]:
                            status = 1

                    if domain in {"national_budget", "revenue_by_source", "audits", "pending_bills"}:
                        from .native_report_authority import lock_native_domain
                        lock_native_domain(session, domain)
                    # Update job with results
                    job.finished_at = datetime.now(timezone.utc)
                    job.items_processed = result.items_processed
                    job.items_created = result.items_created
                    job.items_updated = result.items_updated
                    job.errors = result.errors
                    if result.metadata:
                        job.meta = dict(job.meta or {})
                        job.meta.update(result.metadata)

                    # Record WHERE the data came from. A domain that silently
                    # served a git-tracked fixture used to be indistinguishable
                    # from one that reached the publisher and found nothing new —
                    # that is how three domains stayed frozen for months while
                    # the nightly reported [OK] (see seeding/freshness.py).
                    provenance = freshness.get(domain)
                    job.meta = dict(job.meta or {})
                    # Running observations have an exact ownership shape.
                    # Add scheduling telemetry only after the handler returns.
                    job.meta["execution_plan"] = execution_plan
                    job.meta["source_mode"] = provenance.get("mode")
                    job.meta["receipt_retention"] = retention_scope.summary()
                    if provenance.get("reason"):
                        job.meta["source_fallback_reason"] = provenance["reason"]
                    if provenance.get("detail"):
                        job.meta["source_detail"] = provenance["detail"]
                    # What the publisher lists as its newest edition, when the domain
                    # discovers editions — read by seeding.edition_gates, which goes
                    # red when that is newer than what the database holds.
                    edition = freshness.get_publisher_edition(domain)
                    if edition:
                        job.meta["publisher_edition"] = edition
                    # Which reports it used, so a new release can start with them.
                    used = saved_reports.take()
                    if used:
                        job.meta[saved_reports.KEY] = used

                    if result.errors:
                        job.status = IngestionStatus.COMPLETED_WITH_ERRORS
                    elif provenance.get("mode") == freshness.FIXTURE and not freshness.is_curated_reference(
                        domain, provenance.get("mode"), provenance.get("reason")
                    ):
                        # Not an error, but NOT a clean success either: nothing
                        # authoritative was ingested. Surfacing it as
                        # completed_with_errors makes the nightly print [WARN]
                        # instead of [OK] without failing the whole run.
                        job.status = IngestionStatus.COMPLETED_WITH_ERRORS
                        served = (f"served from fixture, not the publisher "
                                  f"(reason={provenance.get('reason')})")
                        job.errors = list(job.errors or []) + [served]
                        freshness.explain_no_answer(domain, served)
                    else:
                        job.status = IngestionStatus.COMPLETED

                    from . import publisher_outage
                    silent = freshness.get_no_answer(domain)
                    if silent:
                        job.meta = {**(job.meta or {}), publisher_outage.KEY: silent}
                    # Explicit zero-work failure reports remain visible as
                    # completed_with_errors, but cannot certify CLI execution.
                    # A publisher that did not answer is not a failed command:
                    # its earlier rows stand, and the gates name the gap.
                    if (result.items_processed == 0 and not discovery_only
                            and not publisher_outage.kept_through_outage(job)):
                        status = 1

                    # Fixed-size skip/pending receipts reuse the existing job write.
                    # Disabled hooks import no social schema and open no reader.
                    from .generation_capabilities import skipped_generation
                    job.meta = {**(job.meta or {}), **skipped_generation(
                        domain, dry_run=dry_run, source_mode=provenance.get('mode'),
                        completed=job.status == IngestionStatus.COMPLETED)}

                    if dry_run:
                        finished_at_dry = datetime.now(timezone.utc)
                        # Keep the source/result receipts before rollback expires
                        # the ORM job. Dry-run jobs must retain failure telemetry.
                        dry_metadata = dict(job.meta or {})
                        dry_status = job.status
                        dry_errors = list(job.errors or [])
                        session.rollback()
                        logger.info(
                            "Dry run - rolled back all changes", extra={"domain": domain}
                        )
                        # The rollback above also undoes the in-flight job status
                        # update (job was committed as RUNNING before the handler
                        # ran). Persist the final status in a separate session so
                        # the record doesn't stay orphaned in RUNNING state.
                        if job_id:
                            try:
                                with SessionLocal() as status_session:
                                    dry_job = status_session.get(IngestionJob, job_id)
                                    if dry_job:
                                        dry_job.status = dry_status
                                        dry_job.finished_at = finished_at_dry
                                        dry_job.items_processed = result.items_processed
                                        dry_job.items_created = result.items_created
                                        dry_job.items_updated = result.items_updated
                                        dry_job.errors = dry_errors
                                        dry_job.meta = dry_metadata
                                        status_session.commit()
                            except Exception:  # pragma: no cover - best-effort
                                logger.warning(
                                    "Failed to update dry-run job status",
                                    extra={"domain": domain, "job_id": job_id},
                                    exc_info=True,
                                )
                    else:
                        session.commit()
                        logger.info(
                            "Committed changes", extra={"domain": domain, "job_id": job_id}
                        )

                # DomainTimeoutError is a BaseException (so fetchers' ``except
                # Exception`` can't swallow it), so catch it explicitly alongside
                # Exception here — the handler below already branches on its type.
                except (DomainTimeoutError, Exception) as exc:
                    session.rollback()
                    used = saved_reports.take()
                    stopped_meta = {saved_reports.KEY: used} if used else {}
                    # Did the time go on slow outside sites, or on our own work?
                    # The clock that ran out says which stretch of time to judge.
                    clock_start, waited_before = ((loop_start, loop_waited) if global_capped
                                                  else (domain_start, domain_waited))
                    outside = None if dry_run or not isinstance(exc, DomainTimeoutError) else _too_slow(
                        domain, waited=seconds_waited() - waited_before, elapsed=time.monotonic() - clock_start)
                    if outside:
                        stopped_meta.update(_too_slow_meta(domain, outside))

                    # A DomainTimeoutError raised because the *global* budget capped
                    # this domain's alarm is an expected, clean "out of time" stop —
                    # not a domain failure. Record it as non-fatal so the CI step
                    # stays green (and the validation job still runs), then stop the
                    # loop. A timeout from the domain's *own* budget falls through to
                    # the failure handling below, exactly as before.
                    if global_capped and isinstance(exc, DomainTimeoutError):
                        logger.warning(
                            "Global seed budget exhausted during '%s' (%.0fs elapsed); "
                            "stopping run cleanly",
                            domain,
                            time.monotonic() - loop_start,
                        )
                        if job_id:
                            try:
                                with SessionLocal() as budget_session:
                                    from models import IngestionJob, IngestionStatus

                                    stopped_job = budget_session.get(IngestionJob, job_id)
                                    if stopped_job:
                                        # FAILED, not completed_with_errors: this
                                        # domain did not refresh. As a [WARN] it
                                        # was not counted by the workflow's
                                        # exit-code check, so a truncated run
                                        # reported success.
                                        stopped_job.status = (IngestionStatus.COMPLETED_WITH_ERRORS if outside
                                                              else IngestionStatus.FAILED)
                                        stopped_job.finished_at = datetime.now(timezone.utc)
                                        stopped_job.meta = {**(stopped_job.meta or {}), **stopped_meta,
                                                            "execution_plan": execution_plan,
                                                            "receipt_retention": retention_scope.summary()}
                                        if context.audits_source_receipt is not None:
                                            stopped_job.meta = {
                                                **(stopped_job.meta or {}),
                                                "audit_source_scope": context.audits_source_receipt,
                                            }
                                        stopped_job.errors = [
                                            outside or "stopped: global seed budget exhausted"
                                        ]
                                        budget_session.commit()
                            except Exception:  # pragma: no cover - best-effort
                                pass
                        explained = _record_dropped_domains(
                            domains[index + 1 :],
                            total_budget,
                            time.monotonic() - loop_start,
                            waited=seconds_waited() - loop_waited,
                            execution_plan=execution_plan,
                        )
                        if not (outside and explained):
                            status = 1
                        # Stop only after this domain's ownership is settled
                        # below; the timeout unwound its handler in this thread.
                        budget_exhausted = True
                    else:
                        logger.exception(
                            "Domain run failed", extra={"domain": domain, "error": outside or str(exc)}
                        )
                        if not outside:
                            status = 1

                        # Try to update job status even on failure
                        if job_id:
                            try:
                                with SessionLocal() as error_session:
                                    from models import IngestionJob, IngestionStatus

                                    failed_job = error_session.get(IngestionJob, job_id)
                                    if failed_job:
                                        finished = datetime.now(timezone.utc)
                                        if domain == "opendata" and context.knbs_discovery is not None:
                                            receipt = _knbs_failed_check(error_session, context.knbs_discovery)
                                            failed_job.meta = {**(failed_job.meta or {}), "release_discovery_failure": receipt}
                                        failed_job.status = (IngestionStatus.COMPLETED_WITH_ERRORS if outside
                                                             else IngestionStatus.FAILED)
                                        failed_job.finished_at = finished
                                        failed_job.errors = [outside or str(exc)]
                                        failed_job.meta = {**(failed_job.meta or {}), **stopped_meta,
                                                           "execution_plan": execution_plan,
                                                           "receipt_retention": retention_scope.summary()}
                                        if context.audits_source_receipt is not None:
                                            failed_job.meta = {
                                                **(failed_job.meta or {}),
                                                "audit_source_scope": context.audits_source_receipt,
                                            }
                                        # A run that discovered a newer edition and then
                                        # failed is the case the edition gate exists
                                        # for; keep what it saw.
                                        edition = freshness.get_publisher_edition(domain)
                                        if edition:
                                            failed_job.meta = {
                                                **(failed_job.meta or {}),
                                                "publisher_edition": edition,
                                            }
                                        error_session.commit()
                            except Exception:  # pragma: no cover
                                pass

                        result = DomainRunResult.empty(
                            domain=domain,
                            dry_run=dry_run,
                            started_at=started_at,
                        ).with_error(outside or str(exc))

            # Facts and the native observation are committed and their session
            # closed before the optional generated-draft transaction can begin.
            retention_scope.close()
            from .generation_capabilities import capability
            generation = capability(domain)
            if (not dry_run and (generation.financial or generation.reports) and job_id is not None
                    and result is not None and not result.errors
                    and freshness.get(domain).get("mode") == freshness.LIVE
                    and os.environ.get("SOCIAL_GENERATION_HOOK_ENABLED", "false") != "false"):
                _post_commit_generation(SessionLocal, domain=domain, ingestion_id=job_id, dry_run=dry_run,
                    **({'deadline':deadline} if deadline is not None else {}))

            # Session closure and a coherent persisted observation are required.
            # A process exit or an expired connection/lease cannot reach this ack.
            ownership.acknowledge(job_id)
        except Exception:
            logger.error("Execution unverified; domain ownership retained", extra={"domain": domain})
            status = 1
        finally:
            if retention_scope is not None:
                retention_scope.close()
            try:
                ownership.close()
            except Exception:
                logger.error("Execution connection lost; inspect retained ownership", extra={"domain": domain})
                status = 1
        if budget_exhausted:
            break

        finished_at = datetime.now(timezone.utc)
        if result is None:
            result = DomainRunResult.empty(
                domain=domain,
                dry_run=dry_run,
                started_at=started_at,
                finished_at=finished_at,
            )
        else:
            result = result.model_copy(update={"finished_at": finished_at})

        logger.info("Domain run completed", extra=result.model_dump())

    return status


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Database seeding utilities")
    subparsers = parser.add_subparsers(dest="command")

    seed_parser = subparsers.add_parser(
        "seed", help="Run seeding for one or more domains"
    )
    seed_parser.add_argument(
        "--domain", action="append", help="Domain to seed (repeatable)"
    )
    seed_parser.add_argument(
        "--all", action="store_true", help="Run every registered domain"
    )
    seed_parser.add_argument(
        "--dry-run",
        action=argparse.BooleanOptionalAction,
        default=None,
        help="Avoid committing database changes (overrides default)",
    )
    seed_parser.add_argument(
        "--since",
        help="ISO timestamp or YYYY-MM-DD to limit ingestion to recent records",
    )
    seed_parser.add_argument(
        "--audits-source-manifest",
        type=Path,
        help="Restrict audits to an exact reviewed five-edition readiness or four-edition catalogue manifest (not live approval)",
    )
    seed_parser.add_argument(
        "--audits-observe-listing",
        action="store_true",
        help="Observe current county year pages and verify adopted unselected volumes; requires bounded manifest",
    )
    seed_parser.add_argument(
        "--audits-reconciliation-review",
        choices=("oag-2542-20261026",),
        help="Apply only this source-checked repair receipt; never a nightly default",
    )
    seed_parser.add_argument(
        "--fair-progress", action="store_true",
        help="Admit least-recently entered live legacy domains first within the same budget",
    )
    seed_parser.add_argument(
        "--config",
        type=Path,
        help="Optional path to .env file providing environment configuration",
    )

    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    if args.command != "seed":
        parser.print_help()
        return 1

    if getattr(args, "config", None):
        load_dotenv(dotenv_path=args.config, override=True)
    else:
        load_dotenv(override=False)

    settings = get_settings()
    return run_seed_command(args, settings)


if __name__ == "__main__":  # pragma: no cover - CLI entrypoint
    sys.exit(main())
