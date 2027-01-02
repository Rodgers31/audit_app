"""Reported mistakes, for the owner. Admins only. It works, and says what is missing, while the form is switched off."""
import logging
from datetime import datetime, timezone
from typing import Annotated, Any, Callable, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from admin_users_provider import record_admin_action
from database import get_db
from routers.admin_operations import OperationsRoute
from routers.corrections import corrections_enabled
from services import correction_targets as pages
from services import corrections as store
from services.email_service import _smtp_configured, send_transactional_email
from services.mistake_keeper import keeper
from supabase_auth import AdminUser, require_admin

logger = logging.getLogger(__name__)
#: Its lifespan is the one place that starts the deleting. ``main.py`` takes it up with the admin's other routers.
router = APIRouter(prefix="/api/v1/admin/mistakes", tags=["Admin"], route_class=OperationsRoute,
                   dependencies=[Depends(require_admin)], lifespan=keeper)

State = Literal["new", "they_right", "we_right", "no_figure"]


class Setup(BaseModel):
    """What "Report a mistake" needs on this side. The website's own setting is the website's to tell."""

    tables: bool
    email: bool
    server: bool
    kept_days: int = store.DAYS_WE_KEEP_DETAILS


class Row(BaseModel):
    id: UUID
    title: str
    state: State
    #: ``None`` when what they wrote has been deleted
    message: str | None
    sender: Literal["reader", "ministry", "county", "office"]
    received_at: datetime
    started: bool


class Mistakes(BaseModel):
    setup: Setup
    #: ``None`` while the tables aren't there: that is not the same as none
    total: int | None
    mistakes: list[Row]


class OnTheSite(BaseModel):
    name: str
    says: str
    report_url: str | None


class Email(BaseModel):
    subject: str
    before: str
    after: str


class Done(BaseModel):
    at: datetime
    published: bool
    answer: Literal["none", "unconfirmed", "sent"]
    #: What the site said when it was decided
    site_says: str | None


class Mistake(Row):
    page: str
    left_email: bool
    organisation: str | None
    link: str | None
    revision: int
    saved_at: datetime | None
    work: store.Work
    #: ``None`` when it can't be read right now
    on_the_site: list[OnTheSite] | None
    email: Email
    done: Done | None
    setup: Setup


