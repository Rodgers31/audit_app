"""Every Auditor-General report link we publish still opens the file we read.

When the Auditor-General's site does not serve us, that is a gap: the link may
be fine. A dead link, a changed file or our own page failing is a problem.
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from html import escape

import httpx
from sqlalchemy import func, select

from seeding.config import SeedingSettings
from seeding.http_client import create_http_client
from seeding.nightly_checks import Gap
from seeding.oag_discovery import MAX_AT_ONCE, fingerprint_of, read_site
from seeding.publisher_outage import no_answer
from services.audit_report_links import NOT_ONLINE, open_url, report_for_url, reports

NAME = "Every report link opens and is still the same file."


def _why(exc: Exception) -> str:
    if isinstance(exc, httpx.HTTPStatusError):
        return f"it answers {exc.response.status_code}"
    return str(exc) if type(exc).__name__ == "SiteNotRead" else f"it didn't answer ({type(exc).__name__})"


def _statement_page(address: str) -> str:
    response = httpx.get(address, timeout=30, follow_redirects=True)
    response.raise_for_status()
    return response.text


def cited_reports(session) -> list[tuple[str, str, int]]:
    """``(address, title, findings)`` for every report a published finding cites."""
    from models import Audit, SourceDocument

    return [tuple(row) for row in session.execute(
        select(SourceDocument.url, SourceDocument.title, func.count(Audit.id))
        .join(Audit, Audit.source_document_id == SourceDocument.id)
        .where(Audit.publishable.is_(True))
        .group_by(SourceDocument.id, SourceDocument.url, SourceDocument.title)
        .order_by(SourceDocument.id)
    )]


def problems_with_links(cited, site_client, *, statement_page=_statement_page) -> list[str]:
    problems = []
    for address, title, findings in cited:
        if report_for_url(address) is None:
            problems.append(f"{findings} finding(s) cite \"{title}\", which isn't on our list of reports, "
                            "so we can't say where it opens.")

    def check(report):
        try:
            if report.site_url:
                if fingerprint_of(site_client.head(report.site_url)) != report.sha256:
                    return f"{report.title}: the publisher's link now opens a different file."
            elif escape(NOT_ONLINE) not in statement_page(open_url(report)):
                return f"{report.title}: our page doesn't say the report isn't online."
        except Exception as exc:
            said = f"{report.title}: the link doesn't open: {_why(exc)}."
            return Gap(said) if report.site_url and no_answer(exc) else said
        return None

    with ThreadPoolExecutor(MAX_AT_ONCE) as pool:
        problems.extend(p for p in pool.map(check, reports()) if p)

    reading = read_site(site_client)
    problems.extend((Gap if e in reading.unavailable_errors else str)(
        f"The Auditor-General's site couldn't be read in full: {e}") for e in reading.errors)
    online = reading.by_fingerprint()
    problems.extend(
        f"{r.title} is on the Auditor-General's site again, at {online[r.sha256].url}. "
        "We still say it isn't online."
        for r in reports() if r.site_url is None and r.sha256 in online
    )
    return problems


def run(session) -> list[str]:
    from seeding.domains.audits.transport import OfficialSiteClient

    with create_http_client(SeedingSettings()) as client:
        return problems_with_links(cited_reports(session), OfficialSiteClient(client))
