"""Acquire the national WDI population series. County census has its own loader."""

from datetime import datetime, timezone
import logging

from ...config import SeedingSettings
from ...freshness import mark_partial, mark_refused
from ...http_client import SeedingHttpClient
from .parser import PopulationRecord
from .wdi import TOTAL_INDICATOR, WDI_BASE, WDI_INDICATORS, parse_wdi_population

logger = logging.getLogger("seeding.population.fetcher")


def fetch_population_payload(
    client: SeedingHttpClient, settings: SeedingSettings
) -> list[PopulationRecord]:
    if not settings.enrich_with_worldbank:
        mark_refused("population", reason="worldbank_disabled")
        return []

    fields = {}
    release = None
    reference_year = datetime.now(timezone.utc).year
    for indicator, field in WDI_INDICATORS.items():
        try:
            response = client.get(
                f"{WDI_BASE}/{indicator}",
                params={
                    "format": "json",
                    "per_page": "50",
                    "date": f"2010:{reference_year}",
                },
                cache=False,
                max_seconds=20,
                max_bytes=256 * 1024,
                allowed_hosts={"api.worldbank.org"},
            )
            captured_release, series = parse_wdi_population(response, client, indicator)
            if indicator == TOTAL_INDICATOR:
                if not series:
                    raise ValueError(
                        "World Bank supplied no national population observations"
                    )
                release = captured_release
            if captured_release == release:
                fields[field] = series
        except Exception as exc:
            logger.warning(
                "Population response refused for %s: %s", indicator, type(exc).__name__
            )
            if indicator == TOTAL_INDICATOR:
                mark_refused(
                    "population", reason="worldbank_population_response_refused"
                )
                return []

    totals = fields["total_population"]
    records = []
    for year, total in totals.items():
        components = {
            field: int(series[year])
            for field, series in fields.items()
            if field != "total_population" and year in series
        }
        if sum(components.values()) > total:
            components = {}
        records.append(
            PopulationRecord(
                level="national",
                entity_slug=None,
                entity_name="Kenya",
                year=year,
                total_population=int(total),
                **components,
                evidence={
                    field: fields[field].evidence[year][0]
                    for field in ("total_population", *components)
                },
            )
        )
    mark_partial(
        "population",
        reason="census_not_yet_loaded",
        detail=f"World Bank SP.POP.TOTL national series for {len(records)} year(s)",
    )
    return records
