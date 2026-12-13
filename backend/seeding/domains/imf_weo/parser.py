"""Parse IMF DataMapper JSON into ``ImfWeoObservation`` row dicts.

Input shape (per indicator):
    {"values": {"GGXWDG_NGDP": {"KEN": {"2024": 67.3, "2025": 69.3, ...}}}}

Output: a flat list of dicts suitable for bulk upsert:
    [
      {
        "country_code": "KEN",
        "indicator": "GGXWDG_NGDP",
        "year": 2024,
        "value": 67.3,
        "is_projection": False,
        "vintage": <datetime>,
        "source": "imf_datamapper",
      },
      ...
    ]

Workbook rows use the publisher's latest actual year per series. The
unversioned DataMapper feed retains its historical acquisition-year flag
for legacy callers until a reviewed publisher cohort is available.
"""

from __future__ import annotations

import logging
import math
from datetime import datetime
from typing import Any, Dict, Iterable, List, Mapping, Optional

logger = logging.getLogger("seeding.imf_weo.parser")


def parse_imf_weo(
    payload: Dict[str, Dict[str, Any]],
    vintage: datetime,
    only_countries: Optional[Iterable[str]] = None,
    *,
    source: str = "imf_datamapper",
    actual_years: Mapping[str, int] | None = None,
) -> List[Dict[str, Any]]:
    """Flatten IMF responses into per-(country, indicator, year) rows.

    IMF's DataMapper REST API ignores the country filter in the URL
    and returns the ENTIRE dataset — all ~190 ISO3 countries plus
    regional aggregates like ``WEOWORLD`` (8 chars), ``ADVEC`` (5),
    ``EURO`` (4), ``EU`` (2), etc. We only store the countries listed
    in ``only_countries`` and silently drop everything else, so the
    table stays scoped to what the app displays and ``VARCHAR(3)`` is
    sufficient for ISO3 codes. ``None`` means "store everything".
    """
    rows: List[Dict[str, Any]] = []
    allowed: Optional[set[str]] = (
        {c.upper() for c in only_countries} if only_countries is not None else None
    )
    for indicator, response in payload.items():
        actual_year = vintage.year - 1 if actual_years is None else actual_years[indicator]
        values = response.get("values", {}).get(indicator, {})
        if not isinstance(values, dict):
            logger.warning(
                "IMF response for %s has unexpected shape; skipping", indicator
            )
            continue
        for country_code, year_vals in values.items():
            if allowed is not None and country_code.upper() not in allowed:
                continue
            if not isinstance(year_vals, dict):
                continue
            for year_str, raw in year_vals.items():
                try:
                    year = int(year_str)
                except (TypeError, ValueError):
                    continue
                value = _coerce_numeric(raw)
                rows.append(
                    {
                        "country_code": country_code,
                        "indicator": indicator,
                        "year": year,
                        "value": value,
                        "is_projection": year > actual_year,
                        "vintage": vintage,
                        "source": source,
                    }
                )
    return rows


def _coerce_numeric(raw: Any) -> float | None:
    """Only an explicit publisher null is missing; malformed is a refusal."""
    if raw is None:
        return None
    if isinstance(raw, bool):
        raise ValueError('Boolean is not an IMF numeric observation')
    try:
        value = float(raw)
    except (TypeError, ValueError, OverflowError) as exc:
        raise ValueError('Malformed IMF numeric observation') from exc
    if not math.isfinite(value):
        raise ValueError('Non-finite IMF numeric observation')
    return value


__all__ = ["parse_imf_weo"]
