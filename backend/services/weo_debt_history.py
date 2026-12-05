"""Join reviewed publisher metadata to an exact retained Kenya ratio snapshot."""

from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal
from hashlib import sha256

from models import ImfWeoObservation


@dataclass(frozen=True)
class ReviewedRelease:
    dataset_id: str
    published_at: str
    actual_year: int | None
    workbook_url: str
    workbook_sha256: str
    worksheet: str
    series_row: int
    datamapper_snapshots: dict[datetime, str]


# All 34 DataMapper ratios match Countries!AV7698:CC7698 at DataMapper's
# one-decimal precision. Bind the digest to the exact retained acquisition
# receipts, as the DataMapper response does not identify a publisher edition.
# Verification: docs/verification/redesign/w3-debt-gdp-context/README.md.
_RATIO_DIGEST = '83b55b62b95c947550409c98c2e68c3bd6d4822dd70bc646aee9d437e4db0427'
REVIEWED_RELEASE = ReviewedRelease(
    dataset_id='IMF.RES:WEO(9.0.0)',
    published_at='2026-10-13T02:00:00Z',
    actual_year=2025,
    workbook_url=(
        'https://data.imf.org/-/media/iData/External-Storage/Documents/'
        '0FA3DC49A04D446E9D69DBEB29979E1C/en/WEOOct2026all.xlsx'
    ),
    workbook_sha256='2aa4f70a05931197b41ed7e0202dc56eee8d816858ac14521e4f8f5dbc38696c',
    worksheet='Countries',
    series_row=7698,
    datamapper_snapshots={
        datetime.fromisoformat('2026-10-27T04:38:48.017247+00:00'): _RATIO_DIGEST,
        datetime.fromisoformat('2026-11-23T02:21:39.918793+00:00'): _RATIO_DIGEST,
    },
)


def ratio_digest(ratios: dict[int, Decimal]) -> str:
    """Fingerprint the year and full stored Numeric(20,4) value of each ratio."""
    content = '\n'.join(f'{year}:{value:.4f}' for year, value in sorted(ratios.items()))
    return sha256(content.encode('ascii')).hexdigest()


def qualified_weo_debt_history(
    rows: list[ImfWeoObservation], headline: tuple[float, int, str]
) -> dict | None:
    release = REVIEWED_RELEASE
    headline_value, headline_year, headline_vintage = headline
    cutoff = release.actual_year
    if cutoff is None or headline_year != cutoff:
        return None

    # SQLite omits the UTC offset carried by production PostgreSQL timestamps.
    acquired = datetime.fromisoformat(headline_vintage)
    if acquired.tzinfo is None:
        acquired = acquired.replace(tzinfo=timezone.utc)
    expected_digest = release.datamapper_snapshots.get(acquired)
    if expected_digest is None or {row.source for row in rows} != {'imf_datamapper'}:
        return None

    ratios = {row.year: row.value for row in rows if row.value is not None}
    if any(not value.is_finite() or value < 0 for value in ratios.values()):
        return None
    if ratio_digest(ratios) != expected_digest:
        return None

    observed = {year: round(float(value), 1) for year, value in ratios.items() if year <= cutoff}
    if len(observed) < 2 or observed.get(cutoff) != headline_value:
        return None
    return {
        'series': 'KEN.GGXWDG_NGDP.A',
        'unit': 'percent',
        'latest_actual_year': cutoff,
        'acquired_at': headline_vintage,
        'reporting_period': 'calendar_year_average_of_fiscal_years',
        'coverage': 'central_government',
        'release': {
            'dataset_id': release.dataset_id,
            'published_at': release.published_at,
            'url': release.workbook_url,
            'sha256': release.workbook_sha256,
            'locator': {
                'worksheet': release.worksheet,
                'series_row': release.series_row,
                'actual_year_cell': f'P{release.series_row}',
                'reporting_period_cell': f'S{release.series_row}',
                'methodology_cell': f'O{release.series_row}',
                'coverage_cell': f'Y{release.series_row}',
            },
        },
        'points': [{'year': year, 'value': observed.get(year)} for year in range(min(observed), cutoff + 1)],
    }
