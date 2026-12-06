"""Authenticated county email settings for the actual county follow control."""

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, StrictBool
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from database import get_db
from services import county_follow_consent as consent
from services.county_follow_erasure import CountyErasureDeferred, coordinate_account_erasure
from services.county_identity import legacy_county_route_id, official_county_entities
import supabase_admin
from supabase_admin import SupabaseAdminError
from supabase_auth import get_verified_account_id

router = APIRouter(prefix="/api/v1/user/county-follow", tags=["County follow email"])
NO_STORE = {"Cache-Control": "private, no-store"}
Language = Literal["en", "sw", "plain"]
DeliveryState = Literal["on", "off", "paused", "unavailable", "follow_required", "email_unverified", "notice_changed"]


class CountyEmailPreferenceChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: StrictBool
    notice_version: str | None = Field(default=None, max_length=32)
    notice_digest: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")
    language: Language = "en"


class CountyEmailStatus(BaseModel):
    state: DeliveryState
    notice: str
    notice_version: str
    notice_digest: str


def _county(db, route_id):
    for item in official_county_entities(db).values():
        if legacy_county_route_id(item.canonical_name) == route_id:
            return item
    raise HTTPException(404, "County unavailable", headers=NO_STORE)


def _receipt(state, language):
    return CountyEmailStatus(
        state=state, notice=consent.NOTICE[language], notice_version=consent.NOTICE_VERSION,
        notice_digest=consent.notice_digest(language),
    )


@router.get("/{route_id}/email", response_model=CountyEmailStatus)
def read_county_email(route_id: str, response: Response, language: Language = "en",
                      account: str = Depends(get_verified_account_id), db: Session = Depends(get_db)):
    response.headers.update(NO_STORE)
    try:
        county = _county(db, route_id)
        return _receipt(consent.get_status(db, account_id=UUID(account), county=county), language)
    except (SQLAlchemyError, SupabaseAdminError):
        raise HTTPException(503, "County email settings are temporarily unavailable", headers=NO_STORE) from None


@router.put("/{route_id}/email", response_model=CountyEmailStatus)
def change_county_email(route_id: str, body: CountyEmailPreferenceChange, response: Response,
                        account: str = Depends(get_verified_account_id), db: Session = Depends(get_db)):
    response.headers.update(NO_STORE)
    try:
        county = _county(db, route_id)
        state = consent.save_preference(
            db, county=county, account_id=UUID(account), subscribe=body.enabled,
            notice_version=body.notice_version, language=body.language, digest=body.notice_digest,
        )
        db.commit()
        return _receipt(state, body.language)
    except (SQLAlchemyError, SupabaseAdminError):
        db.rollback()
        raise HTTPException(503, "County email settings are temporarily unavailable", headers=NO_STORE) from None


@router.delete("/account")
def erase_county_follow_account(
    response: Response,
    confirmation: str | None = Header(default=None, alias="X-AuditGava-Account-Id"),
    account: str = Depends(get_verified_account_id),
    db: Session = Depends(get_db),
):
    if confirmation != account:
        raise HTTPException(409, "Account confirmation no longer matches", headers=NO_STORE)

    def delete_auth():
        result = supabase_admin.delete_user(account)
        if result == {}:
            return
        if isinstance(result, dict) and set(result) == {"user"}:
            result = result["user"]
        supabase_admin._verify_account_record(result, "id", account)

    try:
        coordinate_account_erasure(db, UUID(account), lookup_auth=supabase_admin.get_user, delete_auth=delete_auth)
    except (CountyErasureDeferred, SQLAlchemyError, SupabaseAdminError):
        raise HTTPException(503, "Account erasure has not finished", headers=NO_STORE) from None
    response.headers.update(NO_STORE)
    return {"ok": True}
