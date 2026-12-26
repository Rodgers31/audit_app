"""National debt seeding domain."""

from __future__ import annotations

import logging
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from ... import freshness, publisher_outage
from ...config import SeedingSettings
from ...http_client import create_http_client
from ...registries import register_domain
from ...types import DomainRunContext, DomainRunResult
from . import fetcher, instrument_writer, parser, writer

logger = logging.getLogger("seeding.national_debt")


@register_domain("national_debt")
def run(
    session: Session, settings: SeedingSettings, context: DomainRunContext
) -> DomainRunResult:
    """
    Execute national debt seeding domain.

    Fetches debt data from National Treasury bulletins and populates
    the loans table with government debt records.

    Args:
        session: Database session
        settings: Seeding configuration
        context: Domain execution context

    Returns:
        Result with metrics and errors
    """
    started_at = datetime.now(timezone.utc)
    errors: list[str] = []

    with create_http_client(settings) as client:
        auction_store = getattr(client, "receipt_store", None)
        try:
            payload = fetcher.fetch_debt_payload(client, settings)
        except fetcher.DebtRegisterIncomplete as exc:
            # Not a fetch failure — the fetch worked and the register was
            # REFUSED, because publishing it would have put the fixture's
            # external rows (~13.34T) on the page instead of the gated
            # register's ~12.22T. Return before the writer so nothing is
            # touched and the previous seed's rows stand.
            logger.error("Refusing to publish the debt register: %s", exc)
            refusal = f"Register refused, nothing written: {exc}"
            publisher_outage.note("national_debt", exc, error=refusal)
            return DomainRunResult(
                domain="national_debt",
                started_at=started_at,
                finished_at=datetime.now(timezone.utc),
                items_processed=0,
                items_created=0,
                items_updated=0,
                errors=[refusal],
            )
        except Exception as exc:
            logger.exception("Failed to fetch debt payload", extra={"error": str(exc)})
            return DomainRunResult(
                domain="national_debt",
                started_at=started_at,
                finished_at=datetime.now(timezone.utc),
                items_processed=0,
                items_created=0,
                items_updated=0,
                errors=[f"Fetch failed: {exc}"],
            )

    try:
        records = parser.parse_debt_payload(payload)
    except Exception as exc:
        logger.exception("Failed to parse debt payload", extra={"error": str(exc)})
        return DomainRunResult(
            domain="national_debt",
            started_at=started_at,
            finished_at=datetime.now(timezone.utc),
            items_processed=0,
            items_created=0,
            items_updated=0,
            errors=[f"Parse failed: {exc}"],
        )

    try:
        if settings.live_pdf_fetch_enabled and len(records) != len(payload.get("loans", ())):
            raise writer.DomesticAdmissionError("The live debt payload lost a row during parsing")
        write = writer.write_verified_debt_records if settings.live_pdf_fetch_enabled else writer.write_fixture_debt_records
        options = {"auction_store": auction_store} if settings.live_pdf_fetch_enabled else {}
        created, updated = write(
            session,
            records,
            dataset_id="national-debt",
            job_id=context.job_id,
            **options,
        )
    except writer.DomesticAdmissionError as exc:
        freshness.mark_refused("national_debt", reason="cbk_domestic_not_admitted", detail=str(exc))
        logger.warning("Refusing to publish national debt: %s", exc)
        refusal = f"Register refused, nothing written: {exc}"
        freshness.explain_no_answer("national_debt", refusal)
        return DomainRunResult(
            domain="national_debt",
            started_at=started_at,
            finished_at=datetime.now(timezone.utc),
            items_processed=0,
            items_created=0,
            items_updated=0,
            errors=[refusal],
        )
    except Exception as exc:
        logger.exception("Failed to write debt records", extra={"error": str(exc)})
        return DomainRunResult(
            domain="national_debt",
            started_at=started_at,
            finished_at=datetime.now(timezone.utc),
            items_processed=len(records),
            items_created=0,
            items_updated=0,
            errors=[f"Write failed: {exc}"],
        )

    # ── Instrument register ───────────────────────────────────────
    # Written to its own table, never merged into `loans`. It is a maturity
    # and coupon profile covering ~60% of the published bond stock, so a row
    # here must not reach any code that sums a debt total.
    #
    # Without it, the loans and timeline figures above stand on their own and
    # the list stored last time stays, under its own date. So a table that did
    # not arrive is a gap the run reports (PARTIAL), not an error: an error in
    # any domain stops the night from refreshing the pages. One that arrived
    # and could not be written is still an error.
    register = payload.get("bond_register")
    if register:
        try:
            # SAVEPOINT, not a bare try/except. The register write shares the
            # caller's transaction: querying a table that does not exist yet
            # (pre-migration) leaves the whole transaction aborted, so the CLI's
            # later commit fails and rolls back the loan updates that DID
            # succeed. A non-database failure part-way through would otherwise
            # commit a partial register. Rolling back to the savepoint confines
            # the damage to the register and leaves the session usable.
            with session.begin_nested():
                counts = instrument_writer.write_bond_register(session, register)
            logger.info(
                "Bond register: %d created, %d updated, %d removed "
                "(%d ISIN(s) withheld as ambiguous)",
                counts["created"], counts["updated"], counts["deleted"],
                len(register.get("withheld_isins") or {}),
            )
        except Exception as exc:
            logger.exception("Failed to write bond register")
            errors.append(f"Bond register write failed: {exc}")
            # begin_nested() has already rolled back to the savepoint; make
            # sure the outer transaction is usable for the caller's commit.
            if not session.is_active:
                session.rollback()
    else:
        # The fetch failed, or the coverage gate quarantined it. The warnings
        # above say which.
        missing = "Bond register absent: CBK table fetch failed or coverage gate quarantined it (see earlier warnings)"
        if freshness.get("national_debt").get("mode") == freshness.LIVE:
            freshness.mark_partial("national_debt", reason="bond_register_unavailable", detail=missing)
        else:
            errors.append(missing)

    finished_at = datetime.now(timezone.utc)
    logger.info(
        f"National debt seeding complete: {created} created, {updated} updated in "
        f"{(finished_at - started_at).total_seconds():.1f}s"
    )

    return DomainRunResult(
        domain="national_debt",
        started_at=started_at,
        finished_at=finished_at,
        items_processed=len(records),
        items_created=created,
        items_updated=updated,
        errors=errors,
    )
