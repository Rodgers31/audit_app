"""Reports the owner hands in. Admins only. No file ever passes through here."""
from typing import Annotated, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from database import get_db
from routers.admin_operations import OperationsRoute
from services import handed_in_reports as reports
from supabase_auth import AdminUser, require_admin
from utils.audit import record_admin_action

router = APIRouter(prefix="/api/v1/admin/reports", tags=["Admin"], route_class=OperationsRoute,
                   dependencies=[Depends(require_admin)])


class NewFile(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    sha256: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
    bytes: Annotated[int, Field(ge=1, le=2**40)]
    address: Optional[Annotated[str, Field(max_length=1000)]] = None


def _refused(refused: reports.Refused) -> JSONResponse:
    return JSONResponse(reports.reason(refused.code), status_code=503 if refused.code in ("no_store", "store_silent") else 409)


def _unknown() -> HTTPException:
    return HTTPException(status_code=404, detail="There is no record of that report.")


def _note(db: Session, admin: AdminUser, action: str, file: dict) -> None:
    record_admin_action(db, actor=admin, action=action, target_type="report", target_id=file["id"],
                        payload={"kind": file["kind"], "year": file["year"], "part": file["part"], "sha256": file["sha256"]})


@router.get("")
def overview(db: Session = Depends(get_db), admin: AdminUser = Depends(require_admin)) -> dict:
    return reports.overview(db, admin.id)


@router.post("", status_code=201)
def ask(given: NewFile, db: Session = Depends(get_db), admin: AdminUser = Depends(require_admin)):
    try:
        return reports.ask(db, sha256=given.sha256, size=given.bytes, address=given.address, by=admin.id)
    except reports.Refused as refused:
        return _refused(refused)


@router.post("/{id}/arrived")
def arrived(id: str, db: Session = Depends(get_db), admin: AdminUser = Depends(require_admin)):
    try:
        file, new = reports.arrived(db, id, by=admin.id)
    except reports.Refused as refused:
        return _refused(refused)
    except LookupError:
        raise _unknown() from None
    if new:
        _note(db, admin, "reports.handed_in", file)
    return file


@router.post("/{id}/throw-away")
def throw_away(id: str, db: Session = Depends(get_db), admin: AdminUser = Depends(require_admin)):
    try:
        file, gone = reports.throw_away(db, id, by=admin.id)
    except reports.Refused as refused:
        return _refused(refused)
    except LookupError:
        raise _unknown() from None
    if gone:
        _note(db, admin, "reports.thrown_away", file)
    return file
