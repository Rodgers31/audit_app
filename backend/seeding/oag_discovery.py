"""Which reports the Auditor-General publishes, and which file each one is.

The Auditor-General replaced their website in December 2026. Everything this
module used to read is gone for good: the county listing and its year pages,
the ``dlp_document`` sitemaps, ``wp-json`` and every
``/wp-content/uploads/*.pdf``. Checked on 22 December 2026, the new site has:

* ``/sitemap.xml``: every report's address, 267 of them, written with ``www``;
* ``/audit-reports?page=N``: title, section, category, financial year, size;
* ``/audit-reports/<slug>/view``: the PDF. A HEAD request answers with an
  ``ETag`` that is the file's SHA-256. The site ignores ``Range``, so only HEAD
  asks "which file is this?" without downloading it.

A REPORT IS MATCHED BY ITS FINGERPRINT, NEVER BY ITS TITLE. Titles repeat (98 of
the 267 share a title with another) and slugs carry suffixes such as ``-2``.
The title and category only describe a report we do NOT hold.

``https://oagkenya.go.ke`` is the new site. ``https://www.oagkenya.go.ke`` was
still the old server when this was written, answering 503, or worse, 200 with a
maintenance page. The new sitemap already uses ``www``, so both are tried and
an address on either is treated as the same place.

The county volumes we already hold keep the address they were registered under.
That address identifies the row, the reviewed manifests and the evidence
receipts. ``services/audit_report_links.py`` says where a reader opens them.

The helpers for the old site's year pages stay because stored job records and
the reviewed-edition check (``domains/audits/observation.py``) are still read
with them. Nothing here requests those pages any more.

This module does no database work.
"""

from __future__ import annotations

import html as _html
import logging
import re
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field, replace
from typing import Dict, List, Optional, Tuple
from urllib.parse import urljoin, urlsplit, urlunsplit

import httpx

from .publisher_outage import no_answer

logger = logging.getLogger("seeding.oag_discovery")

#: The new site, and the reads the nightly makes of it.
OAG_SITE = "https://oagkenya.go.ke"
SITE_HOSTS = (OAG_SITE, "https://www.oagkenya.go.ke")
SITEMAP_PATH = "/sitemap.xml"
REPORTS_PATH = "/audit-reports"
#: Polite: never more than this many requests to the publisher at once.
MAX_AT_ONCE = 4

#: The old server. Registered county volumes are identified by its addresses.
OAG_ORIGIN = "https://www.oagkenya.go.ke"
#: The old county listing, named in stored job records. Not requested any more.
LISTING_URL = f"{OAG_ORIGIN}/county-executives-assemblies-reports/"


def is_oag_service_unavailable(exc: Exception) -> bool:
    """The official OAG site did not answer: a timeout, a dropped connection or a 5xx.

    Judged on the exception and the address it was asked for, never on error text.
    """
    if no_answer(exc) is None:
        return False
    while exc is not None and not isinstance(exc, httpx.HTTPError):
        exc = exc.__cause__
    try:
        url = exc.request.url
    except (AttributeError, RuntimeError):
        return False  # The address asked for was not recorded, so it is not known to be OAG's.
    return (url.scheme == "https" and url.host in {"oagkenya.go.ke", "www.oagkenya.go.ke"}
            and url.port in {None, 443} and not url.username and not url.password)


#: The first fiscal year the nightly ingests. Earlier years are still REPORTED
#: in ``listing_fiscal_years``, so the freshness gate and anyone reading the
#: job metadata can see what OAG publishes, but no document from them is
#: registered or fetched. FY2020/21 is already held, from its combined volumes.
FIRST_INGESTED_FISCAL_YEAR = "2021/2022"

KIND_EXECUTIVES = "executives"
KIND_ASSEMBLIES = "assemblies"
KIND_SUMMARY = "summary"
KIND_SINGLE_ENTITY = "single_entity"
KIND_OTHER = "other"

#: The kinds that carry audit findings for all 47 counties in one PDF.
VOLUME_KINDS = (KIND_EXECUTIVES, KIND_ASSEMBLIES)

FOUND_ON_YEAR_PAGE = "year_page"
FOUND_ON_SITE = "site_listing"

