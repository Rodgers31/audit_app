"""What waits for the owner. Admins only."""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from database import get_db
from routers.admin_operations import OperationsRoute
from services.admin_waiting import read_waiting
from supabase_auth import require_admin

router = APIRouter(prefix="/api/v1/admin/waiting", tags=["Admin"], route_class=OperationsRoute,
                   dependencies=[Depends(require_admin)])


@router.get("")
def waiting(db: Session = Depends(get_db)) -> dict:
    return read_waiting(db)
