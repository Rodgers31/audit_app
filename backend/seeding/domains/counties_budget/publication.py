"""Explicit publisher date from retained PDF bytes; no JSON self-attestation.

A full publication date comes from an explicit PDF label or the reviewed CoB
annual download post paired with its exact PDF. Report periods, month-only
dates, file metadata and retrieval timestamps do not establish publication.
"""
from copy import deepcopy
from datetime import date, datetime, timezone
import hashlib
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

from httpx import HTTPError
from sqlalchemy import select

from ...isolated_parser import isolated
from services.response_receipts import acquisition_is_intact, copy_receipt, receipt_is_sealed, seal_receipt, persist_receipt

_AUTHORITY = object()
WPDM_ANNUAL_URL = (
    "https://cob.go.ke/download/county-governments-budget-implementation-review-report-"
    "for-the-financial-year-2025-26/?wpdmdl=16482"
)
WPDM_ANNUAL_PERIOD = "FY2025/26"
_WPDM_ANNUAL_SHA = "919930622bc9fbc0c0b5cdcb566219e4f1432e7c9a3329dfd5bb23616cd33c20"
_WPDM_ANNUAL_BYTES = 53_561_130
_WPDM_PUBLISHED_AT = "2026-09-25T09:44:44+00:00"
PDF_EXTRACTOR = "cob-publication-date-v1"
WPDM_EXTRACTOR = "cob-wpdm-publication-date-v1"
WPDM_POST_UNAVAILABLE = "publication_wpdm_post_unavailable"
WPDM_POST_UNREVIEWED = "publication_wpdm_post_unreviewed"
WPDM_RECHECK_REFUSALS = frozenset({WPDM_POST_UNAVAILABLE, WPDM_POST_UNREVIEWED})


def reviewed_wpdm_artifact(url, digest):
    return url == WPDM_ANNUAL_URL and digest == _WPDM_ANNUAL_SHA

_LABEL = re.compile(r"^(?:Publication date|Published on):[ \t]*(.+?)[ \t]*$", re.IGNORECASE)

_MONTHS = {name.lower(): i for i, name in enumerate(("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"), 1)}