_OAG_HOSTS = {"oagkenya.go.ke", "www.oagkenya.go.ke", "new01.oagkenya.go.ke"}

#: ``/2024-2025-county-government-audit-reports/`` -> (2024, 2025).
_YEAR_PAGE_RE = re.compile(
    r"/(?P<y1>20\d{2})-(?P<y2>20\d{2})-county-government-audit-reports/?$", re.I
)
_HREF_RE = re.compile(r"""href\s*=\s*["']([^"']+)["']""", re.I)
_LOC_RE = re.compile(r"<loc>\s*([^<\s]+)\s*</loc>", re.I)
_VIEW_PATH_RE = re.compile(r"/audit-reports/[a-z0-9]+(?:-[a-z0-9]+)*/view")
_FINGERPRINT_RE = re.compile(r'(?:W/)?"([0-9a-f]{64})"')
#: A fiscal-year span in a filename: 2021-2022, 2021_2022, 2021-22.
_FY_SPAN_RE = re.compile(r"(?<!\d)(20\d{2})\s*[/_–-]\s*(20\d{2}|\d{2})(?!\d)")
#: ``/wp-content/uploads/2026/05/`` — the month the file was uploaded.
_UPLOAD_MONTH_RE = re.compile(r"/wp-content/uploads/(20\d{2})/(\d{2})/", re.I)

#: "County-Executive-of-Garissa-2021-2022-.pdf", "COUNTY-ASSEMBLY-OF-ISIOLO",
#: and OAG's own misspelling "County-Assemby-of-Garissa-2021-2022.pdf".
#: Anchored at the START of the name: "Elwak-Municipality-–-County-Government-
#: of-Mandera-2021-2022.pdf" is a municipality's report, not Mandera's.
_SINGLE_ENTITY_RE = re.compile(
    r"^county[-_\s]*(?P<kind>assem(?:bly|by|ly)|executive|government)[-_\s]*of[-_\s]*"
    r"(?P<name>[a-z][a-z'’\-_\s]*?)[-_\s]*(?:20\d{2}|\.pdf$)",
    re.I,
)


@dataclass(frozen=True)
class YearPage:
    fiscal_year: str  # "2024/2025"
    url: str


@dataclass(frozen=True)
class OagDocument:
    """One PDF OAG publishes, as discovered — before anything is downloaded."""

    url: str
    fiscal_year: Optional[str]  # "2024/2025"; None when it cannot be placed
    kind: str  # one of the KIND_* constants
    found_on: str  # FOUND_ON_YEAR_PAGE | FOUND_ON_SITE
    listed_at: str  # the page or sitemap that linked it
    entity: Optional[str] = None  # "Garissa" for a single-entity report
    note: Optional[str] = None  # why fiscal_year is None, when it is

    @property
    def filename(self) -> str:
        return self.url.rsplit("/", 1)[-1]

    def as_meta(self) -> dict:
        """The discovery facts, in the shape stored on ``source_documents``."""
        return {
            "fiscal_year": self.fiscal_year,
            "kind": self.kind,
            "found_on": self.found_on,
            "listed_at": self.listed_at,
            "entity": self.entity,
            "note": self.note,
        }


