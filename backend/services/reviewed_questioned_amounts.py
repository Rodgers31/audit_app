"""Human review of amounts on the existing published OAG findings surface."""

from __future__ import annotations

import hashlib
import json
import re
from collections import Counter
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal
from urllib.parse import urlsplit

import sqlalchemy as sa
from pydantic import BaseModel, ConfigDict, PositiveInt, StringConstraints, UUID4

from models import Audit, DocumentType, Entity, Extraction, FiscalPeriod, SourceDocument
from services.audit_citations import extraction_payload, page_number, report_page_url
from services.audit_derived import derive_unaccounted_cases
from services.publication_gate import publishable_audit_criterion

_SCHEMA = "auditgava_private"
_TABLE = "audit_questioned_amount_reviews"
review_metadata = sa.MetaData()
review_events = sa.Table(
    _TABLE, review_metadata,
    sa.Column("id", sa.BigInteger, sa.Identity(), primary_key=True),
    sa.Column("finding_id", sa.Integer, nullable=False),
    sa.Column("finding_identity", sa.String(64), nullable=False),
    sa.Column("document_sha256", sa.String(64), nullable=False),
    sa.Column("decision", sa.String(16), nullable=False),
    sa.Column("amount_kes", sa.Numeric(20, 2)),
    sa.Column("source_quote", sa.Text),
    sa.Column("reviewed_by", sa.Uuid, nullable=False),
    sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    schema=_SCHEMA,
)

_DIGEST = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
_QUOTE = Annotated[str, StringConstraints(min_length=12, max_length=1800)]
_KES = re.compile(
    r"(?<!\w)(?:KES|KSHS?\.?)[ ]*"
    r"((?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]{1,2})?)"
    r"(?![0-9,]|\.[0-9]|\s+(?:hundred|thousand|million|billion|trillion)\b)",
    re.I,
)
_CURRENCY = re.compile(r"(?<!\w)(?:KES|KSHS?\.?)\s*(?=[0-9+-])", re.I)
_QUESTION = re.compile(
    r"\b(?:unaccounted|unsupported|unsubstantiated)\b"
    r"|\b(?:could not|cannot) be (?:accounted for|confirmed|verified|ascertained)\b"
    r"|\b(?:not|no) (?:been )?(?:supported|provided|accounted for|availed|submitted)\b"
    r"|\b(?:loss of funds|loss of public funds)\b",
    re.I,
)


class ReviewCommand(BaseModel):
    """Private operator input. The reviewer has inspected the physical PDF page."""

    model_config = ConfigDict(extra="forbid")
    finding_id: PositiveInt
    finding_identity: _DIGEST
    document_sha256: _DIGEST
    decision: Literal["reviewed", "not_stated"]
    amount_kes: Annotated[str, StringConstraints(pattern=r"^[0-9]{1,18}(?:\.[0-9]{1,2})?$")] | None = None
    source_quote: _QUOTE
    reviewed_by: UUID4
    previous_event_id: PositiveInt | None = None


class WithdrawalCommand(BaseModel):
    model_config = ConfigDict(extra="forbid")
    finding_id: PositiveInt
    previous_event_id: PositiveInt
    reviewed_by: UUID4


class PublicQuestionedAmount(BaseModel):
    amount_questioned_status: Literal["reviewed", "not_stated", "unreviewed", "withheld"]
    amount_questioned: Decimal | None = None
    amount_questioned_source_quote: str | None = None
    amount_questioned_reviewed_at: datetime | None = None


class PublicQuestionedSummary(BaseModel):
    currency: Literal["KES"] = "KES"
    total: Decimal | None
    reviewed_count: int
    finding_count: int


@dataclass(frozen=True)
class Evidence:
    identity: str
    document_md5: str
    page: int
    finding_text: str

    @property
    def deduplication_key(self):
        return self.document_md5, self.page, self.finding_text.casefold()


