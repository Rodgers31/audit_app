"""The posts page in one answer: what waits for a check, its figures, and ideas for the next one."""
from __future__ import annotations

from typing import Dict, Iterable, List, Optional
from urllib.parse import urlsplit
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from services import post_figures
from social.models import SocialAccount, SocialControls, SocialPost, SocialPostRevision
from social.service import OLD_STATES, iso

PER_PAGE = 20
PUBLISHERS = {
    "cob.go.ke": "Controller of Budget", "kra.go.ke": "Revenue Authority", "treasury.go.ke": "Treasury",
    "oagkenya.go.ke": "Auditor-General", "centralbank.go.ke": "Central Bank", "knbs.or.ke": "Bureau of Statistics",
    "cra.go.ke": "Commission on Revenue Allocation", "parliament.go.ke": "Parliament", "imf.org": "IMF",
    "worldbank.org": "World Bank",
}


def publisher_of(url: str, label: Optional[str] = None) -> str:
    """Who put the report out, in the words the site uses. An address we don't know keeps its own name."""
    host = (urlsplit(url).hostname or "").lower()
    return next((name for home, name in PUBLISHERS.items() if host == home or host.endswith(f".{home}")), None) \
        or label or host.removeprefix("www.")


def _what_it_says(db: Session, document: dict, evidence: dict) -> dict:
    """The words, the sources and the figure of one saved post."""
    master = document.get("master") or {}
    sources = [{"url": given["url"], "publisher": publisher_of(given["url"], given.get("label"))}
               for given in evidence.get("references") or []]
    words = master.get("text") or ""
    return {
        "words": words, "link": master.get("link"), "sources": sources,
        "figure": post_figures.find(db, words, [source["url"] for source in sources]),
        "needs_a_figure": post_figures.needs_a_figure(words),
    }


def _platforms(db: Session, documents: Iterable[dict]) -> Dict[str, str]:
    wanted = {UUID(target["account_id"]) for document in documents for target in document.get("targets") or []}
    rows = db.execute(select(SocialAccount.id, SocialAccount.platform).where(SocialAccount.id.in_(wanted))) if wanted else []
    return {str(account): platform for account, platform in rows}


def read_page(db: Session, page: int = 1) -> dict:
    """Oldest first, as they have waited longest."""
    waiting = select(SocialPost).where(SocialPost.editorial_state == "pending_review", SocialPost.archived_at.is_(None))
    total = db.scalar(select(func.count()).select_from(waiting.subquery()))
    posts = list(db.scalars(waiting.order_by(SocialPost.created_at, SocialPost.id)
                            .offset((page - 1) * PER_PAGE).limit(PER_PAGE)))
    revisions = {row.id: row for row in db.execute(
        select(SocialPostRevision.id, SocialPostRevision.document, SocialPostRevision.evidence_snapshot)
        .where(SocialPostRevision.id.in_([post.current_revision_id for post in posts])))} if posts else {}
    platforms = _platforms(db, [row.document for row in revisions.values()])
    old = db.scalar(select(func.count()).select_from(SocialPost).where(SocialPost.editorial_state.in_(OLD_STATES)))
    cards: List[dict] = []
    for post in posts:
        row = revisions[post.current_revision_id]
        media = (row.document.get("master") or {}).get("media") or []
        cards.append({
            "id": str(post.id), "title": post.title, "version": post.row_version, "revision_id": str(post.current_revision_id),
            "created_at": iso(post.created_at), "own_picture": media[0]["asset_id"] if media else None,
            "platforms": sorted({platforms[target["account_id"]] for target in row.document.get("targets") or []
                                 if target["account_id"] in platforms}),
            **_what_it_says(db, row.document, row.evidence_snapshot),
        })
    controls = db.get(SocialControls, 1)
    return {
        "posting_on": bool(controls and controls.publishing_enabled), "posts": cards, "total": total, "page": page, "pages": max(1, -(-total // PER_PAGE)), "old_drafts": old,
        "ideas": post_figures.ideas(card["figure"]["key"] for card in cards if card["figure"]),
    }


def read_one(db: Session, post_id: UUID) -> Optional[dict]:
    """What the saved words of one post say. None when there is no such post."""
    row = db.execute(select(SocialPostRevision.document, SocialPostRevision.evidence_snapshot)
                     .join(SocialPost, SocialPost.current_revision_id == SocialPostRevision.id)
                     .where(SocialPost.id == post_id)).first()
    return None if row is None else _what_it_says(db, row.document, row.evidence_snapshot)