class Change(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: Annotated[int, Field(strict=True, ge=1, le=2_147_483_646)]
    work: store.Work


class OpenedEmail(BaseModel):
    email: str


def mail_sender() -> Callable[[str, str, str], bool]:
    """Tests put a mailbox here."""
    return send_transactional_email


def email_ready() -> bool:
    return _smtp_configured()


def _setup(db: Session, email: bool) -> Setup:
    return Setup(tables=store.tables_ready(db), email=email, server=corrections_enabled())


def _or_none(db: Session, read: Callable[[], Any]) -> Any:
    """A name or a figure that can't be read must not hide the report itself."""
    try:
        return read()
    except Exception as error:
        logger.warning("The page of a report could not be read: %s", type(error).__name__)
        db.rollback()
        return None


def _title(db: Session, page: str) -> str:
    return _or_none(db, lambda: pages.page_title(db, page)) or page.partition("?")[0]


def _row(db: Session, row) -> dict:
    return dict(
        id=row.id, title=_title(db, row.page), state=row.verdict if row.done_at else "new", message=row.message,
        sender=pages.office_kind(row.page) if row.kind == "reply" else "reader", received_at=store.utc(row.received_at),
        started=row.saved_at is not None and row.done_at is None)


def _site_says(db: Session, page: str, figure: str | None) -> str | None:
    shown = _or_none(db, lambda: pages.on_the_site(db, page)) if figure else None
    return next((one["says"] for one in shown or [] if one["name"] == figure), None)


def _found(db: Session, mistake_id: UUID):
    if not store.tables_ready(db):
        raise HTTPException(404, "no_tables")
    row = store.read_mistake(db, mistake_id)
    if row is None:
        raise HTTPException(404, "gone")
    return row


def _whole(db: Session, mistake_id: UUID, email: bool) -> Mistake:
    row = _found(db, mistake_id)
    shown = _row(db, row)
    return Mistake(
        **shown, page=row.page, left_email=row.left_email, organisation=row.organisation, link=row.evidence,
        revision=row.revision, saved_at=store.utc(row.saved_at),
        work=store.Work(**{name: getattr(row, name) for name in store.Work.model_fields}),
        on_the_site=_or_none(db, lambda: pages.on_the_site(db, row.page)),
        email=store.answer_frame(row.kind, shown["title"]),
        done=Done(at=store.utc(row.done_at), published=row.published_at is not None, answer=row.outcome or "none",
                  site_says=row.site_says) if row.done_at else None,
        setup=_setup(db, email))


def _record(db: Session, actor: AdminUser, action: str, mistake_id: UUID, payload: dict | None = None) -> None:
    """No entry in the history, no change."""
    if record_admin_action(db, actor=actor, action=action, target_type="mistake", target_id=str(mistake_id),
                           payload=payload) is not True:
        db.rollback()
        raise HTTPException(503)


@router.get("", response_model=Mistakes, summary="What readers reported, newest first")
def mistakes(done: bool = False, limit: Annotated[int, Query(ge=1, le=100)] = 50,
             offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
             db: Session = Depends(get_db), email: bool = Depends(email_ready)):
    setup = _setup(db, email)
    if not setup.tables:
        return Mistakes(setup=setup, total=None, mistakes=[])
    total, rows = store.list_mistakes(db, done=done, limit=limit, offset=offset)
    return Mistakes(setup=setup, total=total, mistakes=[Row(**_row(db, row)) for row in rows])


@router.get("/{mistake_id}", response_model=Mistake, summary="One report, and what the site says now")
def one_mistake(mistake_id: UUID, db: Session = Depends(get_db), email: bool = Depends(email_ready)):
    return _whole(db, mistake_id, email)


@router.post("/{mistake_id}/email", response_model=OpenedEmail, summary="Show the reader's email")
def open_email(mistake_id: UUID, actor: AdminUser = Depends(require_admin), db: Session = Depends(get_db)):
    _found(db, mistake_id)
    address = store.open_email(db, mistake_id)
    if address is None:
        raise HTTPException(404, "no_email")
    _record(db, actor, "mistakes.email_opened", mistake_id)
    return OpenedEmail(email=address)


@router.put("/{mistake_id}", response_model=Mistake, summary="Save for later. Readers don't see it")
def save(mistake_id: UUID, change: Change, actor: AdminUser = Depends(require_admin), db: Session = Depends(get_db),
         email: bool = Depends(email_ready)):
    page = _found(db, mistake_id).page
    says = _site_says(db, page, change.work.figure)
    try:
        store.save_work(db, mistake_id, change.revision, change.work, says, datetime.now(timezone.utc))
    except store.CorrectionConflict:
        db.rollback()
        raise HTTPException(409, "changed") from None
    _record(db, actor, "mistakes.saved", mistake_id)
    db.commit()
    return _whole(db, mistake_id, email)


@router.post("/{mistake_id}/finish", response_model=Mistake, summary="Publish it, answer it, or only close it")
def finish(mistake_id: UUID, change: Change, actor: AdminUser = Depends(require_admin), db: Session = Depends(get_db),
           email: bool = Depends(email_ready), send: Callable = Depends(mail_sender)):
    row, work = _found(db, mistake_id), change.work
    published, answered = work.public_summary is not None, work.answer is not None
    if (published or answered) and not corrections_enabled():
        raise HTTPException(409, "switched_off")
    if answered and not email:
        raise HTTPException(409, "email_not_set_up")
    title, says = _title(db, row.page), _site_says(db, row.page, work.figure)
    try:
        store.finish_mistake(db, mistake_id, change.revision, UUID(actor.id), work, says, datetime.now(timezone.utc))
    except store.CorrectionConflict:
        db.rollback()
        raise HTTPException(409, "changed") from None
    except store.CorrectionUnfinished as why:
        db.rollback()
        raise HTTPException(422, str(why)) from None
    _record(db, actor, "mistakes.done", mistake_id, {"verdict": work.verdict, "published": published, "answered": answered})
    db.commit()
    if answered:
        store.send_answer(db, mistake_id, title, send)
    return _whole(db, mistake_id, email)