def _normalize(text):
    return " ".join(text.split()) if isinstance(text, str) else ""


def _single_occurrence(text: str, quote: str) -> bool:
    pattern = rf"(?<!\w){re.escape(quote)}(?!\w)"
    return len(re.findall(pattern, text)) == 1


def _qualified_quote(decision, quote, amount, finding_text):
    if not isinstance(quote, str) or not 12 <= len(quote) <= 1800:
        return False
    normalized = _normalize(quote)
    if "(cid:" in normalized or not _single_occurrence(finding_text, normalized):
        return False
    tokens = _KES.findall(normalized)
    if decision == "reviewed" and amount is not None and amount.is_finite() and amount > 0:
        return (
            len(_CURRENCY.findall(normalized)) == len(tokens) == 1
            and Decimal(tokens[0].replace(",", "")) == amount
            and bool(_QUESTION.search(normalized))
        )
    return decision == "not_stated" and amount is None and not _CURRENCY.search(normalized)


def _table_exists(db):
    if db.get_bind().dialect.name == "postgresql":
        return db.scalar(
            sa.text("SELECT to_regclass(:relation)"), {"relation": f"{_SCHEMA}.{_TABLE}"},
        ) is not None
    return sa.inspect(db.connection()).has_table(_TABLE, schema=_SCHEMA)


def _published_evidence(db, cases):
    if not cases:
        return {}
    by_id = {case["finding_id"]: case for case in cases}
    rows = db.execute(
        sa.select(
            Audit.id, Audit.finding_text, Audit.source_hash, Audit.page_ref, Audit.entity_id,
            Audit.period_id, Extraction.id.label("extraction_id"), Extraction.extracted_json,
            Extraction.source_document_id.label("extraction_document_id"), Extraction.page_number,
            SourceDocument.id.label("document_id"), SourceDocument.md5, SourceDocument.url,
            SourceDocument.publisher, SourceDocument.title, SourceDocument.doc_type,
            FiscalPeriod.label.label("fiscal_year"), Entity.type.label("entity_type"),
        )
        .join(Extraction, Audit.extraction_id == Extraction.id)
        .join(SourceDocument, Audit.source_document_id == SourceDocument.id)
        .join(FiscalPeriod, Audit.period_id == FiscalPeriod.id)
        .join(Entity, Audit.entity_id == Entity.id)
        .where(Audit.id.in_(by_id), publishable_audit_criterion(), Audit.quarantine_reason.is_(None))
    ).all()
    found = {}
    for row in rows:
        case = by_id[row.id]
        source = case["source"]
        page = row.page_number
        pdf_url = report_page_url(row.url, row.page_ref)
        payload = extraction_payload(row.extracted_json)
        finding_text = _normalize(row.finding_text)
        title = _normalize(payload.get("title"))
        excerpt = finding_text[len(title):].strip() if title and finding_text.startswith(title) else finding_text
        if (
            row.doc_type != DocumentType.AUDIT
            or not re.fullmatch(r"oag|office of the auditor[- ]general", row.publisher.strip(), re.I)
            or not re.fullmatch(r"[0-9a-f]{32}", row.md5 or "")
            or row.document_id != row.extraction_document_id
            or row.document_id != source["document_id"]
            or row.url != source["url"] or row.title != source["title"]
            or row.publisher != source["publisher"]
            or not case["entity"] or row.entity_id != case["entity_id"]
            or row.entity_type.value != case["entity_type"]
            or row.fiscal_year != case["fiscal_year"]
            or row.page_ref != case["page_ref"] or page is None
            or page_number(row.page_ref) != page or re.search(r"[-–]", row.page_ref)
            or payload.get("pdf_page", page) != page
            or not pdf_url or pdf_url != source["page_url"]
            or not urlsplit(pdf_url).path.lower().endswith(".pdf")
            or not finding_text or _normalize(payload.get("finding_text")) != finding_text
            or case["title"] != title or case["excerpt"] != excerpt[:600]
        ):
            continue
        # Pin IDs, published scope, bytes identity, locator and the extraction
        # text. A new extraction or correction must get its own human review.
        identity = [
            row.id, row.extraction_id, row.document_id, row.md5, row.url,
            row.publisher, row.title, page, row.page_ref, row.entity_id,
            case["entity"], row.entity_type.value, row.period_id, row.fiscal_year,
            row.source_hash, title, finding_text,
        ]
        digest = hashlib.sha256(json.dumps(identity, ensure_ascii=False).encode("utf-8")).hexdigest()
        found[row.id] = Evidence(digest, row.md5, page, finding_text)
    return found


