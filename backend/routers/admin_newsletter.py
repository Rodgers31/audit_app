"""The newsletter: who signed up. Admins only. Addresses stay hidden until one is opened, and that is recorded."""
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from admin_users_provider import record_admin_action
from database import get_db
from models import NewsletterSubscriber
from routers import user_features
from routers.admin_operations import OperationsRoute
from supabase_auth import AdminUser, require_admin
from utils.hidden_address import hidden_address

router = APIRouter(prefix="/api/v1/admin/newsletter", tags=["Admin"], route_class=OperationsRoute,
                   dependencies=[Depends(require_admin)])
NEWEST = 200


class SignUp(BaseModel):
    id: int
    hidden_address: str
    state: Literal["confirmed", "not_confirmed", "left"]
    signed_up_at: datetime | None


class SignUps(BaseModel):
    sign_ups_open: bool
    total: int
    newest: list[SignUp]


class OpenedAddress(BaseModel):
    id: int
    address: str


@router.get("", response_model=SignUps, summary="Who signed up for the newsletter")
def sign_ups(db: Session = Depends(get_db)):
    rows = db.scalars(select(NewsletterSubscriber).order_by(
        NewsletterSubscriber.subscribed_at.desc(), NewsletterSubscriber.id.desc()).limit(NEWEST)).all()
    return SignUps(
        sign_ups_open=user_features.SIGN_UPS_OPEN,
        total=db.scalar(select(func.count()).select_from(NewsletterSubscriber)),
        newest=[SignUp(
            id=row.id, hidden_address=hidden_address(row.email) or "••••",
            state="left" if row.unsubscribed_at else "confirmed" if row.confirmed else "not_confirmed",
            signed_up_at=row.subscribed_at and row.subscribed_at.replace(tzinfo=row.subscribed_at.tzinfo or timezone.utc),
        ) for row in rows])


@router.post("/{sign_up_id}/open", response_model=OpenedAddress, summary="Show one address in full")
def open_address(sign_up_id: int = Path(ge=1, le=2**31 - 1), actor: AdminUser = Depends(require_admin),
                 db: Session = Depends(get_db)):
    row = db.get(NewsletterSubscriber, sign_up_id)
    if row is None:
        raise HTTPException(404, "This sign-up is not on the list any more.")
    # No record, no address.
    if record_admin_action(db, actor=actor, action="newsletter.opened", target_type="newsletter_sign_up",
                           target_id=str(row.id)) is not True:
        raise HTTPException(503)
    return OpenedAddress(id=row.id, address=row.email)
