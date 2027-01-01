"""What readers tell us is wrong: taken in, worked through by an admin, answered, and deleted on time.

A reader's words and address stay private. What the site prints is only what an
admin wrote. Nothing here sends an email except ``send_answer``, once, after an
admin confirmed it.
"""

import hashlib
import hmac
import re
from collections.abc import Callable
from datetime import date, datetime, timedelta, timezone
from typing import Annotated, Literal
from urllib.parse import urlsplit
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, field_validator, model_validator
from sqlalchemy import (
    CheckConstraint, Column, DateTime, ForeignKey, Index, Integer, MetaData, String, Table, Text,
    and_, delete, func, inspect, or_, select, update,
)
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

#: How long we keep what a reader sent: their email, their words and our answer.
#: The owner decides this number. Everything that says it, or keeps to it, reads it here.
DAYS_WE_KEEP_DETAILS = 90

#: This many of a reader's words in a row, and what we publish is theirs and not ours.
WORDS_IN_A_ROW = 8

# The database step c9e101010001 owns these tables. The application's model registry and
# create_all paths must keep working on the previous production schema.
metadata = MetaData(schema="auditgava_private")
corrections = Table(
    "corrections",
    metadata,
    Column("id", String(36), primary_key=True),
    # What they sent
    Column("request_key", String(64), unique=True),
    Column("request_digest", String(64)),
    Column("page", String(2048), nullable=False),
    Column("kind", String(8), nullable=False),
    Column("email", String(254)),
    Column("organisation", String(200)),
    Column("message", Text),
    Column("evidence", String(2048)),
    Column("received_at", DateTime(timezone=True), nullable=False),
    Column("redacted_at", DateTime(timezone=True)),
    # What the admin made of it. Until done_at is set this is work in progress, and readers don't see it.
    Column("revision", Integer, nullable=False),
    Column("saved_at", DateTime(timezone=True)),
    Column("verdict", String(12)),
    Column("figure", String(200)),
    Column("site_says", String(200)),
    Column("report_says", String(200)),
    Column("public_summary", Text),
    Column("named_body", String(200)),
    Column("answer", Text),
    Column("done_at", DateTime(timezone=True)),
    Column("done_by", String(36)),
    Column("published_at", DateTime(timezone=True)),
    CheckConstraint("kind IN ('error', 'reply')", name="corrections_kind"),
    CheckConstraint("revision > 0", name="corrections_revision"),
    CheckConstraint("verdict IN ('they_right', 'we_right', 'no_figure')", name="corrections_verdict"),
    CheckConstraint(
        "(redacted_at IS NULL AND request_key IS NOT NULL AND request_digest IS NOT NULL AND message IS NOT NULL "
        "AND (kind <> 'reply' OR organisation IS NOT NULL)) OR "
        "(redacted_at IS NOT NULL AND published_at IS NOT NULL AND request_key IS NULL AND request_digest IS NULL "
        "AND email IS NULL AND organisation IS NULL AND message IS NULL AND evidence IS NULL AND answer IS NULL)",
        name="corrections_private_payload",
    ),
    CheckConstraint("done_at IS NULL OR (verdict IS NOT NULL AND done_by IS NOT NULL)", name="corrections_done"),
    CheckConstraint(
        "published_at IS NULL OR (done_at IS NOT NULL AND public_summary IS NOT NULL "
        "AND (verdict = 'they_right' OR kind = 'reply') AND (kind <> 'reply' OR named_body IS NOT NULL))",
        name="corrections_publication",
    ),
)
Index("ix_corrections_received", corrections.c.received_at, corrections.c.id)
Index("ix_corrections_published", corrections.c.published_at, corrections.c.id,
      postgresql_where=corrections.c.published_at.is_not(None))

