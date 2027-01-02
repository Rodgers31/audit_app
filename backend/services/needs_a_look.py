"""What an admin decided about a finding we hold back, or a file we couldn't read.

The nightly load writes findings and files again, so a decision can't live only
on the finding. It is kept on the report the finding came from, in
``source_documents.metadata``, which every load merges into and never replaces.
``publication_gate.backfill_publishable_audits`` puts the decisions back on the
findings at the end of each report's load, in the same transaction, before it
decides what shows. So a finding written again, even as a new row, is still
deleted, or still has its page.

The metadata can be read by anyone through the public API. It holds no names,
no addresses and none of the finding's words: only a fingerprint of them.
"""
from __future__ import annotations

import hashlib
import json
import logging
import re
from datetime import datetime, timezone
from typing import Any, Iterable, Optional

from sqlalchemy import select, text, update
from sqlalchemy.orm import Session

if __package__.startswith("backend."):
    from backend.models import Audit, DocumentStatus, SourceDocument
else:
    from models import Audit, DocumentStatus, SourceDocument

logger = logging.getLogger(__name__)

DECISIONS, LOOKED_AT = "finding_decisions_v1", "looked_at_v1"
#: In ``audits.quarantine_reason``. The public API can show it, so it is a plain word.
REMOVED = "removed_after_review"


class Refused(Exception):
    """Nothing was changed, and the message says why in plain words."""

    def __init__(self, message: str, status: int = 409):
        super().__init__(message)
        self.message, self.status = message, status


def compact(words: Any) -> str:
    """Only the letters and figures. Two readings of one page differ in spaces, dashes and quote marks."""
    return re.sub(r"[\W_]+", "", str(words or "")).casefold()


def _fingerprint(words: Any) -> str:
    return hashlib.sha256(compact(words).encode()).hexdigest()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


# ── Findings: keeping a decision, and putting it back after a load ───────────

_ROW = (Audit.id, Audit.entity_id, Audit.period_id, Audit.finding_text, Audit.external_reference,
        Audit.page_ref, Audit.quarantine_reason)


def _same_finding(decision: dict, row) -> bool:
    """The same words about the same place and year, and not under another number in the report."""
    if (row.id in decision["others"] or row.entity_id != decision["entity"] or row.period_id != decision["period"]
            or _fingerprint(row.finding_text) != decision["words"]):
        return False
    if row.external_reference == decision["reference"] is not None:
        return True
    # One side has no number. The words are enough, unless another finding had the same ones.
    return (not decision["reference"] or not row.external_reference) and not decision["others"]


def _rows_of(db: Session, document_id: int, decision: dict) -> list:
    rows = db.execute(select(*_ROW).where(
        Audit.source_document_id == document_id, Audit.entity_id == decision["entity"],
        Audit.period_id == decision["period"])).all()
    # A deleted finding stays deleted when a later load reads its words differently.
    # A page doesn't: nobody checked the new words against it.
    return [row for row in rows if (row.id == decision["finding"] and decision["what"] == "delete")
            or _same_finding(decision, row)]


def _kept(meta: Any) -> list[dict]:
    kept = meta.get(DECISIONS) if isinstance(meta, dict) else None
    return [one for one in kept if isinstance(one, dict)] if isinstance(kept, list) else []


def _documents_with_decisions(db: Session, document_ids: Optional[Iterable[int]] = None) -> list:
    asked = select(SourceDocument.id, SourceDocument.meta).where(SourceDocument.meta[DECISIONS].as_string().isnot(None))
    if document_ids is not None:
        asked = asked.where(SourceDocument.id.in_(document_ids))
    return db.execute(asked.order_by(SourceDocument.id)).all()


def put_decisions_back(db: Session, document_ids: Optional[Iterable[int]] = None) -> None:
    """Called by the gate after every load. Writes only what a load changed."""
    from .publication_gate import _has_page_locator

    for document_id, meta in _documents_with_decisions(db, document_ids):
        for decision in _kept(meta):
            rows = _rows_of(db, document_id, decision)
            if decision["what"] == "delete":
                ids = [row.id for row in rows if row.quarantine_reason != REMOVED]
                values = {"publishable": False, "quarantine_reason": REMOVED}
            else:
                # A page the load itself found is better than one typed in.
                ids = [row.id for row in rows if not _has_page_locator(row.page_ref)]
                values = {"page_ref": f"p.{decision['page']}"}
            if ids:
                db.execute(update(Audit).where(Audit.id.in_(ids)).values(**values)
                           .execution_options(synchronize_session=False))


# ── Findings: what the buttons do ────────────────────────────────────────────

