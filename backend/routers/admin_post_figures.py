"""Figures a post can start from. Admins only."""
from typing import Annotated, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from database import get_db
from routers.admin_operations import OperationsRoute
from services import post_figures, posts_to_check
from supabase_auth import require_admin

router = APIRouter(prefix="/api/v1/admin/post-figures", tags=["Admin"], route_class=OperationsRoute,
                   dependencies=[Depends(require_admin)])


@router.get("")
def list_figures(
    group: Optional[Literal["counties", "audits", "debt", "budget"]] = None,
    q: Annotated[Optional[str], Query(max_length=80)] = None,
    page: Annotated[int, Query(ge=1, le=1000)] = 1,
    db: Session = Depends(get_db),
) -> dict:
    return post_figures.figures(db, group=group, q=q, page=page)


@router.get("/one")
def one_figure(key: Annotated[str, Query(min_length=1, max_length=120)], db: Session = Depends(get_db)) -> dict:
    found = post_figures.figure(db, key)
    if found is None:
        raise HTTPException(status_code=404, detail="The site doesn't show that figure any more.")
    return found


@router.get("/to-check")
def posts_waiting_for_a_check(page: Annotated[int, Query(ge=1, le=1000)] = 1, db: Session = Depends(get_db)) -> dict:
    """Everything the Posts page shows, in one answer."""
    return posts_to_check.read_page(db, page)


@router.get("/of-post/{post_id}")
def figure_of_a_post(post_id: UUID, db: Session = Depends(get_db)) -> dict:
    found = posts_to_check.read_one(db, post_id)
    if found is None:
        raise HTTPException(status_code=404, detail="There is no such post.")
    return found
