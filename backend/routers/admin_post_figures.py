"""Figures a post can start from. Admins only. No routes yet: its own card adds them here."""
from fastapi import APIRouter, Depends

from routers.admin_operations import OperationsRoute
from supabase_auth import require_admin

router = APIRouter(prefix="/api/v1/admin/post-figures", tags=["Admin"], route_class=OperationsRoute,
                   dependencies=[Depends(require_admin)])