@dataclass
class CountyAuditDiscovery:
    """Everything one discovery pass learned, including what went wrong."""

    #: Every fiscal year the OAG listing links a year page for, oldest first,
    #: INCLUDING years before FIRST_INGESTED_FISCAL_YEAR.
    listing_fiscal_years: List[str] = field(default_factory=list)
    year_pages: List[YearPage] = field(default_factory=list)
    documents: List[OagDocument] = field(default_factory=list)
    errors: List[str] = field(default_factory=list)
    unavailable_errors: List[str] = field(default_factory=list)
    listing_url: str = LISTING_URL
    #: The county volumes we already hold, under their registered address.
    held: List[OagDocument] = field(default_factory=list)
    #: What the new site answered, for the job record.
    site: Optional[dict] = None

    def record_request_failure(self, label: str, exc: Exception) -> None:
        message = f"{label} unreachable: {type(exc).__name__}: {exc}"[:300]
        self.errors.append(message)
        if is_oag_service_unavailable(exc):
            self.unavailable_errors.append(message)

    def volumes(self) -> List[OagDocument]:
        """Combined volumes, newest fiscal year first, executives first."""
        vols = [
            d
            for d in self.documents
            if d.kind in VOLUME_KINDS and d.fiscal_year is not None
        ]
        return sorted(
            vols,
            key=lambda d: (
                -fy_start(d.fiscal_year),
                VOLUME_KINDS.index(d.kind),
                d.url,
            ),
        )

    def volumes_by_fiscal_year(self) -> Dict[str, List[str]]:
        out: Dict[str, List[str]] = {}
        for held in self.held:
            out.setdefault(held.fiscal_year, []).append(held.url)
        for d in self.volumes():
            out.setdefault(d.fiscal_year, []).append(d.url)
        return out

    def as_meta(self) -> dict:
        """What the ingestion job records — read by the freshness gate."""
        meta = {
            "listing_url": self.listing_url,
            "listing_fiscal_years": list(self.listing_fiscal_years),
            "volumes_by_fiscal_year": self.volumes_by_fiscal_year(),
            "documents_discovered": len(self.documents),
            "errors": list(self.errors),
        }
        if self.site is not None:
            meta["site"] = self.site
        return meta


# ── pure helpers ─────────────────────────────────────────────────────────
def fy_start(label: str) -> int:
    """``"2024/2025"`` -> 2024."""
    return int(label[:4])


def fiscal_year_label(y1: int, y2: int) -> Optional[str]:
    """``(2024, 2025)`` -> ``"2024/2025"``; None unless the years are consecutive.

    The consecutive check is what stops an upload path (``/uploads/2023/11/``)
    or a strategic-plan span (``2019-2023``) from reading as a fiscal year.
    """
    return f"{y1}/{y2}" if y2 == y1 + 1 else None