def _reading(db: Session, domains: Iterable[str]) -> bool:
    """Whether a load is at one of these sources now.

    A load reads a report's metadata, works for minutes, then writes it back
    whole. A decision saved in between would be lost without a word.
    """
    if db.get_bind().dialect.name != "postgresql":
        return False
    held = set(db.execute(text(
        "SELECT (classid::bigint << 32) | objid::bigint FROM pg_locks WHERE locktype = 'advisory' AND objsubid = 1 "
        "AND granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())")).scalars())
    return not held.isdisjoint(load_key(domain) for domain in domains)


def load_key(domain: str) -> int:
    """The lock a load holds on a source (``seeding.exclusion.DomainExecution``). A test holds them together."""
    return int.from_bytes(hashlib.sha256(f"seeding:{domain}".encode()).digest()[:8], "big") & ((1 << 63) - 1)


def _finding(db: Session, finding_id: int):
    """The finding, with its report locked until we are done, so two admins take turns."""
    if _reading(db, ("audits",)):
        raise Refused("The load is reading the Auditor-General’s reports right now. Try again in a few minutes.")
    document_id = db.execute(select(Audit.source_document_id).where(Audit.id == finding_id)).scalar()
    if document_id is None:
        raise Refused("This finding is not there any more.", 404)
    document = db.execute(select(SourceDocument).where(SourceDocument.id == document_id)
                          .with_for_update().execution_options(populate_existing=True)).scalar_one()
    return db.execute(select(*_ROW).where(Audit.id == finding_id)).one(), document


def _why_held(db: Session, finding_id: int) -> Optional[str]:
    from .publication_gate import publishable_audit_criterion, retired_audit_fixture_criterion, why_held_back

    return db.execute(select(why_held_back()).where(
        Audit.id == finding_id, ~publishable_audit_criterion(), ~retired_audit_fixture_criterion())).scalar()


def _must_wait(db: Session, row) -> str:
    """Why it is held back. Refuses one somebody already decided."""
    if row.quarantine_reason == REMOVED:
        raise Refused("This finding was already deleted. Nothing was changed.")
    why = _why_held(db, row.id)
    if why is None:
        raise Refused("This finding is not held back any more. Nothing was changed.")
    return why


def _save(db: Session, document: SourceDocument, decisions: list[dict]) -> None:
    from .publication_gate import backfill_publishable_audits

    document.meta = {**(document.meta or {}), DECISIONS: decisions}
    db.flush()
    # The night's own step, so what a button does and what a load keeps can't differ.
    backfill_publishable_audits(db, source_document_ids=[document.id])


def _decide(db: Session, row, document: SourceDocument, what: str, **more) -> None:
    decision = {"what": what, "finding": row.id, "entity": row.entity_id, "period": row.period_id,
                "words": _fingerprint(row.finding_text), "reference": row.external_reference, "others": [],
                "at": _now(), **more}
    # Another finding can have the same words on another page. It is not this one.
    decision["others"] = [other.id for other in _rows_of(db, document.id, decision) if other.id != row.id]
    _save(db, document, [*_kept(document.meta), decision])


def delete_finding(db: Session, finding_id: int) -> None:
    row, document = _finding(db, finding_id)
    _must_wait(db, row)
    _decide(db, row, document, "delete")


def bring_back(db: Session, finding_id: int) -> None:
    _, document = _finding(db, finding_id)
    decisions = _kept(document.meta)
    found = [(one, [row.id for row in _rows_of(db, document.id, one)]) for one in decisions if one["what"] == "delete"]
    mine = [one for one, ids in found if finding_id in ids]
    if not mine:
        raise Refused("This finding was already brought back. Nothing was changed.")
    ids = {row_id for _, ids in found if finding_id in ids for row_id in ids}
    db.execute(update(Audit).where(Audit.id.in_(ids), Audit.quarantine_reason == REMOVED)
               .values(quarantine_reason=None).execution_options(synchronize_session=False))
    _save(db, document, [one for one in decisions if one not in mine])


def read_report_page(sha256: str, page: int) -> tuple[int, str, str]:
    """How many pages our saved copy has, and the words on this one and on the next."""
    import pypdfium2

    from routers.audit_reports import _PDFIUM, _held_bytes

    body = _held_bytes(sha256)
    with _PDFIUM:
        report = pypdfium2.PdfDocument(body)
        try:
            pages = len(report)
            both = [report[n - 1].get_textpage().get_text_bounded() if n <= pages else "" for n in (page, page + 1)]
        finally:
            report.close()
    return pages, both[0], both[1]


def _report_fingerprint(document: SourceDocument) -> Optional[str]:
    """Which saved file is this report. Never guessed from its title."""
    from .audit_report_links import report_for_url

    known = report_for_url(document.url)
    if known is not None:
        return known.sha256
    artifact = (document.meta or {}).get("pdf_artifact_v1")
    digest = artifact.get("sha256") if isinstance(artifact, dict) else None
    return digest if isinstance(digest, str) and re.fullmatch(r"[0-9a-f]{64}", digest) else None


