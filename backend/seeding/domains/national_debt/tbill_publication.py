"""Bind optional CBK auction terms to retained signed result bytes."""
from datetime import datetime
from decimal import Decimal
from hashlib import sha256
import logging

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from models import DocumentStatus, DocumentType, Extraction, SourceDocument
from services.response_receipts import persist_receipt, receipt_is_sealed
from ...cbk_tbill_auction import (
    AUCTION_PARSER, MAX_AUCTION_PDF_BYTES, auction_manifest, parse_auction_rate, retained_auction_rate,
)
from .interest_terms import TERMS_KEY, absent_terms, validate_terms

logger = logging.getLogger(__name__)
_PUBLISHER = "Central Bank of Kenya"


def _auction(terms):
    if validate_terms(terms) or terms.get("rate_basis") != "auction_yield":
        return None
    claim = retained_auction_rate(terms.get("rate_source"))
    if claim and claim.accepted_bid_rate == Decimal(str(terms["rate_pct"])):
        return claim
    return None


def _matches_receipt(receipt, auction, store):
    if not isinstance(receipt, dict) or store is None:
        return False
    url = auction.edition.url
    digest = auction.document_sha256
    check = receipt.get("byte_check")
    size = receipt.get("byte_size")
    return (
        receipt.get("parser_version") == AUCTION_PARSER
        and receipt.get("request") == {"method": "GET", "url": url}
        and receipt.get("request_url") == receipt.get("response_url") == url
        and receipt.get("source_kind") == "pdf" and receipt.get("status") == 200
        and str(receipt.get("content_type", "")).split(";", 1)[0].strip().lower() == "application/pdf"
        and type(size) is int and 1 <= size <= MAX_AUCTION_PDF_BYTES
        and receipt.get("digest_scope") == "response.content"
        and receipt.get("digest") == receipt.get("storage_key") == digest
        and receipt.get("storage_scope") == getattr(store, "storage_scope", None)
        and isinstance(check, dict) and check.get("status") == "matched" and check.get("sha256") == digest
        and receipt.get("observations") == auction_manifest(auction)
    )


def _stored_matches(session, ref, auction, country_id, store):
    if type(ref) is not int or ref < 1 or store is None:
        return False
    row = session.execute(select(Extraction.extracted_json).join(SourceDocument)
        .where(Extraction.id == ref, Extraction.extractor == "pdf-receipt-v1", Extraction.page_number == 1,
               SourceDocument.country_id == country_id, SourceDocument.publisher == _PUBLISHER,
               SourceDocument.doc_type == DocumentType.LOAN, SourceDocument.url == auction.edition.url)).scalar_one_or_none()
    receipt = row.get("response_receipt") if isinstance(row, dict) else None
    if not _matches_receipt(receipt, auction, store):
        return False
    try:
        body = store.read(auction.document_sha256)
        return (len(body) == receipt.get("byte_size") and sha256(body).hexdigest() == auction.document_sha256
                and parse_auction_rate(auction.edition, body, auction.signed_date) == auction)
    except (OSError, RuntimeError, TypeError, ValueError):
        logger.warning("Retained CBK auction PDF could not be verified")
        return False


def _persist_auction(session, auction, receipt, country_id, store):
    try:
        with session.begin_nested():
            url = auction.edition.url
            source = session.scalars(select(SourceDocument).where(
                SourceDocument.url == url, SourceDocument.country_id == country_id,
                SourceDocument.publisher == _PUBLISHER, SourceDocument.doc_type == DocumentType.LOAN,
            ).order_by(SourceDocument.id)).first()
            if source is None:
                source = SourceDocument(url=url, country_id=country_id, publisher=_PUBLISHER,
                    title="CBK — Treasury Bills Auction Results", doc_type=DocumentType.LOAN,
                    status=DocumentStatus.AVAILABLE, content_type="application/pdf",
                    fetch_date=datetime.fromisoformat(receipt["acquired_at"]))
                session.add(source)
                session.flush()
            extraction = persist_receipt(session, source, receipt, extractor="pdf-receipt-v1", page_number=1)
            if not _matches_receipt(extraction.extracted_json["response_receipt"], auction, store):
                raise ValueError("CBK auction receipt retention failed")
            return extraction.id
    except (SQLAlchemyError, TypeError, ValueError):
        logger.warning("CBK auction PDF receipt was not accepted")
        return None


def select_auction_terms(session, incoming, receipt, provenance, country_id, store):
    """Keep only a prior signed quote reproducible from its original retained PDF."""
    fetched = _auction(incoming)
    previous = previous_terms = previous_ref = None
    entries = provenance if isinstance(provenance, list) else []
    for entry in reversed(entries):
        if not isinstance(entry, dict):
            continue
        terms = entry.get(TERMS_KEY)
        candidate = _auction(terms)
        ref = entry.get("auction_receipt_id")
        if (candidate and (previous is None or candidate.edition.issue_date > previous.edition.issue_date)
                and _stored_matches(session, ref, candidate, country_id, store)):
            previous, previous_terms, previous_ref = candidate, terms, ref

    if (fetched and receipt_is_sealed(receipt) and receipt._store is store
            and _matches_receipt(receipt, fetched, store)):
        if fetched == previous:
            return incoming, previous_ref
        if previous is None or (fetched.edition.issue_date > previous.edition.issue_date
                                and fetched.signed_date > previous.signed_date):
            ref = _persist_auction(session, fetched, receipt, country_id, store)
            if ref is not None:
                return incoming, ref
    if previous is None:
        return absent_terms("No signed CBK 91-day accepted-bid result was verified for this refresh."), None

    terms = absent_terms("No new CBK auction result was verified for this refresh.",
                         "Annual cost is withheld while the last verified auction rate is displayed.")
    terms.update(
        rate_pct=previous_terms["rate_pct"], rate_basis="auction_yield", rate_absent_reason=None,
        rate_label=(
            f"Last verified CBK 91-day accepted-bid auction yield. Results signed {previous.signed_date:%d/%m/%Y} "
            f"for issue {previous.edition.issue_date:%d/%m/%Y}. The stock also holds bills of other tenors."
        ),
        rate_source={**previous_terms["rate_source"], "as_of": previous.signed_date.isoformat()},
    )
    return terms, previous_ref
