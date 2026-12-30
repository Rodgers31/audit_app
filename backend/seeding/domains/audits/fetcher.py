"""National report discovery, and the older text helpers for one report's PDF.

Discovery reads the Auditor-General's new website once per run, through
``seeding/oag_discovery.py``. The ways this module used to look for reports
(``wp-json``, links on the old home page and ``/reports/``) went with the old
site in December 2026, and so did the fixture path that depended on them.

What remains below reads one PDF: embedded text first, then OCR (PDFium and
Tesseract, page-capped by ``audits_ocr_max_pages``) when
``SEED_AUDITS_OCR_ENABLED`` is on, and the fiscal-year helpers.
"""

from __future__ import annotations

import logging
import re
import tempfile
from importlib.util import find_spec
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from ...config import SeedingSettings
from ...http_client import SeedingHttpClient
from ...isolated_parser import isolated
from ...oag_discovery import not_held, site_reading
from ...utils import slugify_entity
from services import audit_report_links
from .transport import PDF_MAX_BYTES, get_official_body

logger = logging.getLogger("seeding.audits.fetcher")


def discover_national_reports(client, *, diagnostics: Optional[Dict[str, Any]] = None) -> List[str]:
    """The national reports we hold, so a new database gets them too.

    A report we DON'T hold is named in ``diagnostics`` and the log instead of
    being read in: the national reader takes the year and layout from the old
    file names, which the new site doesn't have, so a person decides.
    """
    reading = site_reading(client)
    found = [r for r in not_held(reading) if r.is_national_volume]
    if diagnostics is not None:
        diagnostics["attempted_queries"] += 1
        diagnostics["failures"].extend(reading.errors)
        if reading.unavailable_errors:
            diagnostics["unavailable_errors"] = list(reading.unavailable_errors)
        if not reading.errors:
            diagnostics["successful_queries"] += 1
        diagnostics["not_held"] = [
            {"title": r.title, "fiscal_year": r.fiscal_year, "url": r.url, "sha256": r.sha256}
            for r in found
        ]
    for report in found:
        logger.info("National report we don't hold: %s, %s: %s",
                    report.title, report.fiscal_year, report.url)
    if reading.host is None:
        return []
    return [r.old_url for r in audit_report_links.reports() if r.scope == "national"]


def _download_and_parse_audit_pdf(
    client: SeedingHttpClient,
    pdf_url: str,
    settings: SeedingSettings,
) -> Optional[List[Dict[str, Any]]]:
    """Download and attempt to parse an OAG audit report PDF.

    Embedded-text extraction first (pdfplumber); when the PDF is a
    scanned image (OAG's norm) and ``audits_ocr_enabled`` is on, fall
    back to OCR via pdf2image + pytesseract.
    """
    tmp_path: Optional[Path] = None
    if find_spec("pdfplumber") is None:
        logger.warning(
            "pdfplumber not available — cannot parse OAG PDFs. "
            "Install: pip install pdfplumber"
        )
        return None

    try:
        response = get_official_body(client, pdf_url,
            max_seconds=settings.pdf_download_timeout_seconds,
            max_bytes=min(settings.pdf_download_max_bytes, PDF_MAX_BYTES))

        with tempfile.NamedTemporaryFile(
            suffix=".pdf", delete=False, prefix="oag_audit_"
        ) as tmp:
            tmp.write(response.content)
            tmp_path = Path(tmp.name)

        logger.info(
            "Downloaded OAG PDF (%d bytes) to %s",
            len(response.content),
            tmp_path,
        )

        full_text = _read_audit_pdf_text(
            tmp_path, ocr_enabled=settings.audits_ocr_enabled,
            ocr_max_pages=settings.audits_ocr_max_pages,
        )

        if not full_text.strip():
            return None

        # Extract audit findings using pattern matching
        findings = _extract_findings_from_text(full_text, pdf_url)

        return findings if findings else None

    finally:
        if tmp_path and tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass


@isolated("pdf_path")
def _read_audit_pdf_text(
    pdf_path: Path, *, ocr_enabled: bool, ocr_max_pages: int,
) -> str:
    import pdfplumber

    chunks = []
    with pdfplumber.open(pdf_path) as pdf:
        for page in pdf.pages[:50]:
            text = page.extract_text()
            if text:
                chunks.append(text + "\n")
    full_text = "".join(chunks)
    if full_text.strip():
        return full_text
    if ocr_enabled:
        return _ocr_pdf_text(pdf_path, max_pages=ocr_max_pages)
    logger.info("PDF appears to contain no extractable text (scanned image; OCR disabled)")
    return ""