def _hash(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


class PublicationDateEvidence:
    """Runtime-only, mutation-detecting authority; serialization loses admission."""
    def __init__(self, value, receipt, *, publisher_receipt=None, _authority=None):
        if _authority is not _AUTHORITY:
            raise TypeError("Publication dates require actual retained PDF parsing")
        self.value, self.receipt = deepcopy(value), deepcopy(receipt)
        self.publisher_receipt = deepcopy(publisher_receipt)
        self._snapshot = _hash(self.value)

    def __deepcopy__(self, memo):
        copied = PublicationDateEvidence(self.value, self.receipt,
                                         publisher_receipt=self.publisher_receipt, _authority=_AUTHORITY)
        copied._snapshot = self._snapshot
        memo[id(self)] = copied
        return copied

    def __reduce_ex__(self, protocol):
        return dict, (self.value,)


def _full_date(raw):
    if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", raw):
        return date.fromisoformat(raw)
    match = re.fullmatch(r"([0-9]{1,2}) ([A-Za-z]+) ([0-9]{4})", raw)
    if match and match[2].lower() in _MONTHS:
        return date(int(match[3]), _MONTHS[match[2].lower()], int(match[1]))
    raise ValueError("Explicit full publisher publication date unavailable")


@isolated("path")
def _publication_candidates(path):
    import pdfplumber
    candidates = []
    with pdfplumber.open(path, pages=[1, 2, 3]) as pdf:
        for page in pdf.pages:
            try:
                text = page.extract_text() or ""
                if len(text) > 100000:
                    return None
                for line in text.splitlines():
                    match = _LABEL.fullmatch(line.strip())
                    if match:
                        candidates.append((_full_date(match[1]), page.page_number, line.strip()))
            finally:
                page.close()
    return candidates


def capture_publication_date(path: Path, receipt):
    """Read actual PDF text under an intact fresh financial-parser acquisition.

    Failure returns an explicit unavailable reason, never a guessed date.
    Retention/DB failures during later binding propagate and roll back ingestion.
    """
    if not acquisition_is_intact(receipt) or receipt.get("parser_result_origin"):
        return None, "publication_acquisition_unavailable"
    try:
        url = urlsplit(receipt["request_url"])
        if (url.scheme != "https" or url.hostname not in ("cob.go.ke", "www.cob.go.ke")
                or url.username or url.password or url.port not in (None, 443)
                or receipt.get("status") != 200 or type(receipt.get("status")) is not int
                or str(receipt.get("content_type", "")).split(";")[0].strip().lower() != "application/pdf"):
            return None, "publication_official_pdf_required"
        size = receipt.get("byte_size")
        if type(size) is not int or not 0 < size <= 64 * 1024 * 1024 or path.stat().st_size != size:
            return None, "publication_retained_bytes_mismatch"
        body = path.read_bytes()
        if (hashlib.sha256(body).hexdigest() != receipt.get("digest")
                or len(body) != receipt.get("byte_size")
                or receipt.get("byte_check", {}).get("status") != "matched"
                or receipt._store.read(receipt["storage_key"]) != body):
            return None, "publication_retained_bytes_mismatch"
        candidates = _publication_candidates(path)
        if candidates is None:
            return None, "publication_page_text_limit"
        if len(candidates) != 1:
            return None, "publication_date_missing_or_ambiguous"
        published, page, span = candidates[0]
        acquired = datetime.fromisoformat(receipt["acquired_at"])
        if acquired.tzinfo is None or published > acquired.date():
            return None, "publication_date_chronology_invalid"
        if hashlib.sha256(path.read_bytes()).hexdigest() != receipt["digest"]:
            return None, "publication_source_changed_during_parse"
        value = {"version": 1, "publication_date": published.isoformat(), "digest": receipt["digest"],
                 "request_url": receipt["request_url"], "locator": {"page": page, "text_span": span}}
        captured = copy_receipt(receipt, parser_version=PDF_EXTRACTOR)
        seal_receipt(captured, [value])
        return PublicationDateEvidence(value, captured, _authority=_AUTHORITY), None
    except (ValueError, TypeError, KeyError, OSError, AttributeError):
        return None, "publication_date_evidence_invalid"


def _reviewed_wpdm_pdf(receipt):
    return (
        receipt.get("request") == {"method": "GET", "url": WPDM_ANNUAL_URL}
        and receipt.get("request_url") == receipt.get("response_url") == WPDM_ANNUAL_URL
        and type(receipt.get("status")) is int and receipt["status"] == 200
        and receipt.get("source_kind") == "pdf"
        and str(receipt.get("content_type", "")).split(";")[0].lower() == "application/pdf"
        and receipt.get("digest") == receipt.get("storage_key") == _WPDM_ANNUAL_SHA
        and receipt.get("byte_size") == _WPDM_ANNUAL_BYTES
        and receipt.get("byte_check", {}).get("status") == "matched"
        and receipt["byte_check"].get("sha256") == _WPDM_ANNUAL_SHA
        and "retained_pdf_validation" not in receipt
    )


def reviewed_wpdm_publication(value, receipt):
    """Validate the stored, budget-specific PDF/post association without HTTP."""
    from ...cob_report_metadata import publisher_page_url, validate_stored_post

    try:
        page, post_id = publisher_page_url(WPDM_ANNUAL_URL)
        post = value["publication_authority"]
        acquired = datetime.fromisoformat(receipt["acquired_at"])
        checked = datetime.fromisoformat(receipt["byte_check"]["checked_at"])
        post_checked = datetime.fromisoformat(post["receipt"]["byte_check"]["checked_at"])
        now = datetime.now(timezone.utc)
        if (
            not _reviewed_wpdm_pdf(receipt)
            or type(value["version"]) is not int or value["version"] != 1 or value["publication_date"] != _WPDM_PUBLISHED_AT[:10]
            or value["digest"] != _WPDM_ANNUAL_SHA or value["request_url"] != WPDM_ANNUAL_URL
            or value["locator"] != {"post_url": page, "post_id": post_id}
            or acquired.utcoffset() is None or checked.utcoffset() is None or not acquired <= checked <= now
            or post_checked.utcoffset() is None or post_checked > now
            or post["published_at"] != _WPDM_PUBLISHED_AT
        ):
            return False
        validate_stored_post({
            "publication_authority": post, "document_url": WPDM_ANNUAL_URL,
            "document_checksum": _WPDM_ANNUAL_SHA, "period": f"FY {WPDM_ANNUAL_PERIOD[2:]}",
            "published_on": value["publication_date"],
        }, receipt)
        return True
    except (ValueError, TypeError, KeyError, AttributeError):
        return False


def capture_wpdm_publication(path, receipt, publisher_loader):
    """Obtain a full day for the exact annual edition from the paired post."""
    from ...native_report_authority import capture_pdf_report

    if not acquisition_is_intact(receipt) or not _reviewed_wpdm_pdf(receipt):
        return None, "publication_wpdm_artifact_unreviewed"
    # The existing county-annual report parser verifies the whole-year cover,
    # exact post and PDF pairing. Only its source evidence crosses this seam.
    direct, refusal = capture_publication_date(path, receipt)
    if direct is not None or refusal != "publication_date_missing_or_ambiguous":
        return direct, refusal
    try:
        publisher = publisher_loader()
        if publisher is None:
            return None, WPDM_POST_UNAVAILABLE
        report, _ = capture_pdf_report(path, receipt, domain="pending_bills", publisher_receipt=publisher)
        if report is None or report.publisher_receipt is None:
            return None, WPDM_POST_UNREVIEWED
        post = report.value["publication_authority"]
        value = {
            "version": 1, "publication_date": report.value["published_on"],
            "digest": report.value["document_checksum"], "request_url": report.value["document_url"],
            "locator": {"post_url": post["post_url"], "post_id": post["post_id"]},
            "publication_authority": post,
        }
        if not reviewed_wpdm_publication(value, receipt):
            return None, WPDM_POST_UNREVIEWED
        captured = seal_receipt(copy_receipt(receipt, parser_version=WPDM_EXTRACTOR), [value])
        return PublicationDateEvidence(value, captured,
            publisher_receipt=report.publisher_receipt, _authority=_AUTHORITY), None
    except (HTTPError, OSError):
        return None, WPDM_POST_UNAVAILABLE


def retained_wpdm_publication_is_valid(session, source):
    """Recheck the previously bound day without minting a new publication receipt."""
    from models import Country, Extraction

    metadata = source.meta or {}
    proof = metadata.get("publication_date_evidence")
    if (not isinstance(proof, dict) or type(proof.get("extraction_id")) is not int
            or proof.get("publication_date") != metadata.get("publication_date")
            or not reviewed_wpdm_artifact(source.url, metadata.get("sha256"))):
        return False
    country_iso = session.scalar(select(Country.iso_code).where(Country.id == source.country_id))
    extraction = session.get(Extraction, proof["extraction_id"], populate_existing=True)
    if (country_iso != "KEN" or extraction is None or extraction.source_document_id != source.id
            or extraction.page_number is not None or extraction.extractor != WPDM_EXTRACTOR):
        return False
    stored = extraction.extracted_json
    receipt = stored.get("response_receipt") if isinstance(stored, dict) else None
    return matches_wpdm_receipt(proof, receipt)


def matches_wpdm_receipt(proof, receipt):
    observed = {key: value for key, value in proof.items() if key != "extraction_id"}
    return (
        isinstance(receipt, dict) and receipt.get("parser_version") == WPDM_EXTRACTOR
        and receipt.get("observations") == [observed]
        and reviewed_wpdm_publication(observed, receipt)
    )


def bind_publication_date(session, source, evidence, *, digest):
    """Bind only the actual parser capability to its unchanged retained receipt."""
    if (not isinstance(evidence, PublicationDateEvidence) or evidence._snapshot != _hash(evidence.value)
            or not receipt_is_sealed(evidence.receipt) or evidence.receipt.get("observations") != [evidence.value]
            or evidence.value.get("digest") != digest or evidence.value.get("request_url") != source.url):
        return None, "publication_parser_authority_unavailable"
    extractor = evidence.receipt.get("parser_version")
    if extractor not in (PDF_EXTRACTOR, WPDM_EXTRACTOR):
        return None, "publication_parser_authority_unavailable"
    if extractor == WPDM_EXTRACTOR:
        from models import Country
        from ...native_report_authority import retained_body

        country_iso = session.scalar(select(Country.iso_code).where(Country.id == source.country_id))
        post = evidence.publisher_receipt
        if (
            country_iso != "KEN"
            or not reviewed_wpdm_publication(evidence.value, evidence.receipt)
            or not receipt_is_sealed(post)
            or dict(post) != evidence.value["publication_authority"]["receipt"]
        ):
            return None, WPDM_POST_UNREVIEWED
        # The inner receipt is stored as evidence inside the PDF extraction.
        # Recheck its retained bytes before the outer receipt is persisted.
        retained_body(post, "pending_bills", "text/html", exact_url=evidence.value["locator"]["post_url"])
    extraction = persist_receipt(session, source, evidence.receipt,
        extractor=extractor, page_number=evidence.value["locator"].get("page"))
    stored = extraction.extracted_json["response_receipt"]
    if stored.get("byte_check", {}).get("status") != "matched":
        if extractor == WPDM_EXTRACTOR:
            raise ValueError("Reviewed CoB annual PDF custody changed before commit")
        return None, "publication_retained_bytes_unavailable"
    return {**deepcopy(evidence.value), "extraction_id": extraction.id}, None
