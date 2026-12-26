"""IMF World Economic Outlook seeding domain.

Fetches a small bundle of Kenya-focused macro indicators from the IMF
DataMapper API or its reviewed WEO workbook and retains changed cohorts in
``imf_weo_observations``.

Powers ``/api/v1/debt/broader`` — the dashboard card that shows IMF's
general-government gross debt alongside CBK's central-government figure.

Runs as part of nightly seeding. Unchanged content inserts no observation rows;
a genuine revision retains a complete country cohort for the existing readers.
The retained ``vintage`` is acquisition time, not a confirmed publisher edition.
Successful live checks separately record the retained-cohort pointer in the
ingestion job, including when the observations did not change.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone

import httpx
from sqlalchemy.orm import Session

from ... import publisher_outage
from ...config import SeedingSettings
from ...freshness import mark_fixture, mark_live
from ...http_client import create_http_client
from ...registries import register_domain
from ...types import DomainRunContext, DomainRunResult
from . import fetcher, parser, writer

logger = logging.getLogger("seeding.imf_weo")


@register_domain("imf_weo")
def run(
    session: Session, settings: SeedingSettings, context: DomainRunContext
) -> DomainRunResult:
    started_at = datetime.now(timezone.utc)
    errors: list[str] = []
    release = None

    with create_http_client(settings) as client:
        try:
            try:
                payload = fetcher.fetch_imf_weo(client, settings)
            except httpx.HTTPStatusError as exc:
                if exc.response.status_code not in (404, 410, 429):
                    raise
                release, payload = fetcher.fetch_reviewed_workbook(client)
                mark_live("imf_weo", detail=f"IMF WEO workbook {release.published_at}, four reviewed Kenya series")
        except Exception as exc:
            # Swallow — IMF being down is not a reason to fail the
            # whole seeding run. Other indicators are independent.
            logger.warning("IMF WEO fetch failed: %s", exc)
            mark_fixture("imf_weo", reason=f"imf_api_unreachable({type(exc).__name__})",
                         detail="No publisher cohort was acquired. Previously stored rows were retained.")
            publisher_outage.note("imf_weo", exc, error=str(exc))
            return (
                DomainRunResult.empty(
                    domain="imf_weo", dry_run=context.dry_run, started_at=started_at
                )
                .with_error(str(exc))
                .model_copy(update={"finished_at": datetime.now(timezone.utc)})
            )

    # Restrict to the countries we actually want in the DB. IMF's
    # DataMapper returns the global dataset regardless of URL filter,
    # which would otherwise flood us with ~200 countries and aggregate
    # codes (some of which exceed VARCHAR(3)).
    records = parser.parse_imf_weo(
        payload, vintage=started_at, only_countries=fetcher.COUNTRIES,
        source=release.source if release else "imf_datamapper",
        actual_years=release.actual_years if release else None,
    )
    stats = writer.persist_imf_weo(session, records, context)
    errors.extend(stats.errors)

    return DomainRunResult(
        domain="imf_weo",
        started_at=started_at,
        finished_at=datetime.now(timezone.utc),
        items_processed=stats.processed,
        items_created=stats.created,
        items_updated=stats.updated,
        dry_run=context.dry_run,
        errors=errors,
        metadata={
            "skipped": stats.skipped,
            "snapshot_rows_inserted": stats.snapshot_rows_inserted,
            "imf_retained_vintages": stats.retained_vintages,
            "snapshot_time_kind": "changed_acquisition_not_publisher_release",
            "indicators": list(fetcher.INDICATORS),
            "countries": list(fetcher.COUNTRIES),
            "publisher_workbook_url": release.url if release else None,
            "publisher_workbook_sha256": release.sha256 if release else None,
            "publisher_released_at": release.published_at if release else None,
        },
    )


__all__ = ["run"]