def _ocr_pdf_text(pdf_path: Path, max_pages: int = 30) -> str:
    """OCR a scanned PDF into text using bounded Poppler and Tesseract calls.

    Returns "" when the OCR stack isn't installed or fails — callers
    treat that identically to a text-less PDF. Pages are rendered one
    at a time (not the whole document) so a 700-page report doesn't
    hold hundreds of rasterised pages in memory.
    """
    from ...native_ocr import page_count, read_page

    try:
        total_pages = page_count(pdf_path)
    except Exception as exc:
        logger.warning("OCR: could not read PDF info: %s", exc)
        return ""

    pages_to_read = min(total_pages, max_pages)
    logger.info(
        "OCR: extracting %d/%d pages from %s",
        pages_to_read,
        total_pages,
        pdf_path.name,
    )

    chunks: List[str] = []
    for page_no in range(1, pages_to_read + 1):
        try:
            text = read_page(pdf_path, page_no)
            if text.strip():
                chunks.append(text)
        except Exception as exc:
            logger.warning("OCR failed on page %d: %s", page_no, exc)
            break

    text = "\n".join(chunks)
    logger.info("OCR: extracted %d characters", len(text))
    return text


# ── Fiscal-period derivation ──────────────────────────────────────────
# Kenya's fiscal year runs 1 July → 30 June. Every persisted audit
# finding MUST carry a period_label + start/end dates (the parser drops
# any finding missing them, and the writer keys a FiscalPeriod off them).
# The FY the accounts cover is reliably present in the OAG report
# filename ("...-Homa-Bay-2021-2022.pdf",
# "...-NATIONAL-GOVERNMENT-2024-2025.pdf") and, failing that, on the
# cover page ("...for the year ended 30 June 2022"). We derive it from
# the source URL first, then the report text.

# FY spans as they appear in filenames/URLs and inline text:
# 2021-2022, 2021_2022, 2021/2022, 2021-22, 2022/23, 2021–2022 (en-dash).
_FY_SPAN_RE = re.compile(r"(20\d{2})\s*[/_–-]\s*(20\d{2}|\d{2})")
# Cover-page phrasing: "for the year ended 30 June 2022".
_YEAR_ENDED_RE = re.compile(
    r"year\s+ended\s+\d{1,2}(?:st|nd|rd|th)?\s+june\s+(20\d{2})",
    re.IGNORECASE,
)


def _fy_from_span(
    y1: int, y2: int
) -> Optional[Tuple[str, str, str, int]]:
    """Build (period_label, start_date, end_date, audit_year) for a
    consecutive-year Kenyan FY (July y1 → June y2).

    Returns None when y1/y2 aren't a consecutive pair — this guards
    against multi-year ranges (e.g. a "2019-2023" strategic-plan span)
    being mistaken for a single fiscal year. audit_year is the END year
    (the "year ended 30 June {y2}" the report audits).
    """
    if y2 == y1 + 1:
        return (f"{y1}/{y2}", f"{y1}-07-01", f"{y2}-06-30", y2)
    return None