#: The one email a reader can get: our answer. The row comes before the email, so a restart never sends it twice.
answers = Table(
    "correction_answers",
    metadata,
    Column("correction_id", String(36), ForeignKey(corrections.c.id, ondelete="CASCADE"), primary_key=True),
    Column("attempted_at", DateTime(timezone=True), nullable=False),
    Column("outcome", String(12), nullable=False),
    CheckConstraint("outcome IN ('unconfirmed', 'sent')", name="correction_answer_outcome"),
)
rate_buckets = Table(
    "correction_rate_buckets",
    metadata,
    Column("scope", String(16), primary_key=True),
    Column("identity", String(64), primary_key=True),
    Column("window", DateTime(timezone=True), primary_key=True),
    Column("accepted", Integer, nullable=False),
    CheckConstraint("accepted > 0", name="correction_rate_count"),
)
Index("ix_correction_rate_window", rate_buckets.c.window)
TABLES = (corrections, answers, rate_buckets)


def tables_ready(db: Session) -> bool:
    """Are the three tables there, and can this server use them? The live database gets them in a step of its own."""
    if db.get_bind().dialect.name != "postgresql":
        return all(inspect(db.connection()).has_table(table.name, schema=table.schema) for table in TABLES)
    checks = [func.has_table_privilege(func.to_regclass(table.fullname), operation).is_(True)
              for table in TABLES for operation in ("SELECT", "INSERT", "UPDATE", "DELETE")]
    return db.scalar(select(and_(*checks))) is True


TargetResolver = Callable[[str], bool]
Verdict = Literal["they_right", "we_right", "no_figure"]
Outcome = Literal["unconfirmed", "sent"]


def _words(longest: int):
    return Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=longest)]


class CorrectionDraft(BaseModel):
    """What a reader sends. An email only if they want an answer, and an office only if it is replying."""

    model_config = ConfigDict(extra="forbid")

    email: Annotated[EmailStr, Field(max_length=254)] | None = None
    organisation: _words(200) | None = None
    page: Annotated[str, Field(min_length=1, max_length=2048)]
    message: _words(5000)
    evidence: _words(2048) | None = None
    kind: Literal["error", "reply"]

    @field_validator("page")
    @classmethod
    def require_local_path(cls, value: str) -> str:
        parsed = urlsplit(value)
        if (
            not value.startswith("/") or value.startswith("//") or parsed.fragment or "\\" in value
            or "%" in parsed.path or any(char.isspace() or ord(char) < 32 for char in value)
            or any(segment in {".", ".."} for segment in parsed.path.split("/"))
        ):
            raise ValueError("A local public page is required")
        return value

    @field_validator("evidence")
    @classmethod
    def require_link(cls, value: str | None) -> str | None:
        if value is not None:
            parsed = urlsplit(value)
            if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username is not None:
                raise ValueError("Use an HTTP or HTTPS link without credentials")
        return value

    @model_validator(mode="after")
    def name_the_office(self):
        if (self.kind == "reply") != (self.organisation is not None):
            raise ValueError("A reply says which office it is from, and nothing else does")
        return self


class Work(BaseModel):
    """What the admin has written so far. Empty boxes are ``None``."""

    model_config = ConfigDict(extra="forbid")

    verdict: Verdict | None = None
    #: Which of the page's figures is compared with the report
    figure: _words(200) | None = None
    report_says: _words(200) | None = None
    public_summary: _words(3000) | None = None
    named_body: _words(200) | None = None
    answer: _words(3000) | None = None


class PublicCorrection(BaseModel):
    id: UUID
    date: date
    path: str
    summary: str
    kind: Literal["error", "reply"]
    status: Literal["published"] = "published"
    named_body: str | None = Field(default=None, serialization_alias="namedBody")


class CorrectionTargetUnavailable(ValueError):
    """The cited page could not be found among our public pages."""


class CorrectionConflict(ValueError):
    """The request key or the revision doesn't match what is stored."""


class CorrectionRateLimited(ValueError):
    """Intake is temporarily at capacity for this window."""


class CorrectionUnfinished(ValueError):
    """Not ready to be published or sent. The reason is one of a fixed list the page has words for."""


# ── Taken in ─────────────────────────────────────────────────────────────────