def _head_events(db, finding_ids, *columns):
    latest = (
        sa.select(review_events.c.finding_id, sa.func.max(review_events.c.id).label("id"))
        .where(review_events.c.finding_id.in_(finding_ids))
        .group_by(review_events.c.finding_id)
        .subquery()
    )
    rows = db.execute(sa.select(*columns).join(latest, latest.c.id == review_events.c.id))
    return {row.finding_id: row for row in rows}


def attach_reviewed_questioned_amounts(db, cases):
    """Enrich the same published cases without replacing their legacy total."""
    if not _table_exists(db):
        return None

    reviews = {}
    evidence = {}
    if cases:
        reviews = _head_events(
            db, [case["finding_id"] for case in cases],
            review_events.c.finding_id, review_events.c.finding_identity, review_events.c.decision,
            review_events.c.amount_kes, review_events.c.source_quote, review_events.c.recorded_at,
        )
        if reviews:
            evidence = _published_evidence(db, cases)
    repeated_findings = Counter(item.deduplication_key for item in evidence.values())
    repeated_quotes = Counter(
        (evidence[finding_id].document_md5, evidence[finding_id].page, _normalize(review.source_quote))
        for finding_id, review in reviews.items()
        if finding_id in evidence and review.decision == "reviewed"
        and review.finding_identity == evidence[finding_id].identity
    )
    amounts = []
    for case in cases:
        finding_id = case["finding_id"]
        review = reviews.get(finding_id)
        item = evidence.get(finding_id)
        public = PublicQuestionedAmount(amount_questioned_status="unreviewed")
        if review is not None:
            public.amount_questioned_status = "withheld"
            if (
                item is not None
                and review.finding_identity == item.identity
                and repeated_findings[item.deduplication_key] == 1
                and repeated_quotes[item.document_md5, item.page, _normalize(review.source_quote)] <= 1
                and _qualified_quote(review.decision, review.source_quote, review.amount_kes, item.finding_text)
            ):
                public = PublicQuestionedAmount(
                    amount_questioned_status=review.decision,
                    amount_questioned=review.amount_kes,
                    amount_questioned_source_quote=review.source_quote,
                    amount_questioned_reviewed_at=review.recorded_at,
                )
                if review.amount_kes is not None:
                    amounts.append(review.amount_kes)
        case.update(public.model_dump(mode="json"))
    return PublicQuestionedSummary(
        total=sum(amounts, Decimal(0)) if amounts else None,
        reviewed_count=len(amounts), finding_count=len(cases),
    ).model_dump(mode="json")


def _operator_evidence(db, finding_id):
    cases = derive_unaccounted_cases(db)["cases"]
    evidence = _published_evidence(db, cases)
    item = evidence.get(finding_id)
    if item is None:
        raise ValueError("Finding has no exact, currently published report page and extraction.")
    if sum(candidate.deduplication_key == item.deduplication_key for candidate in evidence.values()) != 1:
        raise ValueError("Finding shares source evidence with another published finding.")
    return item, next(case for case in cases if case["finding_id"] == finding_id)


def _operator_head(db, finding_id):
    if db.get_bind().dialect.name != "postgresql" or not _table_exists(db):
        raise ValueError("Review operations require the migrated PostgreSQL database.")
    return _head_events(
        db, [finding_id], review_events.c.id, review_events.c.finding_id,
        review_events.c.finding_identity, review_events.c.decision, review_events.c.document_sha256,
    ).get(finding_id)


