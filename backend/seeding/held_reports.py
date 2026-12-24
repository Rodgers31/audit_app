"""The bytes of our reviewed Auditor-General volumes, now their address is gone.

Every volume was registered under an address on the publisher's old site. That
site went in December 2026, so asking for it again can only fail. Each volume's
SHA-256 was pinned when it was reviewed, so any copy with that fingerprint is
the same file. Tried in order:

1. the PDF already in tonight's cache;
2. our private store, which keeps files by their fingerprint;
3. the publisher's new site, when it has that exact file. Last because it took
   70 to 90 seconds a volume on 22 December 2026, and the audit step has
   minutes.

Nothing is accepted on its name, and nothing here says the publisher served it
tonight. The sidecar records where the copy came from, so the fetch step leaves
the publisher's own bookkeeping alone. No copy is an error, never a skip, except
for the two reports declared lost whose findings we already hold in full.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import time
from pathlib import Path
from tempfile import TemporaryDirectory

from services.audit_report_links import AuditReport, report_for_url

from .county_archive import ARCHIVE_CACHE_ORIGIN

logger = logging.getLogger("seeding.held_reports")

#: Private bytes, which must never reach the shared Actions cache. The nightly
#: takes them out with .github/scripts/drop_private_pdf_copies.py.
PRIVATE_STORE = "receipt_store"
PRIVATE_ORIGINS = frozenset({ARCHIVE_CACHE_ORIGIN, PRIVATE_STORE})
NEW_ADDRESS = "publisher_new_address"
EARLIER_DOWNLOAD = "earlier_download"
#: Every origin that supplies bytes without the registered address answering.
CHECKED_COPY_ORIGINS = PRIVATE_ORIGINS | {NEW_ADDRESS, EARLIER_DOWNLOAD}


class NoCheckedCopy(ValueError):
    """No copy of a reviewed report could be read and confirmed."""


def matches(body: bytes, report: AuditReport) -> bool:
    return len(body) == report.size_bytes and hashlib.sha256(body).hexdigest() == report.sha256


def _install(cache_dir: Path, report: AuditReport, body: bytes, origin: str) -> None:
    from .pdf_download import _cache_paths

    pdf, sidecar = _cache_paths(cache_dir, report.old_url)
    cache_dir.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".held-", dir=cache_dir) as staging:
        staged = Path(staging) / "report.pdf"
        staged.write_bytes(body)
        note = Path(staging) / "report.json"
        note.write_text(json.dumps({
            "url": report.old_url, "created_at": time.time(), "bytes": len(body),
            "sha256": report.sha256, "fingerprint": None, "restored_from": origin,
        }))
        # The note first: a private file must never sit here without its mark.
        os.replace(note, sidecar)
        os.replace(staged, pdf)


def _from_new_site(client, settings, report: AuditReport) -> bytes:
    with TemporaryDirectory(prefix="held-report-") as folder:
        target = Path(folder) / "report.pdf"
        client.download_to_file(
            report.site_url, target, max_seconds=settings.audits_volume_download_timeout_seconds,
            max_bytes=settings.pdf_download_max_bytes, raise_for_status=True,
        )
        return target.read_bytes()


def ensure_checked_copy(client, settings, url: str, site=None) -> dict | None:
    """Put a copy with the reviewed fingerprint where the fetch step looks.

    Returns None for an address that isn't one of our reviewed volumes, else
    ``{key, title, from, url}``. ``url`` is the file on the new site, or null.
    """
    from .oag_discovery import site_reading
    from .pdf_download import _cache_paths, cached_pdf_meta

    report = report_for_url(url)
    if report is None or url != report.old_url:
        return None
    online = site_reading(site).by_fingerprint().get(report.sha256) if site is not None else None
    facts = {"key": report.key, "title": report.title, "url": online.url if online else None}
    cache_dir = settings.cache_path.expanduser() / "pdfs"
    pdf, _ = _cache_paths(cache_dir, url)
    if pdf.is_file() and pdf.stat().st_size == report.size_bytes:
        body = pdf.read_bytes()
        if matches(body, report):
            note = cached_pdf_meta(cache_dir, url)
            marked = note.get("restored_from") in CHECKED_COPY_ORIGINS
            origin = note["restored_from"] if marked else EARLIER_DOWNLOAD
            made = note.get("created_at")
            recent = type(made) in (int, float) and 0 <= time.time() - made < settings.pdf_cache_ttl_seconds / 2
            if not (marked and recent and note.get("sha256") == report.sha256):
                _install(cache_dir, report, body, origin)
            return {**facts, "from": origin}
    problems = []
    try:
        store = getattr(client, "receipt_store", None)
        if store is None:
            raise LookupError("no private store configured")
        body = store.read(report.sha256)
        if matches(body, report):
            _install(cache_dir, report, body, PRIVATE_STORE)
            return {**facts, "from": PRIVATE_STORE}
        problems.append("our stored file is not the one we reviewed")
    except Exception as exc:
        # The class only: a storage error can name private objects.
        problems.append(f"private store: {type(exc).__name__}")
    if online is not None:
        try:
            body = _from_new_site(client, settings, report)
            if matches(body, report):
                _install(cache_dir, report, body, NEW_ADDRESS)
                return {**facts, "from": NEW_ADDRESS}
            problems.append("the publisher's new file is not the one we reviewed")
        except Exception as exc:
            problems.append(f"new site: {type(exc).__name__}")
    raise NoCheckedCopy(f"no checked copy of {report.title} could be read ({'; '.join(problems)})")