def admit_new_submission(db: Session, now: datetime, secret: str, peer: str, email: str | None) -> None:
    """Debit the durable intake quota only inside the new submission transaction.

    Somebody who leaves no email is still held by the other two.
    """
    window = now.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
    limits = [("peer", peer, 6), ("overall", "", 60)]
    if email is not None:
        limits.insert(1, ("recipient", email.casefold(), 3))
    for scope, identity, limit in limits:
        digest = hmac.new(secret.encode(), f"{scope}:{identity}".encode(), hashlib.sha256).hexdigest()
        accepted = db.execute(
            insert(rate_buckets)
            .values(scope=scope, identity=digest, window=window, accepted=1)
            .on_conflict_do_update(
                index_elements=[rate_buckets.c.scope, rate_buckets.c.identity, rate_buckets.c.window],
                set_={"accepted": rate_buckets.c.accepted + 1},
                where=rate_buckets.c.accepted < limit,
            )
            .returning(rate_buckets.c.accepted)
        ).scalar_one_or_none()
        if accepted is None:
            raise CorrectionRateLimited()


def submit_correction(
    db: Session, draft: CorrectionDraft, key: UUID | str, now: datetime, resolve_target: TargetResolver,
) -> tuple[UUID, bool]:
    """Keep the report. Nothing is sent: the only email a reader can get is an answer an admin confirmed."""
    digest = hashlib.sha256(draft.model_dump_json().encode()).hexdigest()
    lookup = select(corrections.c.id, corrections.c.request_digest).where(corrections.c.request_key == str(key))
    previous = db.execute(lookup).one_or_none()
    if previous is not None:
        return _duplicate_receipt(previous, digest)
    if not resolve_target(draft.page):
        raise CorrectionTargetUnavailable()
    inserted = db.execute(
        insert(corrections)
        .values(**draft.model_dump(), id=str(uuid4()), request_key=str(key), request_digest=digest,
                received_at=now, revision=1)
        .on_conflict_do_nothing(index_elements=[corrections.c.request_key])
        .returning(corrections.c.id)
    ).scalar_one_or_none()
    if inserted is not None:
        return UUID(inserted), True
    return _duplicate_receipt(db.execute(lookup).one(), digest)


def _duplicate_receipt(previous, digest: str) -> tuple[UUID, bool]:
    if not hmac.compare_digest(previous.request_digest, digest):
        raise CorrectionConflict()
    return UUID(previous.id), False


# ── Worked through ───────────────────────────────────────────────────────────

_NEW = corrections.c.done_at.is_(None)
#: Everything except the address itself, which is only read by ``open_email`` and ``send_answer``.
_SHOWN = [column for column in corrections.c if column.name not in {"email", "request_key", "request_digest"}]


def utc(value: datetime | None) -> datetime | None:
    return value.replace(tzinfo=timezone.utc) if value is not None and value.tzinfo is None else value


def list_mistakes(db: Session, *, done: bool, limit: int = 50, offset: int = 0) -> tuple[int, list]:
    """How many there are, and one page of them, newest first."""
    chosen = corrections.c.done_at.is_not(None) if done else _NEW
    newest = corrections.c.done_at if done else corrections.c.received_at
    rows = db.execute(select(*_SHOWN).where(chosen).order_by(newest.desc(), corrections.c.id.desc())
                      .offset(offset).limit(limit)).all()
    return db.scalar(select(func.count()).select_from(corrections).where(chosen)), rows


def read_mistake(db: Session, correction_id: UUID):
    """One report, with whether an email was left and what became of the answer. ``None`` when it isn't there."""
    return db.execute(
        select(*_SHOWN, corrections.c.email.is_not(None).label("left_email"), answers.c.outcome)
        .outerjoin(answers, answers.c.correction_id == corrections.c.id)
        .where(corrections.c.id == str(correction_id))
    ).one_or_none()


def open_email(db: Session, correction_id: UUID) -> str | None:
    """The caller writes this to the history first."""
    return db.scalar(select(corrections.c.email).where(corrections.c.id == str(correction_id)))


