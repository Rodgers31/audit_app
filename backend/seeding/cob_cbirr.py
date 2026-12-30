"""The Controller of Budget's county BIRR: which editions exist, and one copy.

Two domains read the same ~50MB *County Governments Budget Implementation
Review Report*: ``counties_budget`` (budget execution tables) and
``stalled_projects`` (the per-county stalled-projects tables). The PDF comes
off cob.go.ke at 43 KB/s on a bad night, so it must be fetched once and
shared. Both domains therefore call :func:`download_cbirr` with the same URL,
which probes the server's fingerprint once per process and passes it to the
shared, cross-run PDF cache — the second caller is a cache hit.

:func:`list_cbirr_editions` reads COB's listing page, newest first, so the
freshness gate can compare what the listing offers with what was ingested.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from . import publisher_outage
from .config import SeedingSettings
from .http_client import SeedingHttpClient

logger = logging.getLogger("seeding.cob_cbirr")

LISTING_URL = (
    "https://cob.go.ke/publications/"
    "consolidated-county-budget-implementation-review-reports/"
)
REPORTS_LISTING_URL = "https://cob.go.ke/reports/consolidated-county-budget-implementation-review-reports/"


def county_report_urls(preferred: Optional[str] = None, *other: str) -> tuple[str, ...]:
    return tuple(dict.fromkeys(url for url in (preferred, LISTING_URL, REPORTS_LISTING_URL, *other) if url))

_BROWSER_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
)
# Keep the client's configured seeder identity for document requests. CoB
# serves application/octet-stream to the browser impersonation, which cannot
# qualify as a PDF acquisition. Listing-page compatibility is separate below.
PDF_HEADERS = {"Accept": "application/pdf,*/*;q=0.8"}
HTML_HEADERS = {
    "User-Agent": _BROWSER_UA,
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
}

#: The county BIRR's WPDM slugs all read
#: "county-governments-budget-implementation-review-report-…" (one older one
#: is prefixed "annual-"). Anything else on the page — a single-county
#: report, a circular — is not an edition.
#:
#: The link lives in an onclick handler, not the href (which is "#"):
#: ``href='#' onclick="location.href='https://cob.go.ke/download/…?wpdmdl=16482'``.
_EDITION_RE = re.compile(
    r"""(?:location\.href=|href=)['"](?P<url>https://cob\.go\.ke/download/(?P<slug>[a-z0-9-]*county-governments-budget-implementation-review-report[a-z0-9-]*)/\?wpdmdl=(?P<id>\d+)[^'"\s]*)['"]""",
    re.I,
)


@dataclass(frozen=True)
class CbirrEdition:
    url: str
    wpdmdl: int
    slug: str

    @property
    def label(self) -> str:
        return self.slug.replace("-", " ")


@dataclass(frozen=True)
class CbirrPdf:
    url: str
    path: Path
    sha256: Optional[str]
    fingerprint: Optional[str]


def read_list_page(client: SeedingHttpClient, url: str, *, headers: Optional[Dict[str, str]] = None) -> str:
    """A page of the Controller of Budget's, or an exception saying why there is none.

    Every list is read here, so a page that is not theirs is recognised
    whichever domain asked.
    """
    # The site regularly takes 25 to 35 seconds to answer.
    response = client.get(url, raise_for_status=True, headers=headers or HTML_HEADERS, timeout=60.0)
    return publisher_outage.own_page(response, "Controller of Budget", or_any="wpdmdl=")


def parse_listing(html: str) -> List[CbirrEdition]:
    """Every county BIRR edition linked from the listing, newest first.

    Newest = highest ``wpdmdl``: WordPress Download Manager numbers uploads
    monotonically (see ``seeding/cob_discovery.py``).
    """
    seen: Dict[int, CbirrEdition] = {}
    for m in _EDITION_RE.finditer(html or ""):
        wid = int(m.group("id"))
        seen.setdefault(wid, CbirrEdition(url=m.group("url"), wpdmdl=wid, slug=m.group("slug")))
    return sorted(seen.values(), key=lambda e: e.wpdmdl, reverse=True)


#: Words that say a report covers part of a year. Every full-year edition on
#: the listing has none of them: "for-the-financial-year-2025-26",
#: "fy-2024-25", "annual-...-fy-2020-21".
_PART_OF_A_YEAR_RE = re.compile(r"quarter|half|months", re.IGNORECASE)


def covers_part_of_a_year(name: str) -> bool:
    """Whether a report's slug or title says it stops before 30 June."""
    return _PART_OF_A_YEAR_RE.search(name or "") is not None