NO_COPY = "We don’t have a copy of this report to check, so nothing was changed."


def add_page(db: Session, finding_id: int, page: int) -> None:
    """Put the finding on the site at this page, if its words start there."""
    row, document = _finding(db, finding_id)
    if _must_wait(db, row) != "no_page_reference":
        raise Refused("A page number alone can’t put this finding on the site. Nothing was changed.")
    digest = _report_fingerprint(document)
    # Reading a report takes seconds. Don't make the site's other readers wait for it.
    db.rollback()
    if digest is None:
        raise Refused(NO_COPY)
    try:
        pages, here, after = read_report_page(digest, page)
    except Exception as error:  # the store's own message can name private places
        logger.warning("A report could not be read to check a page: %s", type(error).__name__)
        raise Refused(NO_COPY) from None
    if page > pages:
        raise Refused(f"This report has {pages} {'page' if pages == 1 else 'pages'}. Nothing was changed.", 422)
    words = compact(row.finding_text)[:160]
    here = compact(here)
    # It may start at the foot of this page and go on overleaf.
    start = (here + compact(after)).find(words) if words else -1
    if not 0 <= start < len(here):
        raise Refused(f"The finding’s words aren’t on page {page}. Nothing was changed.", 422)

    again, document = _finding(db, finding_id)
    if again.finding_text != row.finding_text or _report_fingerprint(document) != digest:
        raise Refused("This finding changed while we checked. Look at it again.")
    _must_wait(db, again)
    _decide(db, again, document, "page", page=page)
    if _why_held(db, finding_id) is not None:
        raise Refused("This finding still can’t go on the site. Nothing was changed.")


def deleted_findings(db: Session) -> list[tuple[int, str]]:
    """The findings an admin deleted, newest first, and when.

    Under the number each has now: a load can take a finding away and write it again.
    One that is in no report any more is left out. There is nothing to bring back.
    """
    found = {}
    for document_id, meta in _documents_with_decisions(db):
        for one in _kept(meta):
            ids = [row.id for row in _rows_of(db, document_id, one)] if one["what"] == "delete" else []
            if ids:
                found[one["finding"] if one["finding"] in ids else min(ids)] = one["at"]
    return sorted(found.items(), key=lambda one: (one[1], one[0]), reverse=True)


# ── Files we couldn't read ───────────────────────────────────────────────────

def _last_good_reading(md5, verified, recovered) -> str:
    """Changes when a file is read after all. If it then fails, that is a new failure."""
    return json.dumps([md5, verified.isoformat() if verified else None,
                       recovered.get("at") if isinstance(recovered, dict) else None])


def _reading_of(document: SourceDocument) -> str:
    return _last_good_reading(document.md5, document.last_verified_at, (document.meta or {}).get("recovered_from_failed_fetch"))


def looked_at(db: Session) -> list[int]:
    """Failed files an admin cleared from the list, and that haven't been read since."""
    rows = db.execute(select(
        SourceDocument.id, SourceDocument.md5, SourceDocument.last_verified_at, SourceDocument.meta,
    ).where(SourceDocument.status == DocumentStatus.FAILED, SourceDocument.meta[LOOKED_AT].as_string().isnot(None)))
    return [row.id for row in rows if row.meta[LOOKED_AT].get("reading")
            == _last_good_reading(row.md5, row.last_verified_at, row.meta.get("recovered_from_failed_fetch"))]


def clear_files(db: Session, shown: Iterable[int], domains: Iterable[str]) -> int:
    """Mark these files as looked at. Only ones still on the list, and that no finding on the site uses."""
    from .publication_gate import publishable_audit_criterion

    if _reading(db, domains):
        raise Refused("A load is running right now. Try again when it has finished.")
    files = db.execute(select(SourceDocument).where(
        SourceDocument.id.in_(list(shown)), SourceDocument.status == DocumentStatus.FAILED,
        SourceDocument.id.not_in(select(Audit.source_document_id).where(publishable_audit_criterion())),
    ).order_by(SourceDocument.id).with_for_update().execution_options(populate_existing=True)).scalars().all()
    # Asked after the lock: the other admin may have cleared them while we waited.
    done = set(looked_at(db))
    files = [one for one in files if one.id not in done]
    if not files:
        raise Refused("These files were already cleared. Nothing was changed.")
    at = _now()
    for one in files:
        one.meta = {**(one.meta or {}), LOOKED_AT: {"at": at, "reading": _reading_of(one)}}
    db.flush()
    return len(files)