def _open_row(correction_id: UUID, revision: int):
    return and_(corrections.c.id == str(correction_id), corrections.c.revision == revision, _NEW)


def save_work(db: Session, correction_id: UUID, revision: int, work: Work, site_says: str | None, now: datetime) -> int:
    """Keep it for later. Readers see none of it."""
    saved = db.execute(
        update(corrections).where(_open_row(correction_id, revision))
        .values(**work.model_dump(), site_says=site_says and site_says[:200], saved_at=now, revision=revision + 1)
        .returning(corrections.c.revision)
    ).scalar_one_or_none()
    if saved is None:
        raise CorrectionConflict()
    return saved


def _rows_of_words(text: str) -> set[tuple[str, ...]]:
    """Every ``WORDS_IN_A_ROW`` words that stand together, by letters and figures alone. 4,000,000 is one word."""
    words = re.findall(r"[^\W_]+", re.sub(r"(?<=\d)[.,](?=\d)|['’]", "", text.casefold()))
    return set(zip(*(words[start:] for start in range(WORDS_IN_A_ROW))))


def check_finished(work: Work, *, kind: str, email: str | None, message: str, evidence: str | None) -> None:
    """Refuse what isn't ready, or what would print a reader's own words or address."""
    if work.verdict is None:
        raise CorrectionUnfinished("no_verdict")
    if work.public_summary is None:
        if work.verdict == "they_right":
            raise CorrectionUnfinished("nothing_for_readers")
    elif kind != "reply" and work.verdict != "they_right":
        raise CorrectionUnfinished("not_for_readers")
    if (work.named_body is not None) != (kind == "reply" and work.public_summary is not None):
        raise CorrectionUnfinished("whose_reply")
    printed = f"{work.public_summary or ''}\n{work.named_body or ''}".casefold()
    if any(value and value.casefold() in printed for value in (email, evidence)):
        raise CorrectionUnfinished("private_words")
    if work.public_summary and _rows_of_words(message) & _rows_of_words(work.public_summary):
        raise CorrectionUnfinished("private_words")
    if work.answer is not None and email is None:
        raise CorrectionUnfinished("no_email")


def finish_mistake(
    db: Session, correction_id: UUID, revision: int, actor: UUID, work: Work, site_says: str | None, now: datetime,
) -> None:
    """Close it: what readers will see goes on the Corrections page, and an answer is written down as about to go.

    The email itself goes after this is committed (``send_answer``), so it can be lost but never sent twice.
    """
    row = db.execute(select(corrections.c.kind, corrections.c.email, corrections.c.message, corrections.c.evidence)
                     .where(_open_row(correction_id, revision)).with_for_update()).one_or_none()
    if row is None:
        raise CorrectionConflict()
    check_finished(work, **row._asdict())
    db.execute(update(corrections).where(_open_row(correction_id, revision)).values(
        **work.model_dump(), site_says=site_says and site_says[:200], saved_at=now, revision=revision + 1,
        done_at=now, done_by=str(actor), published_at=now if work.public_summary else None,
    ))
    if work.answer is not None:
        db.execute(answers.insert().values(correction_id=str(correction_id), attempted_at=now, outcome="unconfirmed"))


def answer_frame(kind: str, title: str) -> dict:
    """What stands around the admin's answer in the email, so the reader knows what it is about."""
    subject, before = (("About your reply to AuditGava", "You sent AuditGava a reply about this page")
                       if kind == "reply" else
                       ("About the mistake you reported to AuditGava", "You told AuditGava about a mistake on this page"))
    return {"subject": subject, "before": f"{before}: {title}.", "after": "AuditGava\nhttps://www.auditgava.com/corrections"}


