"""Where a reader can open each Auditor-General report our findings come from.

The Auditor-General replaced their website in December 2026. Every address we
stored (``/wp-content/uploads/*.pdf``) is gone for good. The new site serves a
report at ``/audit-reports/<slug>/view`` and names the file by its SHA-256, so
a report is matched by its fingerprint, never by its title.

``data/reference/oag_reports.json`` is the reviewed list. This module turns a
stored address and a PDF page into something a reader can open:

* on the new site: that file, at that page;
* not on the new site: our own page that says so in plain words. ``url`` in
  :func:`finding_report` is then null with a reason, never a dead link.

The stored ``source_documents.url`` is not changed: it identifies the row, the
reviewed manifests and the evidence receipts. Only what a reader opens changes.
"""
from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit

#: Both names belong to the Auditor-General. The bare one is the new site. The
#: ``www`` one was still the old server when this was written, and is expected
#: to move to the new site, so both are read as the same place.
OAG_HOSTS = frozenset({"oagkenya.go.ke", "www.oagkenya.go.ke"})
SITE = "https://oagkenya.go.ke"
OUR_SITE = "https://www.auditgava.com"
ROUTE = "/api/v1/audit-reports"
REFERENCE = Path(__file__).resolve().parents[1] / "data" / "reference" / "oag_reports.json"

#: Our own copies stay off until the owner confirms we may share the reports.
COPIES_SETTING = "AUDITGAVA_REPORT_COPIES_ENABLED"

NOT_ONLINE = "The Auditor-General's website doesn't have this report any more."

_VIEW_PATH = re.compile(r"/audit-reports/[a-z0-9]+(?:-[a-z0-9]+)*/view")
_OUR_PATH = re.compile(rf"{ROUTE}/([0-9a-f]{{12}})/open")


@dataclass(frozen=True)
class AuditReport:
    sha256: str
    title: str
    year: str
    scope: str
    kind: str
    pages: int
    size_bytes: int
    old_url: str
    site_path: str | None
    #: No copy is left: not on the new site, and our store never kept one.
    copy_lost: bool = False

    @property
    def key(self) -> str:
        return self.sha256[:12]

    @property
    def site_url(self) -> str | None:
        """The publisher's own file on the new site, or None."""
        return SITE + self.site_path if self.site_path else None

    @property
    def size_mb(self) -> float:
        return round(self.size_bytes / 1_000_000, 1)

    def has_page(self, page) -> bool:
        return type(page) is int and 1 <= page <= self.pages


def copies_enabled() -> bool:
    return os.getenv(COPIES_SETTING) == "true"


@lru_cache(maxsize=1)
def reference() -> dict:
    return json.loads(REFERENCE.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def reports() -> tuple[AuditReport, ...]:
    fields = AuditReport.__dataclass_fields__
    loaded = tuple(
        AuditReport(**{k: v for k, v in row.items() if k in fields})
        for row in reference()["reports"]
    )
    if len({r.key for r in loaded}) != len(loaded) or len({r.old_url for r in loaded}) != len(loaded):
        raise ValueError("the audit report list repeats a report")
    for report in loaded:
        if (re.fullmatch(r"[0-9a-f]{64}", report.sha256) is None
                or report.site_path is not None and _VIEW_PATH.fullmatch(report.site_path) is None):
            raise ValueError(f"the audit report list is malformed: {report.title}")
    return loaded


def report_by_key(key: str) -> AuditReport | None:
    return next((r for r in reports() if r.key == key), None)


def _oag_path(url) -> str | None:
    if not isinstance(url, str):
        return None
    try:
        parts = urlsplit(url)
        host = (parts.hostname or "").lower()
    except ValueError:
        return None
    return parts.path if parts.scheme in ("http", "https") and host in OAG_HOSTS else None


def is_site_report(url) -> bool:
    """Whether ``url`` is a PDF address on the Auditor-General's new site."""
    path = _oag_path(url)
    return path is not None and _VIEW_PATH.fullmatch(path) is not None


def is_retired_address(url) -> bool:
    """An address on the old site. All of them went with it in December 2026."""
    path = _oag_path(url)
    return path is not None and path.startswith("/wp-content/uploads/")


def report_for_url(url) -> AuditReport | None:
    """The report behind a stored, publisher or AuditGava address, if we know it."""
    path = _oag_path(url)
    if path is not None:
        return next((r for r in reports()
                     if path == urlsplit(r.old_url).path or path == r.site_path), None)
    if isinstance(url, str) and url.startswith(OUR_SITE + ROUTE + "/"):
        match = _OUR_PATH.fullmatch(urlsplit(url).path)
        return report_by_key(match[1]) if match else None
    return None


def open_url(report: AuditReport, page: int | None = None) -> str:
    """An address that always answers: the publisher's page, or our plain statement."""
    page = page if report.has_page(page) else None
    if report.site_url:
        return report.site_url + (f"#page={page}" if page else "")
    # The page is in the query for our route, and in the fragment because the
    # pages that show findings read it there.
    return f"{OUR_SITE}{ROUTE}/{report.key}/open" + (f"?page={page}#page={page}" if page else "")


def copy_url(report: AuditReport, page: int | None = None) -> str | None:
    """Our own checked copy, or None while sharing copies is switched off."""
    if not copies_enabled():
        return None
    page = page if report.has_page(page) else None
    return f"{OUR_SITE}{ROUTE}/{report.key}/copy" + (f"?page={page}" if page else "")


def finding_report(url, page: int | None) -> dict | None:
    """The ``report`` part of a finding. None when the address isn't on our list."""
    report = report_for_url(url)
    if report is None:
        return None
    return {
        "title": report.title,
        "page": page if report.has_page(page) else None,
        "url": open_url(report, page) if report.site_url else None,
        "url_absent_reason": None if report.site_url else NOT_ONLINE,
        "copy_url": copy_url(report, page),
        "size_mb": report.size_mb,
    }


def list_item(report: AuditReport) -> dict:
    return {
        "key": report.key,
        "title": report.title,
        "year": report.year,
        "scope": report.scope,
        "kind": report.kind,
        "sha256": report.sha256,
        "pages": report.pages,
        "size_bytes": report.size_bytes,
        "size_mb": report.size_mb,
        "url": report.site_url,
        "url_absent_reason": None if report.site_url else NOT_ONLINE,
        "copy_url": copy_url(report),
    }


def report_list() -> dict:
    return {
        "checked_on": reference()["checked_on"],
        "publisher": "Office of the Auditor-General",
        "site": SITE,
        "reports": [list_item(r) for r in reports()],
    }
