"""Reading one source on demand, or all of them, and which sources the night reads. Admins only."""
from typing import Annotated, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, StrictBool
from sqlalchemy.orm import Session

from database import get_db
from routers.admin_operations import OperationsRoute
from services import admin_runs
from supabase_auth import AdminUser, require_admin
from utils.audit import record_admin_action

router = APIRouter(prefix="/api/v1/admin/runs", tags=["Admin"], route_class=OperationsRoute,
                   dependencies=[Depends(require_admin)])

Id = Annotated[str, Field(pattern=r"^[0-9a-f-]{36}$")]


class Ask(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["try", "load", "put_back"]
    of: Optional[Id] = None
    file: Optional[Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]] = None


class Nightly(BaseModel):
    model_config = ConfigDict(extra="forbid")
    on: StrictBool


def _known(source: str, *, whole: bool = False) -> str:
    if source not in admin_runs.ADMIN_SOURCES and not (whole and source == admin_runs.WHOLE_LOAD):
        raise HTTPException(status_code=404, detail="We don’t know that source.")
    return source


def _refused(refused: admin_runs.Refused) -> JSONResponse:
    return JSONResponse(admin_runs.reason(refused.code), status_code=503 if refused.code == "no_key" else 409)


@router.get("/run/{id}")
def one_run(id: str, db: Session = Depends(get_db)) -> dict:
    answer = admin_runs.one_run(db, id)
    if answer is None:
        raise HTTPException(status_code=404, detail="There is no record of that run.")
    return answer


@router.get("/{source}")
def place(source: str, db: Session = Depends(get_db)) -> dict:
    return admin_runs.place(db, _known(source, whole=True))


@router.post("/{source}", status_code=202)
def start(source: str, ask: Ask, db: Session = Depends(get_db), admin: AdminUser = Depends(require_admin)):
    _known(source, whole=True)
    try:
        run = admin_runs.start(db, source, kind=ask.kind, of=ask.of, file=ask.file, by=admin.id)
    except admin_runs.Refused as refused:
        return _refused(refused)
    record_admin_action(db, actor=admin, action="sources.all_asked" if source == admin_runs.WHOLE_LOAD
                        else "sources.put_back_asked" if ask.kind == "put_back"
                        else "sources.load_asked" if ask.kind == "load" else "sources.try_asked",
                        target_type="source", target_id=source, payload={"run": run["id"]})
    return admin_runs.describe(db, run)


@router.put("/{source}/nightly")
def nightly(source: str, wanted: Nightly, db: Session = Depends(get_db), admin: AdminUser = Depends(require_admin)):
    _known(source)
    try:
        answer, changed = admin_runs.switch_nightly(db, source, wanted.on, by=admin.id)
    except admin_runs.Refused as refused:
        return _refused(refused)
    if changed:
        record_admin_action(db, actor=admin, action="sources.night_on" if wanted.on else "sources.night_off",
                            target_type="source", target_id=source)
    return answer
