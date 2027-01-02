"""The sources the night reads: what we hold from each, and what needs a look. Admins only."""
import logging
from datetime import date
from typing import Annotated, Callable

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from admin_users_provider import record_admin_action
from cache.invalidation import invalidate_all
from database import get_db
from routers.admin_operations import OperationsRoute
from services import admin_sources, needs_a_look as decisions
from supabase_auth import AdminUser, require_admin

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/admin/sources", tags=["Admin"], route_class=OperationsRoute,
                   dependencies=[Depends(require_admin)])

Page = Annotated[int, Query(ge=1, le=10000)]
PageSize = Annotated[int, Query(ge=1, le=100)]


def _or_404(answer, what: str) -> dict:
    if answer is None:
        raise HTTPException(status_code=404, detail=f"There is no such {what}.")
    return answer


@router.get("")
def list_sources(db: Session = Depends(get_db)) -> dict:
    return admin_sources.read_sources(db)


@router.get("/needs-a-look")
def needs_a_look(page: Page = 1, page_size: PageSize = 20, db: Session = Depends(get_db)) -> dict:
    return admin_sources.read_needs_a_look(db, page, page_size)


@router.get("/needs-a-look/files")
def unread_files(page: Page = 1, page_size: PageSize = 25, db: Session = Depends(get_db)) -> dict:
    return admin_sources.list_unread_files(db, page, page_size)


@router.get("/needs-a-look/deleted")
def deleted_findings(page: Page = 1, page_size: PageSize = 20, db: Session = Depends(get_db)) -> dict:
    return admin_sources.list_deleted(db, page, page_size)


# ── The buttons. Each does all of its work and is in History, or changes nothing ──

Finding = Annotated[int, Path(ge=1, le=2147483647)]


class _Body(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class PageOfReport(_Body):
    page: int = Field(ge=1, le=9999)


class FilesShown(_Body):
    ids: list[Annotated[int, Field(ge=1, le=2147483647)]] = Field(min_length=1, max_length=5000)


def _do(db: Session, actor: AdminUser, action: str, work: Callable[[], dict | None], finding: int | None = None) -> dict:
    try:
        said = work() or {}
        if not record_admin_action(db, actor=actor, action=action, target_type="finding" if finding else "files",
                                   target_id=str(finding) if finding else None, payload=said):
            raise HTTPException(503)
        db.commit()
    except decisions.Refused as refused:
        db.rollback()
        raise HTTPException(refused.status, refused.message) from None
    except Exception:
        db.rollback()
        raise
    return {"ok": True, **said}


@router.post("/needs-a-look/findings/{finding_id}/page")
def add_the_page(finding_id: Finding, body: PageOfReport, actor: AdminUser = Depends(require_admin),
                 db: Session = Depends(get_db)) -> dict:
    def work():
        decisions.add_page(db, finding_id, body.page)
        return {"page": body.page}
    answer = _do(db, actor, "sources.page_added", work, finding_id)
    # The finding is on the site now. The API's kept answers don't have it yet.
    try:
        invalidate_all()
    except Exception as error:
        logger.warning("The kept answers could not be cleared after a page was added: %s", type(error).__name__)
        return {**answer, "refreshed": False}
    return {**answer, "refreshed": True}


@router.post("/needs-a-look/findings/{finding_id}/delete")
def delete_it(finding_id: Finding, actor: AdminUser = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    return _do(db, actor, "sources.finding_deleted", lambda: decisions.delete_finding(db, finding_id), finding_id)


@router.post("/needs-a-look/findings/{finding_id}/bring-back")
def bring_it_back(finding_id: Finding, actor: AdminUser = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    return _do(db, actor, "sources.finding_brought_back", lambda: decisions.bring_back(db, finding_id), finding_id)


@router.post("/needs-a-look/files/clear")
def clear_the_list(body: FilesShown, actor: AdminUser = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    return _do(db, actor, "sources.files_cleared",
               lambda: {"files": decisions.clear_files(db, body.ids, admin_sources.SOURCES)})


@router.get("/records/{job_id}")
def night_of_record(job_id: Annotated[int, Path(ge=1, le=2147483647)], db: Session = Depends(get_db)) -> dict:
    """Where an old link to one record leads now."""
    return _or_404(admin_sources.night_of_record(db, job_id), "record")


@router.get("/nights/{night}")
def record_of_night(night: date, db: Session = Depends(get_db)) -> dict:
    return _or_404(admin_sources.read_record(db, night), "night")


@router.get("/{source}")
def one_source(source: str, db: Session = Depends(get_db)) -> dict:
    return _or_404(admin_sources.read_source(db, source), "source")