def full_year_links(html: str) -> List[str]:
    """Full-year county CBIRR download links on a COB listing, newest year first.

    The year named in the slug decides; upload numbers only break ties. A
    quarter posted later is not a newer year, and an old year uploaded again
    is not a new one. Callers still check the period on the report's cover.
    """
    from .cob_discovery import _WPDM_RE

    found: Dict[str, int] = {}
    for m in _WPDM_RE.finditer(html or ""):
        url = m.group("url")
        slug = url.lower().split("?")[0]
        if "budget-implementation-review" not in slug or "county" not in slug:
            continue
        if covers_part_of_a_year(slug):
            continue
        found[url] = max(found.get(url, 0), int(m.group("id")))

    def edition(item):
        match = re.search(
            r"(?:fy-|financial-year-)(20\d{2})-(\d{2}|20\d{2})(?:/|[-?])", item[0].lower()
        )
        return (int(match.group(1)) if match else -1, item[1])

    return [url for url, _id in sorted(found.items(), key=edition, reverse=True)]


def list_cbirr_editions(
    client: SeedingHttpClient, settings: SeedingSettings
) -> Tuple[str, List[CbirrEdition]]:
    """``(listing_url, editions newest first)``. Raises if unreachable."""
    failures: List[Exception] = []
    empty_listing = None
    for url in county_report_urls(getattr(settings, "counties_budget_cob_reports_url", None)):
        try:
            page = read_list_page(client, url)
        except Exception as exc:
            failures.append(exc)
            logger.warning("COB county catalogue unavailable at %s: %s", url, exc)
            continue
        editions = parse_listing(page)
        if editions:
            return url, editions
        empty_listing = url
        logger.warning("COB county catalogue contained no consolidated editions at %s", url)
    if empty_listing is not None:
        return empty_listing, []
    # An address that answered badly is ours to look at, so it speaks for the rest.
    raise next((exc for exc in failures if publisher_outage.no_answer(exc) is None), failures[-1])


#: One probe per URL per process. Two domains share one cache entry only if
#: they pass the same fingerprint; probing twice could straddle a re-issue
#: and have each evict the other's 50MB download.
_FINGERPRINTS: Dict[str, Optional[str]] = {}


def server_fingerprint(client: SeedingHttpClient, url: str) -> Optional[str]:
    """What cob.go.ke says it serves at ``url`` — probed once per process."""
    from . import pdf_download

    if url not in _FINGERPRINTS:
        _FINGERPRINTS[url] = pdf_download.probe_fingerprint(client, url, headers=PDF_HEADERS)
    return _FINGERPRINTS[url]


def download_cbirr(
    client: SeedingHttpClient, url: str, settings: SeedingSettings
) -> CbirrPdf:
    """Return the CBIRR at ``url`` from the shared cache, downloading on a miss.

    Raises ``PdfDownloadError`` (including ``PdfDownloadIncomplete``, whose
    progress is kept for the next run) exactly as ``get_or_download_pdf``.
    """
    # Imported at call time so tests that patch
    # ``seeding.pdf_download.get_or_download_pdf`` see their patch here.
    from . import pdf_download

    fingerprint = server_fingerprint(client, url)
    cache_dir = Path(settings.cache_path) / "pdfs"
    path = pdf_download.get_or_download_pdf(
        client,
        url,
        cache_dir=cache_dir,
        ttl_seconds=settings.pdf_cache_ttl_seconds,
        max_seconds=min(
            settings.cob_pdf_download_timeout_seconds
            if settings.cob_pdf_download_timeout_seconds is not None
            else settings.pdf_download_timeout_seconds,
            max(1.0, settings.domain_timeout_seconds - 180.0),
        ),
        max_bytes=settings.pdf_download_max_bytes,
        headers=PDF_HEADERS,
        fingerprint=fingerprint,
    )
    meta = pdf_download.cached_pdf_meta(cache_dir, url)
    sha = meta.get("sha256") if isinstance(meta, dict) else None
    return CbirrPdf(url=url, path=Path(path), sha256=sha if isinstance(sha, str) else None, fingerprint=fingerprint)


__all__ = [
    "CbirrEdition",
    "CbirrPdf",
    "LISTING_URL",
    "download_cbirr",
    "list_cbirr_editions",
    "covers_part_of_a_year",
    "full_year_links",
    "parse_listing",
    "server_fingerprint",
]