def fiscal_years_in_name(name: str) -> frozenset[str]:
    """All distinct valid fiscal-year spans printed in a filename."""
    found = set()
    for m in _FY_SPAN_RE.finditer(name or ""):
        y1 = int(m.group(1))
        raw = m.group(2)
        y2 = int(raw) if len(raw) == 4 else (y1 // 100) * 100 + int(raw)
        label = fiscal_year_label(y1, y2)
        if label:
            found.add(label)
    return frozenset(found)


def fiscal_year_in_name(name: str) -> Optional[str]:
    """The single fiscal year a filename states, or None if absent/ambiguous."""
    found = fiscal_years_in_name(name)
    return next(iter(found)) if len(found) == 1 else None


def upload_month(url: str) -> Optional[Tuple[int, int]]:
    """``(2026, 5)`` for ``/wp-content/uploads/2026/05/...``, else None."""
    m = _UPLOAD_MONTH_RE.search(url or "")
    return (int(m.group(1)), int(m.group(2))) if m else None


def normalise_oag_url(href: str, base: str = OAG_ORIGIN) -> Optional[str]:
    """One spelling of an Auditor-General address, or None if off-site.

    A report on the new site is written with the bare host, whichever host the
    page used. Anything else keeps ``www``, the host our registered documents
    are identified by. Left as-is, one PDF would register as two documents.
    """
    if not href:
        return None
    href = _html.unescape(href.strip())
    try:
        absolute = urljoin(base, href)
        parts = urlsplit(absolute)
        host = (parts.hostname or "").lower()
    except ValueError:
        # OAG's sitemap really does contain
        # "http://]/wp-content/uploads/2022/02/Muranga-University-...pdf",
        # which urlsplit rejects as an invalid IPv6 host. One malformed entry
        # is one unusable URL. It must not abort the other 5,002.
        return None
    if host not in _OAG_HOSTS:
        return None
    if _VIEW_PATH_RE.fullmatch(parts.path):
        return OAG_SITE + parts.path
    return urlunsplit(("https", "www.oagkenya.go.ke", parts.path, parts.query, ""))


def classify_document(url: str) -> Tuple[str, Optional[str]]:
    """``(kind, entity)`` for a county-audit PDF, from its filename only.

    Order matters. A summary names both executives and assemblies. A
    single-entity report names "County Executive of X", which would otherwise
    read as the executives volume.
    """
    name = (url or "").rsplit("/", 1)[-1]
    low = name.lower()
    if "summary" in low:
        return KIND_SUMMARY, None
    m = _SINGLE_ENTITY_RE.search(name)
    if m:
        entity = re.sub(r"[-_\s]+", " ", m.group("name")).strip().title()
        return KIND_SINGLE_ENTITY, entity or None
    if "executive" in low:
        return KIND_EXECUTIVES, None
    # "ASSEMBLIES", and OAG's own "COUNTY-ASSEMBLES" (FY2021/22 volume 2).
    if re.search(r"assembl", low):
        return KIND_ASSEMBLIES, None
    return KIND_OTHER, None


def document_name(url: str) -> str:
    """The name to file a report under: its file name, or its slug on the new site."""
    parts = urlsplit(url).path.rstrip("/").split("/")
    return parts[-2] if len(parts) > 2 and parts[-1] == "view" else parts[-1]


def _is_pdf(url: str) -> bool:
    return urlsplit(url).path.lower().endswith(".pdf")


def parse_listing(html_text: str, base_url: str = LISTING_URL) -> List[YearPage]:
    """Year pages linked from the county listing, oldest first, de-duplicated."""
    seen: Dict[str, YearPage] = {}
    for href in _HREF_RE.findall(html_text or ""):
        url = normalise_oag_url(href, base_url)
        if not url:
            continue
        m = _YEAR_PAGE_RE.search(urlsplit(url).path)
        if not m:
            continue
        label = fiscal_year_label(int(m.group("y1")), int(m.group("y2")))
        if label and label not in seen:
            # One trailing slash, so the same page is not fetched twice.
            seen[label] = YearPage(label, url if url.endswith("/") else url + "/")
    return sorted(seen.values(), key=lambda p: fy_start(p.fiscal_year))


def parse_year_page(html_text: str, page: YearPage) -> Tuple[List[OagDocument], List[str]]:
    """Every PDF a year page links, filed under the page's fiscal year.

    Returns ``(documents, conflicts)``. A document whose own name states a
    DIFFERENT fiscal year from the page it sits on is kept with
    ``fiscal_year=None`` and a note. Two sources that disagree are not
    resolved by picking one.
    """
    docs: Dict[str, OagDocument] = {}
    conflicts: List[str] = []
    for href in _HREF_RE.findall(html_text or ""):
        url = normalise_oag_url(href, page.url)
        if not url or not _is_pdf(url) or url in docs:
            continue
        kind, entity = classify_document(url)
        named = fiscal_year_in_name(url.rsplit("/", 1)[-1])
        fy: Optional[str] = page.fiscal_year
        note = None
        if named and named != page.fiscal_year:
            fy = None
            note = (
                f"filename says {named}, year page says {page.fiscal_year}"
            )
            conflicts.append(f"{url}: {note}")
        docs[url] = OagDocument(
            url=url,
            fiscal_year=fy,
            kind=kind,
            found_on=FOUND_ON_YEAR_PAGE,
            listed_at=page.url,
            entity=entity,
            note=note,
        )
    return list(docs.values()), conflicts


def in_ingest_window(doc: OagDocument, first: str = FIRST_INGESTED_FISCAL_YEAR) -> bool:
    return doc.fiscal_year is not None and fy_start(doc.fiscal_year) >= fy_start(first)


# ── the new site ─────────────────────────────────────────────────────────
class SiteNotRead(ValueError):
    """The publisher answered, but not with what we asked for."""


@dataclass(frozen=True)
class SiteReport:
    """One report on the new site. ``sha256`` is None when it wasn't asked for."""

    path: str
    title: Optional[str] = None
    section: Optional[str] = None
    category: Optional[str] = None
    fiscal_year: Optional[str] = None  # "2024/2025"
    listed_size: Optional[Tuple[int, int]] = None  # (smallest, largest) bytes the label allows
    sha256: Optional[str] = None

    @property
    def url(self) -> str:
        return OAG_SITE + self.path

    @property
    def volume_kind(self) -> Optional[str]:
        """Executives or assemblies, for a volume covering every county."""
        title = (self.title or "").upper()
        if self.section != "County Government" or "COUNTY GOVERNMENTS" not in title or "SUMMARY" in title:
            return None
        named = [k for k, word in ((KIND_EXECUTIVES, "EXECUTIVES"), (KIND_ASSEMBLIES, "ASSEMBL")) if word in title]
        return named[0] if len(named) == 1 else None

    @property
    def is_national_volume(self) -> bool:
        title = (self.title or "").upper()
        return (self.section == "National Government"
                and re.search(r"REPORT ON (?:THE )?NATIONAL GOVERNMENT\b(?! FUNDS)", title) is not None
                and not re.search(r"SUMMARY|SIMPLIFIED|POPULAR", title))


@dataclass
class SiteReading:
    """One pass over the new site, including what went wrong."""

    host: Optional[str] = None
    reports: Dict[str, SiteReport] = field(default_factory=dict)
    errors: List[str] = field(default_factory=list)
    unavailable_errors: List[str] = field(default_factory=list)

    def failed(self, label: str, exc: Exception) -> None:
        message = f"{label}: {type(exc).__name__}: {exc}"[:300]
        self.errors.append(message)
        if is_oag_service_unavailable(exc):
            self.unavailable_errors.append(message)

    def by_fingerprint(self) -> Dict[str, SiteReport]:
        return {r.sha256: r for r in self.reports.values() if r.sha256}


def _long_year(label: str) -> str:
    """``"2024/25"`` -> ``"2024/2025"``."""
    return f"{label[:4]}/{int(label[:4]) + 1}"


def parse_site_sitemap(xml_text: str) -> List[str]:
    """The path of every report the sitemap names, in its own order."""
    if "<urlset" not in (xml_text or ""):
        raise SiteNotRead("the site answered with something that isn't its list of reports")
    paths = []
    for loc in _LOC_RE.findall(xml_text):
        url = normalise_oag_url(loc)
        path = urlsplit(url).path if url else ""
        if _VIEW_PATH_RE.fullmatch(path) and path not in paths:
            paths.append(path)
    if not paths:
        raise SiteNotRead("the site's sitemap names no report")
    return paths


_ITEM_RE = re.compile(r'<h3 id="report-\d+"[^>]*>(.*?)</h3>(.*?)(?=<h3 id="report-|Showing\s|</main>|\Z)', re.S)
_UNITS = {"KB": 1024, "MB": 1024 ** 2, "GB": 1024 ** 3}


def _listed_size(label: Optional[str]) -> Optional[Tuple[int, int]]:
    match = re.fullmatch(r"([\d.]+) (KB|MB|GB)", label or "")
    if not match:
        return None
    value, unit = float(match[1]), _UNITS[match[2]]
    # Printed to one decimal. Allow the whole range that could round to it.
    return int((value - 0.06) * unit), int((value + 0.06) * unit) + 1


def parse_site_listing(html_text: str) -> Tuple[List[SiteReport], Optional[int]]:
    """The reports on one listing page, and how many the site says it has."""
    text = re.sub(r"<!--.*?-->", "", html_text or "", flags=re.S)
    found = []
    for heading, rest in _ITEM_RE.findall(text):
        link = _HREF_RE.search(heading)
        url = normalise_oag_url(link[1]) if link else None
        path = urlsplit(url).path if url else ""
        if not _VIEW_PATH_RE.fullmatch(path):
            continue
        plain = " ".join(_html.unescape(re.sub(r"<[^>]+>", " ", rest)).split())

        def value(label, pattern):
            match = re.search(rf"{label}: {pattern}", plain)
            return match[1] if match else None

        year = value("Financial year", r"FY (20\d{2}/20\d{2})")
        found.append(SiteReport(
            path=path,
            title=" ".join(_html.unescape(re.sub(r"<[^>]+>", "", heading)).split()),
            section=value("Section", r"(.+?)(?= Category:| Financial year:| Published:)"),
            category=value("Category", r"(.+?)(?= Financial year:| Published:)"),
            fiscal_year=year if year and fiscal_year_label(int(year[:4]), int(year[5:])) else None,
            listed_size=_listed_size(value("Size", r"([\d.]+ (?:KB|MB|GB))")),
        ))
    total = re.search(r"Showing \d+\D+\d+ of (\d+) reports", " ".join(re.sub(r"<[^>]+>", " ", text).split()))
    return found, int(total[1]) if total else None


def fingerprint_of(response) -> str:
    """The SHA-256 the site gives for the PDF it would send."""
    if "application/pdf" not in response.headers.get("content-type", "").lower():
        raise SiteNotRead("the address didn't answer with a PDF")
    match = _FINGERPRINT_RE.fullmatch(response.headers.get("etag", "").strip())
    if match is None:
        raise SiteNotRead("the site gave no fingerprint for the PDF")
    return match[1]


def _at_once(task, items):
    """``[(item, result or exception)]``, at most MAX_AT_ONCE requests at a time."""
    def attempt(item):
        try:
            return item, task(item)
        except Exception as exc:  # recorded by the caller, against its item
            return item, exc
    items = list(items)
    if not items:
        return []
    pool = ThreadPoolExecutor(MAX_AT_ONCE)
    try:
        return list(pool.map(attempt, items))
    finally:
        # A domain timeout must not wait for requests that haven't started.
        pool.shutdown(wait=False, cancel_futures=True)


def read_site(client, *, every_fingerprint: bool = False) -> SiteReading:
    """Read what the new site publishes. Never raises for a network failure.

    A file with the fingerprint we're looking for must also have its size, so
    unless ``every_fingerprint`` is set we ask only for reports whose listed
    size fits one of ours, plus any volume we don't hold.
    """
    from services.audit_report_links import reports as our_reports

    reading = SiteReading()
    paths, failures = None, []
    for host in SITE_HOSTS:
        try:
            paths = parse_site_sitemap(client.get(host + SITEMAP_PATH).text)
            reading.host = host
            break
        except Exception as exc:
            failures.append((f"{host} list of reports", exc))
    if paths is None:
        for label, exc in failures:
            reading.failed(label, exc)
        return reading

    listed: Dict[str, SiteReport] = {}
    try:
        first, total = parse_site_listing(client.get(reading.host + REPORTS_PATH).text)
        if not first or not total:
            raise SiteNotRead("the reports page shows no report")
        listed.update((r.path, r) for r in first)
        pages = range(2, -(-total // len(first)) + 1)
        for page, answer in _at_once(
            lambda n: parse_site_listing(client.get(f"{reading.host}{REPORTS_PATH}?page={n}").text)[0], pages
        ):
            if isinstance(answer, Exception) or not answer:
                reading.failed(f"reports page {page}", answer or SiteNotRead("the page shows no report"))
            else:
                listed.update((r.path, r) for r in answer)
    except Exception as exc:
        reading.failed("reports page 1", exc)

    reading.reports = {path: listed.get(path) or SiteReport(path=path) for path in paths}
    reading.reports.update((path, r) for path, r in listed.items() if path not in reading.reports)

    ours = our_reports()
    known_paths = {r.site_path for r in ours}

    def worth_asking(report: SiteReport) -> bool:
        return (every_fingerprint or report.path in known_paths or report.listed_size is None
                or report.volume_kind is not None or report.is_national_volume
                or any(report.listed_size[0] <= r.size_bytes <= report.listed_size[1] for r in ours))

    for path, answer in _at_once(
        lambda p: fingerprint_of(client.head(reading.host + p)),
        [p for p, r in reading.reports.items() if worth_asking(r)],
    ):
        if isinstance(answer, Exception):
            reading.failed(f"report {path}", answer)
        else:
            reading.reports[path] = replace(reading.reports[path], sha256=answer)
    return reading


def site_reading(client) -> SiteReading:
    """One pass per client: the county and national steps share it."""
    reading = getattr(client, "site_reading", None)
    if reading is None:
        reading = read_site(client)
        try:
            client.site_reading = reading
        except AttributeError:
            pass
    return reading


def not_held(reading: SiteReading) -> List[SiteReport]:
    """Whole-government volumes on the site whose file isn't one of ours."""
    from services.audit_report_links import reports as our_reports

    ours = {r.sha256 for r in our_reports()}
    return [r for r in reading.reports.values()
            if r.sha256 not in ours and (r.volume_kind is not None or r.is_national_volume)]


def discover_county_audit_documents(
    client, *, first_fiscal_year: str = FIRST_INGESTED_FISCAL_YEAR
) -> CountyAuditDiscovery:
    """The county volumes to read tonight, and the state of the ones we hold.

    ``documents`` has only volumes we DON'T hold: a new year's report, found by
    its description and told apart by its fingerprint. The ones we hold are in
    ``held`` under their registered address, with the page of the old site that
    listed them: the facts they were first registered with.

    Never raises for a network or parse failure. Each is in ``errors``. An empty
    ``listing_fiscal_years`` means the site wasn't read. It must never be read
    as "nothing published".
    """
    from services.audit_report_links import reports as our_reports

    reading = site_reading(client)
    result = CountyAuditDiscovery(
        listing_url=OAG_SITE + REPORTS_PATH,
        errors=list(reading.errors),
        unavailable_errors=list(reading.unavailable_errors),
    )
    online = reading.by_fingerprint()
    result.site = {
        "host": reading.host,
        "reports": len(reading.reports),
        "fingerprints_checked": len(online),
        "held": [
            {"key": r.key, "title": r.title, "url": online[r.sha256].url if r.sha256 in online else None}
            for r in our_reports()
        ],
        "not_held": [
            {"url": r.url, "title": r.title, "fiscal_year": r.fiscal_year,
             "kind": r.volume_kind or "national", "sha256": r.sha256}
            for r in not_held(reading)
        ],
    }
    if reading.host is None:
        return result

    for ours in our_reports():
        year = _long_year(ours.year)
        if ours.scope == "county" and fy_start(year) >= fy_start(first_fiscal_year):
            result.held.append(OagDocument(
                url=ours.old_url, fiscal_year=year, kind=ours.kind, found_on=FOUND_ON_YEAR_PAGE,
                listed_at=f"{OAG_ORIGIN}/{year.replace('/', '-')}-county-government-audit-reports/",
            ))
    years = {held.fiscal_year for held in result.held}
    for found in not_held(reading):
        if found.volume_kind is None or found.fiscal_year is None:
            continue
        document = OagDocument(
            url=found.url, fiscal_year=found.fiscal_year, kind=found.volume_kind,
            found_on=FOUND_ON_SITE, listed_at=result.listing_url,
        )
        years.add(found.fiscal_year)
        if in_ingest_window(document, first_fiscal_year):
            result.documents.append(document)
    result.listing_fiscal_years = sorted(years, key=fy_start)

    logger.info(
        "Auditor-General's site: %d report(s) on %s; %d of our %d volume(s) online; "
        "%d county volume(s) we don't hold; %d error(s)",
        len(reading.reports), reading.host,
        sum(1 for r in result.site["held"] if r["url"]), len(result.site["held"]),
        len(result.documents), len(result.errors),
    )
    for err in result.errors:
        logger.warning("Auditor-General's site: %s", err)
    return result


__all__ = [
    "FIRST_INGESTED_FISCAL_YEAR",
    "FOUND_ON_SITE",
    "FOUND_ON_YEAR_PAGE",
    "KIND_ASSEMBLIES",
    "KIND_EXECUTIVES",
    "KIND_OTHER",
    "KIND_SINGLE_ENTITY",
    "KIND_SUMMARY",
    "LISTING_URL",
    "OAG_SITE",
    "VOLUME_KINDS",
    "CountyAuditDiscovery",
    "OagDocument",
    "SiteNotRead",
    "SiteReading",
    "SiteReport",
    "YearPage",
    "classify_document",
    "discover_county_audit_documents",
    "document_name",
    "fingerprint_of",
    "fiscal_year_in_name",
    "fiscal_year_label",
    "fy_start",
    "in_ingest_window",
    "normalise_oag_url",
    "not_held",
    "parse_listing",
    "parse_site_listing",
    "parse_site_sitemap",
    "parse_year_page",
    "read_site",
    "site_reading",
    "upload_month",
]
