"""The Auditor-General reports behind our findings, and where each one opens.

``/open`` always answers: it sends a reader to the publisher's page, or says
plainly that the report isn't online. ``/copy`` serves our own checked copy. It
is switched off (404) until the owner confirms we may share the reports.
"""
from __future__ import annotations

import hashlib
import io
import logging
import threading
from functools import lru_cache
from html import escape

from fastapi import APIRouter, HTTPException, Path, Query, Response
from fastapi.responses import HTMLResponse, RedirectResponse

from services import audit_report_links as links

logger = logging.getLogger(__name__)
router = APIRouter(prefix=links.ROUTE, tags=["Auditor-General reports"])

_KEY = Path(pattern="^[0-9a-f]{12}$")
_PAGE = Query(default=None, ge=1, le=9999)
_PICTURE_WIDTH = 1240  # an A4 page at 150 dots to the inch: small print stays readable
#: PDFium is not safe to use from two threads at once.
_PDFIUM = threading.Lock()


def _report(key: str) -> links.AuditReport:
    report = links.report_by_key(key)
    if report is None:
        raise HTTPException(404, "We don't have a report with that key.")
    return report


def _document(title: str, body: str) -> HTMLResponse:
    return HTMLResponse(
        "<!doctype html><html lang='en'><head><meta charset='utf-8'>"
        "<meta name='viewport' content='width=device-width,initial-scale=1'>"
        "<meta name='robots' content='noindex'>"
        f"<title>{escape(title)} | AuditGava</title><style>"
        "body{font:17px/1.5 system-ui,sans-serif;color:#1c2b22;background:#fff;margin:0}"
        "main{max-width:44rem;margin:0 auto;padding:1.5rem 1rem 3rem}"
        "h1{font-size:1.5rem;line-height:1.25;margin:0 0 .75rem}a{color:#14532d}"
        ".note{border:1px solid #9a7b1f;background:#fdf8e7;padding:.75rem 1rem;border-radius:8px}"
        "img{display:block;width:100%;height:auto;border:1px solid #cfd8d2;margin:1rem 0}"
        "</style></head><body><main>" + body + "</main></body></html>",
        headers={"Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff",
                 "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'"},
    )


@router.get("")
def list_reports():
    """Every volume our findings come from, with where it opens."""
    return links.report_list()


@router.get("/{key}/open")
def open_report(key: str = _KEY, page: int | None = _PAGE):
    report = _report(key)
    if report.site_url:
        return RedirectResponse(links.open_url(report, page), status_code=302)
    where = f" The finding is on page {page} of the PDF." if report.has_page(page) else ""
    copy = links.copy_url(report, page)
    offer = f"<p><a href='{escape(copy)}'>Open our copy</a></p>" if copy else ""
    return _document(
        "This report isn't online",
        "<h1>This report isn't online</h1>"
        f"<p><strong>{escape(report.title)}</strong></p>"
        f"<p>{escape(links.NOT_ONLINE)} It didn't move to their new site in December 2026.{where}</p>"
        "<p>We read it from a copy we saved and checked before then.</p>"
        f"{offer}<p><a href='{links.SITE}/audit-reports'>See the reports the Auditor-General has online</a></p>",
    )


# ── our own copies: off until the owner switches them on ─────────────────
def _require_copies() -> None:
    if not links.copies_enabled():
        raise HTTPException(404, "We don't share copies of the reports.")


@lru_cache(maxsize=1)
def _held_bytes(sha256: str) -> bytes:
    """The PDF from our private store, checked against its fingerprint."""
    from seeding.config import SeedingSettings
    from services.receipt_store import configured_receipt_store

    body = configured_receipt_store(SeedingSettings()).read(sha256)
    if hashlib.sha256(body).hexdigest() != sha256:
        raise ValueError("held copy differs from the reviewed file")
    return body


def _copy(report: links.AuditReport) -> bytes:
    try:
        return _held_bytes(report.sha256)
    except Exception as exc:
        # The provider's message can name private storage. Log only its class.
        logger.error("Held copy of %s unavailable: %s", report.key, type(exc).__name__)
        raise HTTPException(503, "Our copy can't be read right now. Try again later.") from None


@lru_cache(maxsize=16)
def _picture(sha256: str, page: int) -> bytes:
    import pypdfium2

    with _PDFIUM:
        document = pypdfium2.PdfDocument(_held_bytes(sha256))
        try:
            sheet = document[page - 1]
            image = sheet.render(scale=_PICTURE_WIDTH / sheet.get_width()).to_pil()
        finally:
            document.close()
    out = io.BytesIO()
    image.save(out, format="PNG", optimize=True)
    return out.getvalue()


@router.get("/{key}/copy")
def open_copy(key: str = _KEY, page: int | None = _PAGE):
    """Our copy at one page. A picture, because iPhones open every PDF at page 1."""
    _require_copies()
    report = _report(key)
    page = page or 1
    if not report.has_page(page):
        raise HTTPException(404, f"This report has {report.pages} pages.")
    base = f"{links.ROUTE}/{report.key}/copy"
    publisher = (f"<a href='{escape(links.open_url(report, page))}'>Open the Auditor-General's own file</a>"
                 if report.site_url else escape(links.NOT_ONLINE))
    steps = " ".join(
        f"<a href='{base}?page={n}'>{label}</a>"
        for n, label in ((page - 1, "Page before"), (page + 1, "Next page")) if report.has_page(n)
    )
    return _document(
        f"Page {page}, {report.title}",
        "<p class='note'><strong>This is AuditGava's copy.</strong> The Auditor-General wrote the report. "
        f"We saved the file and haven't changed it. {publisher}</p>"
        f"<h1>{escape(report.title)}</h1><p>Page {page} of {report.pages}. {steps}</p>"
        f"<img src='{base}/pages/{page}.png' alt='Page {page} of the report'>"
        f"<p><a href='{base}.pdf#page={page}'>Open the whole PDF ({report.size_mb} MB)</a></p>"
        f"<p>File fingerprint (SHA-256): <code style='word-break:break-all'>{report.sha256}</code></p>",
    )


@router.get("/{key}/copy.pdf")
def copy_pdf(key: str = _KEY):
    _require_copies()
    report = _report(key)
    return Response(_copy(report), media_type="application/pdf", headers={
        "Content-Disposition": f'inline; filename="auditgava-copy-{report.key}.pdf"',
        "ETag": f'"{report.sha256}"', "X-Robots-Tag": "noindex",
        "Cache-Control": "public, max-age=86400",
    })


@router.get("/{key}/copy/pages/{page}.png")
def copy_picture(key: str = _KEY, page: int = Path(ge=1, le=9999)):
    _require_copies()
    report = _report(key)
    if not report.has_page(page):
        raise HTTPException(404, f"This report has {report.pages} pages.")
    _copy(report)  # answers 503 when the copy can't be read
    return Response(_picture(report.sha256, page), media_type="image/png",
                    headers={"Cache-Control": "public, max-age=86400", "X-Robots-Tag": "noindex"})