def _derive_fiscal_period(
    source: str, text: str
) -> Tuple[Optional[str], Optional[str], Optional[str], Optional[int]]:
    """Best-effort fiscal period for an OAG report.

    Order of preference: source URL/filename (most reliable) → an FY
    span in the first pages of text → a "year ended 30 June YYYY" cover
    line. Returns (period_label, start_date, end_date, audit_year); each
    element is None when the FY cannot be determined, in which case the
    finding is intentionally left unattributed (and dropped downstream)
    rather than stamped with a guessed period.
    """
    head = text[:4000] if text else ""
    for candidate in (source or "", head):
        # Scan ALL spans, not just the first: an OAG upload URL embeds a
        # publish date ("/wp-content/uploads/2023/11/") that matches the
        # span shape but isn't a fiscal year — the consecutive-year check
        # in _fy_from_span rejects it, so we keep looking for the real FY.
        for match in _FY_SPAN_RE.finditer(candidate):
            y1 = int(match.group(1))
            y2_raw = match.group(2)
            # "2021-22" → 2022; "2021-2022" → 2022.
            y2 = int(y2_raw) if len(y2_raw) == 4 else (y1 // 100) * 100 + int(y2_raw)
            fy = _fy_from_span(y1, y2)
            if fy:
                return fy
    if text:
        match = _YEAR_ENDED_RE.search(text)
        if match:
            y2 = int(match.group(1))
            fy = _fy_from_span(y2 - 1, y2)
            if fy:
                return fy
    return (None, None, None, None)


def _extract_findings_from_text(
    text: str, source_url: str
) -> List[Dict[str, Any]]:
    """Extract structured audit findings from OAG report text.

    OAG reports follow common patterns:
    - Numbered findings (e.g., "1.", "2.", "3.")
    - County headers followed by finding descriptions
    - Key phrases: "irregular", "unaccounted", "unsupported",
      "pending", "variance", "over-expenditure"
    """
    findings: List[Dict[str, Any]] = []

    # Fiscal period is document-level: derive it once from the source
    # filename / report text and stamp every finding with it. Without a
    # period_label + start/end dates the parser drops the finding.
    period_label, start_date, end_date, audit_year = _derive_fiscal_period(
        source_url, text
    )

    # Try to find county-specific sections
    county_pattern = re.compile(
        r'(?:County Government of|County Assembly of)\s+([A-Za-z\s]+?)(?:\n|$)',
        re.IGNORECASE,
    )

    # Split by numbered findings
    finding_pattern = re.compile(
        r'(?:^|\n)\s*(\d+)\.\s*(.+?)(?=\n\s*\d+\.|$)',
        re.DOTALL,
    )

    # Extract severity keywords
    severity_keywords = {
        "critical": ["fraud", "loss", "missing", "theft", "embezzlement"],
        "high": ["irregular", "unaccounted", "unsupported", "unauthorized"],
        "medium": ["variance", "over-expenditure", "under-collection", "pending"],
        "low": ["delay", "non-compliance", "weakness", "recommendation"],
    }

    current_county = None
    sections = text.split("\n\n")

    for section in sections:
        # Check for county header
        county_match = county_pattern.search(section)
        if county_match:
            current_county = county_match.group(1).strip()

        # Look for finding-like content
        if len(section) > 100 and any(
            kw in section.lower()
            for kws in severity_keywords.values()
            for kw in kws
        ):
            # Determine severity
            severity = "INFO"
            section_lower = section.lower()
            for level, keywords in severity_keywords.items():
                if any(kw in section_lower for kw in keywords):
                    severity = level.upper()
                    break

            # Extract amount if mentioned
            amount_match = re.search(
                r'Ks?h\.?\s*([\d,]+(?:\.\d+)?)\s*(?:million|billion)?',
                section,
                re.IGNORECASE,
            )
            amount = None
            if amount_match:
                try:
                    raw = amount_match.group(1).replace(",", "")
                    amount = float(raw)
                    if "billion" in section[amount_match.start():amount_match.end() + 20].lower():
                        amount *= 1e9
                    elif "million" in section[amount_match.start():amount_match.end() + 20].lower():
                        amount *= 1e6
                except ValueError:
                    pass

            entity = current_county or "National Government"
            # slugify_entity collapses punctuation (incl. apostrophes) so
            # "Murang'a" normalises to "muranga" — matches the DB slug
            # format. Prior `.lower().replace(" ", "-")` left apostrophes
            # in place and triggered "Unknown entity slug" warnings.
            entity_slug = slugify_entity(entity, county_suffix=bool(current_county))

            # Truncate finding text to reasonable length
            finding_text = section.strip()[:500]

            findings.append({
                "entity_slug": entity_slug,
                "entity": f"{entity} County" if current_county else entity,
                "period_label": period_label or "",
                "start_date": start_date,
                "end_date": end_date,
                "finding_text": finding_text,
                "severity": severity,
                "recommended_action": "",
                "reference": f"OAG-{len(findings) + 1:04d}",
                "query_type": "financial_audit",
                "amount": amount,
                "status": "pending",
                "audit_year": audit_year,
                "source_url": source_url,
                "source": "Office of the Auditor General",
                "data_quality": "official",
            })

    logger.info("Extracted %d findings from OAG PDF text", len(findings))
    return findings


__all__ = ["discover_national_reports"]
