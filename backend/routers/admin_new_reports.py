"""New reports of the Controller of Budget: look, put it on the site, put the old figures back. Admins only."""
from typing import Annotated, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Path
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from database import get_db
from routers.admin_operations import OperationsRoute
from services import admin_runs, new_reports, website_pages
from supabase_auth import AdminUser, require_admin
from utils.audit import record_admin_action

router = APIRouter(prefix="/api/v1/admin/new-reports", tags=["Admin"], route_class=OperationsRoute,
                   dependencies=[Depends(require_admin)])

Id = Annotated[str, Path(pattern=r"^[0-9a-f-]{36}$")]


class Press(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    seen: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]


class Note(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    county: Optional[Annotated[str, Field(max_length=40)]] = None
    office: Optional[Annotated[str, Field(max_length=300)]] = None
    what: Literal["given", "spent", "own_income", "unpaid_bills", "stopped_projects"]
    words: Annotated[str, Field(max_length=300)]
    page: Optional[Annotated[int, Field(ge=1, le=5000)]] = None


class Answer(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    what: Literal["budget_stages", "unpaid_bills"]
    answer: Optional[Literal["right", "left_out"]] = None


class WhichFile(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    file: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]


def _refused(refused: new_reports.Refused) -> JSONResponse:
    return JSONResponse(new_reports.reason(refused.code), status_code=409)


def _one(db: Session, report_id: str) -> dict:
    row = new_reports.read(db, report_id)
    if row is None or row["from_release"]:
        raise HTTPException(status_code=404, detail="There is no record of that report.")
    return row


@router.get("")
def overview(db: Session = Depends(get_db)) -> dict:
    return new_reports.overview(db)


def _ask_to_read(db: Session, sha256: Optional[str], admin: AdminUser, **which: str):
    """A run on GitHub, because reading a report takes more memory than this server has."""
    try:
        run = new_reports.ask_to_read(db, sha256=sha256, by=admin.id)
    except new_reports.Refused as refused:
        return _refused(refused)
    except admin_runs.Refused as refused:
        return JSONResponse(admin_runs.reason(refused.code), status_code=503 if refused.code == "no_key" else 409)
    record_admin_action(db, actor=admin, action="reports.read_asked", target_type="report",
                        target_id=which.get("id") or sha256, payload={"run": run["id"], "sha256": sha256 or ""})
    return JSONResponse(admin_runs.describe(db, run), status_code=202)


@router.post("/read", status_code=202)
def read_an_added_one(given: WhichFile, db: Session = Depends(get_db), admin: AdminUser = Depends(require_admin)):
    return _ask_to_read(db, given.file, admin)


@router.post("/{id}/try-again", status_code=202)
def try_again(id: Id, db: Session = Depends(get_db), admin: AdminUser = Depends(require_admin)):
    """One we couldn't read, read again. For one their site kept from us, we look at their list again."""
    return _ask_to_read(db, _one(db, id)["sha256"], admin, id=id)


@router.get("/{id}")
def one_report(id: Id, db: Session = Depends(get_db), admin: AdminUser = Depends(require_admin)) -> dict:
    return new_reports.describe(db, _one(db, id), admin.id)


@router.get("/{id}/counties")
def every_county(id: Id, db: Session = Depends(get_db)) -> dict:
    row = _one(db, id)
    if row["kind"] != "county" or row["state"] in ("out", "unreadable"):
        raise HTTPException(status_code=404, detail="This report has no list of counties.")
    return new_reports.counties(db, row, new_reports.money_scores(db))


@router.put("/{id}/notes")
def note(id: Id, given: Note, db: Session = Depends(get_db), admin: AdminUser = Depends(require_admin)):
    _one(db, id)
    try:
        new_reports.save_note(db, id, county=given.county, office=given.office, what=given.what, words=given.words,
                              page=given.page, actor=admin)
    except new_reports.Refused as refused:
        return _refused(refused)
    return new_reports.describe(db, _one(db, id), admin.id)


@router.put("/{id}/confirm")
def confirm(id: Id, given: Answer, db: Session = Depends(get_db), admin: AdminUser = Depends(require_admin)):
    _one(db, id)
    try:
        new_reports.confirm(db, id, what=given.what, answer=given.answer, actor=admin)
    except new_reports.Refused as refused:
        return _refused(refused)
    return new_reports.describe(db, _one(db, id), admin.id)


def _pages_follow(db: Session, report_id: str) -> None:
    """After the save: first our own kept answers, then the website's pages, which are made from them."""
    asked_at = new_reports.now_utc()
    if new_reports.clear_kept_answers() and website_pages.refresh():
        new_reports.pages_were_refreshed(db, report_id, asked_at=asked_at)


def _press(press, db: Session, report_id: str, seen: str, admin: AdminUser):
    _one(db, report_id)
    try:
        if press(db, report_id, seen, actor=admin):
            _pages_follow(db, report_id)
    except new_reports.Refused as refused:
        return _refused(refused)
    return new_reports.describe(db, _one(db, report_id), admin.id)


@router.post("/{id}/put-up")
def put_up(id: Id, given: Press, db: Session = Depends(get_db), admin: AdminUser = Depends(require_admin)):
    return _press(new_reports.put_up, db, id, given.seen, admin)


@router.post("/{id}/put-back")
def put_back(id: Id, given: Press, db: Session = Depends(get_db), admin: AdminUser = Depends(require_admin)):
    return _press(new_reports.put_back, db, id, given.seen, admin)


@router.post("/{id}/refresh-pages")
def refresh_pages(id: Id, db: Session = Depends(get_db), admin: AdminUser = Depends(require_admin)) -> dict:
    """When some pages still show the old figures. Asking twice does no harm."""
    row = _one(db, id)
    if row["put_up_at"] or row["put_back_at"]:
        _pages_follow(db, id)
    return new_reports.describe(db, _one(db, id), admin.id)
