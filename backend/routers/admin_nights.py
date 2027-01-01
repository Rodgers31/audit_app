"""How each night's load went. Admins only."""
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from database import get_db
from routers.admin_operations import OperationsRoute
from services.nights import read_night, read_nights
from supabase_auth import require_admin

router = APIRouter(prefix="/api/v1/admin/nights", tags=["Admin"], route_class=OperationsRoute,
                   dependencies=[Depends(require_admin)])


@router.get("")
def list_nights(count: Annotated[int, Query(ge=1, le=31)] = 14, db: Session = Depends(get_db)) -> dict:
    return read_nights(db, count)


@router.get("/{night}")
def one_night(night: date, db: Session = Depends(get_db)) -> dict:
    answer = read_night(db, night)
    if answer is None:
        raise HTTPException(status_code=404, detail="There is no record of that night.")
    return answer
