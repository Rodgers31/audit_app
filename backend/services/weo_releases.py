"""Reviewed, byte-pinned WEO editions for the four native Kenya series."""

from dataclasses import dataclass
from hashlib import sha256
from typing import Mapping


@dataclass(frozen=True)
class WorkbookRelease:
    published_at: str
    url: str
    size: int
    sha256: str
    source: str
    actual_years: Mapping[str, int]
    ratio_digest: str
    cohort_digest: str


_DATA_PATH = 'https://data.imf.org/-/media/iData/External-Storage/Documents/'
APRIL_2026 = WorkbookRelease(
    published_at='2026-04-14T13:00:00Z',
    url=_DATA_PATH + '2F78EE59F79143A7921E5E203D3AAA80/en/WEOApr2026all.xlsx',
    size=5_585_205,
    sha256='b29239cb48f8b895d1e526070c4fde01147bc8f6bd3b86f636363bb6bd87fe7a',
    source='imf_weo_workbook_2026_04',
    actual_years={'NGDP_RPCH': 2024, 'NGDPD': 2024, 'GGXCNL_NGDP': 2025, 'GGXWDG_NGDP': 2025},
    ratio_digest='13809fc942a280eb9000b10e21e133454048773470c29095d64617aca44db78b',
    cohort_digest='3deab54c8317753663dbfcb89427ad242f72a6b18d5d50a41db4631716298614',
)
OCTOBER_2026 = WorkbookRelease(
    published_at='2026-10-13T02:00:00Z',
    url=_DATA_PATH + '0FA3DC49A04D446E9D69DBEB29979E1C/en/WEOOct2026all.xlsx',
    size=5_480_592,
    sha256='2aa4f70a05931197b41ed7e0202dc56eee8d816858ac14521e4f8f5dbc38696c',
    # The earlier native workbook fallback binds this existing tag to these bytes.
    source='imf_weo_workbook',
    actual_years={'NGDP_RPCH': 2025, 'NGDPD': 2025, 'GGXCNL_NGDP': 2025, 'GGXWDG_NGDP': 2025},
    ratio_digest='19fb2a66f85503c6c78dd0a99b0746a04f4b2ce3db587993f790e8ddf0c6a797',
    cohort_digest='13310129d1156ea203c11236a28765b890403e19e9f5496f6b01bb704efdecf1',
)
WORKBOOK_RELEASES = (OCTOBER_2026, APRIL_2026)


def workbook_cohort_digest(rows) -> str:
    """Hash the complete, normalized Kenya workbook data, including actual flags."""
    content = '\n'.join(
        f'{indicator}:{year}:{value:.4f}:{int(projected)}'
        for indicator, year, value, projected in sorted(rows)
    )
    return sha256(content.encode('ascii')).hexdigest()


def matches_workbook_cohort(workbook: WorkbookRelease, rows) -> bool:
    """Qualify the exact stored cohort before relying on any workbook cutoff."""
    return all(value is not None for _, _, value, _ in rows) and (
        workbook_cohort_digest(rows) == workbook.cohort_digest
    )
