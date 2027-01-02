"""The alert switches. Admins only. Every change is an entry in the admin history."""
from typing import Literal, Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field, StrictBool
from sqlalchemy.orm import Session

from database import get_db
from routers.admin_operations import OperationsRoute
from services import admin_alerts
from supabase_auth import AdminUser, require_admin
from utils.audit_policy import ALERT_CHOICES

router = APIRouter(prefix="/api/v1/admin/alerts", tags=["Admin"], route_class=OperationsRoute,
                   dependencies=[Depends(require_admin)])


class Change(BaseModel):
    model_config = ConfigDict(extra="forbid")
    choice: Literal[ALERT_CHOICES]
    on: StrictBool
    #: The reader's own, so that 7:00 am is theirs
    time_zone: Optional[str] = Field(None, max_length=64)


@router.get("")
def alerts(db: Session = Depends(get_db)) -> dict:
    return admin_alerts.for_the_page(db)


@router.patch("")
def change_one(change: Change, db: Session = Depends(get_db), actor: AdminUser = Depends(require_admin)) -> dict:
    admin_alerts.save_choice(db, actor=actor, choice=change.choice, on=change.on, time_zone=change.time_zone)
    return admin_alerts.for_the_page(db)
