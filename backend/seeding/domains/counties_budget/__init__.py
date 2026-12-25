"""County budget seeding domain."""

from __future__ import annotations

import logging
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from ...config import SeedingSettings
from ...http_client import create_http_client
from ...freshness import REFUSED, explain_no_answer
from ...freshness import get as data_source
from ...registries import register_domain
from ...types import DomainRunContext, DomainRunResult
from . import fetcher, parser, writer
from .formula_rows import remove_formula_rows

logger = logging.getLogger("seeding.counties_budget")


@register_domain("counties_budget")
def run(
    session: Session, settings: SeedingSettings, context: DomainRunContext
) -> DomainRunResult:
    started_at = datetime.now(timezone.utc)
    errors: list[str] = []
    # First, and whatever happens to the fetch: these rows are not the
    # publisher's, so a night without the publisher is no reason to keep them.
    formula_rows = remove_formula_rows(session, dry_run=context.dry_run)

    with create_http_client(settings) as client:
        try:
            payload = fetcher.fetch_budget_payload(client, settings)
        except Exception as exc:  # pragma: no cover - network failure path
            logger.exception(
                "Failed to fetch budget payload", extra={"error": str(exc)}
            )
            explain_no_answer("counties_budget", str(exc))
            return (
                DomainRunResult.empty(
                    domain="counties_budget",
                    dry_run=context.dry_run,
                    started_at=started_at,
                )
                .with_error(str(exc))
                .model_copy(update={"finished_at": datetime.now(timezone.utc),
                                    "metadata": {"formula_rows_removed": formula_rows}})
            )

    source = data_source("counties_budget")
    if not payload and source.get("mode") == REFUSED:
        unread = (
            f"No county budgets were read ({source.get('reason')}: {source.get('detail') or 'no detail'}). "
            "The published ones are unchanged."
        )
        errors.append(unread)
        explain_no_answer("counties_budget", unread)
    records = parser.parse_budget_payload(payload)
    stats = writer.persist_budget_records(session, records, settings, context)
    errors.extend(stats.errors)

    finished_at = datetime.now(timezone.utc)

    return DomainRunResult(
        domain="counties_budget",
        started_at=started_at,
        finished_at=finished_at,
        items_processed=stats.processed,
        items_created=stats.created,
        items_updated=stats.updated,
        dry_run=context.dry_run,
        errors=errors,
        metadata={
            "formula_rows_removed": formula_rows,
            "verified_qualification": stats.qualification,
            "skipped": stats.skipped,
            "superseded": stats.superseded,
            "source_urls": sorted({record.source_url for record in records if record.source_url}),
            "revenue_coverage": [
                {"county": record.entity_name, "period": record.period_label,
                 "source_url": record.source_url, "artifact_sha256": record.artifact_sha256,
                 **record.revenue_coverage}
                for record in records if record.revenue_coverage is not None
            ],
        },
    )


__all__ = ["run"]