def send_answer(db: Session, correction_id: UUID, title: str, send: Callable[[str, str, str], bool]) -> Outcome:
    """Send the confirmed answer, once. Anything but a clear yes stays "unconfirmed" and is never tried again."""
    row = db.execute(
        select(corrections.c.email, corrections.c.answer, corrections.c.kind, answers.c.outcome)
        .join(answers, answers.c.correction_id == corrections.c.id).where(corrections.c.id == str(correction_id))
    ).one()
    db.rollback()
    frame = answer_frame(row.kind, title)
    try:
        sent = send(row.email, frame["subject"], f"{frame['before']}\n\n{row.answer}\n\n{frame['after']}\n")
    except Exception:
        sent = False
    if sent is not True:
        return "unconfirmed"
    db.execute(update(answers).where(answers.c.correction_id == str(correction_id)).values(outcome="sent"))
    db.commit()
    return "sent"


# ── On the public page ───────────────────────────────────────────────────────

def list_published_corrections(db: Session, *, limit: int = 50, offset: int = 0) -> list[PublicCorrection]:
    """Only what an admin wrote: never the reader's words, name or address."""
    rows = db.execute(
        select(corrections.c.id, corrections.c.published_at, corrections.c.page, corrections.c.public_summary,
               corrections.c.kind, corrections.c.named_body)
        .where(corrections.c.published_at.is_not(None))
        .order_by(corrections.c.published_at.desc(), corrections.c.id.desc()).offset(offset).limit(limit))
    return [PublicCorrection(id=row.id, date=utc(row.published_at).astimezone(ZoneInfo("Africa/Nairobi")).date(),
                             path=row.page, summary=row.public_summary, kind=row.kind, named_body=row.named_body)
            for row in rows]


# ── When somebody asks what we hold about them ───────────────────────────────

def messages_from(db: Session, email: str) -> list[str]:
    """The reports that came with this address. None while the tables aren't there."""
    if not tables_ready(db):
        return []
    return list(db.scalars(select(corrections.c.id).where(func.lower(corrections.c.email) == email.lower())
                           .order_by(corrections.c.received_at.desc()).limit(20)))


def _same_sender(ids: list[str]):
    """These reports, and any other the same address sent since."""
    senders = select(func.lower(corrections.c.email)).where(corrections.c.id.in_(ids), corrections.c.email.is_not(None))
    return or_(corrections.c.id.in_(ids), func.lower(corrections.c.email).in_(senders))


def messages_held(db: Session, ids: list[str]) -> list:
    """What we still hold of what they sent. What was deleted on time is not in it."""
    if not ids or not tables_ready(db):
        return []
    return db.execute(select(corrections.c.email, corrections.c.received_at, corrections.c.page, corrections.c.message, corrections.c.evidence,
                             corrections.c.organisation, corrections.c.answer)
                      .where(_same_sender(ids), corrections.c.redacted_at.is_(None)).order_by(corrections.c.received_at)).all()


def delete_messages(db: Session, ids: list[str], now: datetime) -> None:
    """Safe to run again: what is already gone is skipped."""
    if ids and tables_ready(db):
        _delete_details(db, corrections.c.id.in_(list(db.scalars(select(corrections.c.id).where(_same_sender(ids))))), now)


# ── Deleted on time ──────────────────────────────────────────────────────────

def _delete_details(db: Session, which, now: datetime) -> int:
    """A line on the Corrections page stays: it holds only an admin's words. The rest goes whole."""
    db.execute(delete(answers).where(answers.c.correction_id.in_(select(corrections.c.id).where(which))))
    gone = db.execute(delete(corrections).where(which, corrections.c.published_at.is_(None))).rowcount
    return gone + db.execute(update(corrections).where(which, corrections.c.redacted_at.is_(None)).values(
        request_key=None, request_digest=None, email=None, organisation=None, message=None, evidence=None,
        answer=None, redacted_at=now)).rowcount


def expire_private_corrections(db: Session, now: datetime) -> int:
    """Delete what readers sent more than ``DAYS_WE_KEEP_DETAILS`` days ago. Returns how many reports that was."""
    gone = _delete_details(db, corrections.c.received_at < now - timedelta(days=DAYS_WE_KEEP_DETAILS), now)
    db.execute(delete(rate_buckets).where(rate_buckets.c.window < now - timedelta(days=1)))
    return gone