def review_locator(db, finding_id):
    """Show operators which public page and before-image they will attest to."""
    head = _operator_head(db, finding_id)
    item, case = _operator_evidence(db, finding_id)
    return {
        "finding_id": finding_id,
        "finding_identity": item.identity,
        "document_id": case["source"]["document_id"],
        "document_md5": item.document_md5,
        "pdf_page": item.page,
        "page_url": case["source"]["page_url"],
        "entity": case["entity"],
        "fiscal_year": case["fiscal_year"],
        "title": case["title"],
        "previous_event_id": head.id if head else None,
        "previous_decision": head.decision if head else None,
    }


def _check_pdf(pdf_path, document_sha256, item, quote):
    """Directly read the hash-bound page in the supplied, already reviewed artifact."""
    import pypdfium2

    with open(pdf_path, "rb") as pdf:
        sha256 = hashlib.sha256()
        md5 = hashlib.md5(usedforsecurity=False)
        for chunk in iter(lambda: pdf.read(1024 * 1024), b""):
            sha256.update(chunk)
            md5.update(chunk)
        if sha256.hexdigest() != document_sha256 or md5.hexdigest() != item.document_md5:
            raise ValueError("Supplied PDF differs from the reviewed and registered bytes.")
        pdf.seek(0)
        with pypdfium2.PdfDocument(pdf) as document:
            if item.page > len(document):
                raise ValueError("Report page is outside the supplied PDF.")
            page = document[item.page - 1]
            try:
                textpage = page.get_textpage()
                try:
                    text = _normalize(textpage.get_text_bounded())
                finally:
                    textpage.close()
            finally:
                page.close()
            if not _single_occurrence(text, _normalize(quote)):
                raise ValueError("Quote is absent or ambiguous on the exact PDF page.")


def record_review(db, command: ReviewCommand, pdf_path):
    """Append a first decision or a new decision after a referenced withdrawal."""
    db.execute(sa.text("SELECT pg_advisory_xact_lock(939, :finding_id)"), {"finding_id": command.finding_id})
    head = _operator_head(db, command.finding_id)
    if (head.id if head else None) != command.previous_event_id or (head and head.decision != "withdrawn"):
        raise ValueError("Review state changed; an active decision must be explicitly withdrawn first.")
    item, _ = _operator_evidence(db, command.finding_id)
    if command.finding_identity != item.identity:
        raise ValueError("Published finding or source identity changed.")
    amount = Decimal(command.amount_kes) if command.amount_kes is not None else None
    if not _qualified_quote(command.decision, command.source_quote, amount, item.finding_text):
        raise ValueError("The exact quote does not qualify the explicit review decision.")
    _check_pdf(pdf_path, command.document_sha256, item, command.source_quote)
    return db.scalar(review_events.insert().values(
        finding_id=command.finding_id, finding_identity=item.identity,
        document_sha256=command.document_sha256, decision=command.decision,
        amount_kes=amount, source_quote=command.source_quote, reviewed_by=command.reviewed_by,
    ).returning(review_events.c.id))


def withdraw_review(db, command: WithdrawalCommand):
    """Remove a decision from publication and keep the private decision history."""
    db.execute(sa.text("SELECT pg_advisory_xact_lock(939, :finding_id)"), {"finding_id": command.finding_id})
    head = _operator_head(db, command.finding_id)
    if head is None or head.id != command.previous_event_id or head.decision == "withdrawn":
        raise ValueError("Withdrawal does not reference the current active decision.")
    return db.scalar(review_events.insert().values(
        finding_id=command.finding_id, finding_identity=head.finding_identity,
        document_sha256=head.document_sha256, decision="withdrawn", reviewed_by=command.reviewed_by,
    ).returning(review_events.c.id))
