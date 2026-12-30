"""Join reviewed publisher metadata to an exact retained Kenya ratio snapshot."""

from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal
from hashlib import sha256

from sqlalchemy import select

from models import ImfWeoObservation
from services.weo_releases import APRIL_2026, OCTOBER_2026, WORKBOOK_RELEASES, matches_workbook_cohort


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
    workbook_source: str | None = None
    workbook_ratio_digest: str | None = None


# All 34 DataMapper ratios match Countries!AV7698:CC7698 at DataMapper's
# one-decimal precision. Bind the digest to the exact retained acquisition
# receipts, as the DataMapper response does not identify a publisher edition.
# Verification: docs/verification/redesign/w3-debt-gdp-context/README.md.
_RATIO_DIGEST = '83b55b62b95c947550409c98c2e68c3bd6d4822dd70bc646aee9d437e4db0427'
REVIEWED_RELEASE = ReviewedRelease(
    dataset_id='IMF.RES:WEO(9.0.0)',
    published_at='2026-10-13T02:00:00Z',
    actual_year=2025,
    workbook_url=OCTOBER_2026.url,
    workbook_sha256=OCTOBER_2026.sha256,
    workbook_source=OCTOBER_2026.source,
    workbook_ratio_digest=OCTOBER_2026.ratio_digest,
    worksheet='Countries',
    series_row=7698,
    datamapper_snapshots={
        datetime.fromisoformat('2026-10-27T04:38:48.017247+00:00'): _RATIO_DIGEST,
        datetime.fromisoformat('2026-11-23T02:21:39.918793+00:00'): _RATIO_DIGEST,
    },
)


APRIL_REVIEWED_RELEASE = ReviewedRelease(
    dataset_id='IMF.RES:WEO(9.0.0)',
    published_at=APRIL_2026.published_at,
    actual_year=APRIL_2026.actual_years['GGXWDG_NGDP'],
    workbook_url=APRIL_2026.url,
    workbook_sha256=APRIL_2026.sha256,
    worksheet='Countries',
    series_row=7698,
    datamapper_snapshots={},
    workbook_source=APRIL_2026.source,
    workbook_ratio_digest=APRIL_2026.ratio_digest,
)


def weo_debt_basis(verified_kenya_coverage: bool) -> str:
    if verified_kenya_coverage:
        return "IMF Kenya Central Government Gross Debt, % of GDP"
    return "IMF General Government Gross Debt, % of GDP"


def ratio_digest(ratios: dict[int, Decimal]) -> str:
    """Fingerprint the year and full stored Numeric(20,4) value of each ratio."""
    content = '\n'.join(f'{year}:{value:.4f}' for year, value in sorted(ratios.items()))
    return sha256(content.encode('ascii')).hexdigest()


def _as_utc(value: datetime) -> datetime:
    # SQLite omits the UTC offset carried by PostgreSQL timestamps.
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def reviewed_ratio_release(rows: list[ImfWeoObservation], vintage: datetime) -> ReviewedRelease | None:
    acquired = _as_utc(vintage)
    sources = {row.source for row in rows}
    ratios = {row.year: row.value for row in rows if row.value is not None}
    if any(not isinstance(value, Decimal) or not value.is_finite() or value < 0 for value in ratios.values()):
        return None
    digest = ratio_digest(ratios)
    # The provider dataset ID is shared by these two editions.
    for release in (REVIEWED_RELEASE, APRIL_REVIEWED_RELEASE):
        if release.actual_year is None or release.actual_year not in ratios:
            continue
        if sources == {'imf_datamapper'} and release.datamapper_snapshots.get(acquired) == digest:
            return release
        if sources == {release.workbook_source} and release.workbook_ratio_digest == digest:
            if acquired >= datetime.fromisoformat(release.published_at):
                return release
    return None


def kenya_debt_ratios():
    observation = ImfWeoObservation
    return select(observation).where(
        observation.country_code == 'KEN', observation.indicator == 'GGXWDG_NGDP',
    )


def reviewed_weo_snapshot(db):
    """Select the latest reviewed publisher edition before considering acquisition order."""
    observation = ImfWeoObservation
    for release in (REVIEWED_RELEASE, APRIL_REVIEWED_RELEASE):
        # One candidate is enough to handle ordinary publication. The bounded
        # scan also retains the preceding verified capture after a bad import.
        book_candidates = db.scalars(
            kenya_debt_ratios().with_only_columns(observation.vintage)
            .where(observation.source == release.workbook_source)
            .distinct().order_by(observation.vintage.desc()).limit(8)
        ).all()
        candidates = sorted(set(map(_as_utc, book_candidates)) | release.datamapper_snapshots.keys(),
                            reverse=True)
        for acquired in candidates:
            rows = db.scalars(kenya_debt_ratios().where(observation.vintage == acquired)
                              .order_by(observation.year)).all()
            if reviewed_ratio_release(rows, acquired) != release:
                continue
            if rows[0].source != 'imf_datamapper':
                workbook, = [book for book in WORKBOOK_RELEASES if book.source == rows[0].source]
                complete = db.execute(select(
                    observation.indicator, observation.year, observation.value, observation.is_projection,
                ).where(observation.country_code == 'KEN', observation.vintage == acquired,
                        observation.source == workbook.source)).all()
                if not matches_workbook_cohort(workbook, complete):
                    continue
            return rows[0].vintage, rows
    return None


def release_reference(release: ReviewedRelease) -> dict:
    return {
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
    }


def qualified_weo_debt_history(
    rows: list[ImfWeoObservation], headline: tuple[float, int, str]
) -> dict | None:
    headline_value, headline_year, headline_vintage = headline
    release = reviewed_ratio_release(rows, datetime.fromisoformat(headline_vintage))
    if release is None or headline_year != release.actual_year:
        return None
    cutoff = release.actual_year
    observed = {row.year: round(float(row.value), 1) for row in rows
                if row.value is not None and row.year <= cutoff}
    if len(observed) < 2 or observed.get(cutoff) != headline_value:
        return None
    return {
        'series': 'KEN.GGXWDG_NGDP.A',
        'unit': 'percent',
        'latest_actual_year': cutoff,
        'acquired_at': headline_vintage,
        'reporting_period': 'calendar_year_average_of_fiscal_years',
        'coverage': 'central_government',
        'release': release_reference(release),
        'points': [{'year': year, 'value': observed.get(year)} for year in range(min(observed), cutoff + 1)],
    }
