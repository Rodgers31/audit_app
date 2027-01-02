"""Is the site OK? Admins only."""
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from database import get_db
from routers.admin_operations import OperationsRoute
from services import admin_alerts, admin_health
from supabase_auth import require_admin

router = APIRouter(prefix="/api/v1/admin/health", tags=["Admin"], route_class=OperationsRoute,
                   dependencies=[Depends(require_admin)])


def _emails(db: Session) -> Optional[dict]:
    try:
        return admin_alerts.working(db)
    except Exception:
        return None


@router.get("")
def health(again: bool = Query(False, description="Look again now"), db: Session = Depends(get_db)) -> dict:
    return {**admin_health.read_health(db, again=again), "emails": _emails(db)}
