"""The sources the night reads: what we hold from each, and what needs a look. Admins only."""
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from sqlalchemy.orm import Session

from database import get_db
from routers.admin_operations import OperationsRoute
from services import admin_sources
from supabase_auth import require_admin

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
