"""Draft-gated HTTP surface for private intake and reviewed corrections."""

import logging
import os
from datetime import datetime, timezone
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session
from starlette.exceptions import HTTPException as StarletteHTTPException

from config.settings import settings
from database import get_db
from services.correction_targets import resolve_correction_target
from services.corrections import (
    CorrectionConflict, CorrectionDraft, CorrectionRateLimited, CorrectionTargetUnavailable, ModerationEntry,
    PublicCorrection, Publication, admit_new_submission, corrections, list_moderation_queue,
    list_published_corrections, notifications, publish_correction, rate_buckets, review_correction, submit_correction,
)
from supabase_auth import AdminUser, require_admin

logger = logging.getLogger(__name__)
_PRIVATE = {"Cache-Control": "private, no-store", "Vary": "Authorization", "Referrer-Policy": "no-referrer"}


def corrections_enabled() -> bool:
    return os.getenv("AUDITGAVA_CORRECTIONS_ENABLED") == "true"


class CorrectionsRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def safe_response(request: Request):
            if not corrections_enabled():
                return JSONResponse({"detail": "Corrections is unavailable."}, status_code=404, headers=_PRIVATE)
            try:
                if request.method == "POST":
                    media_type = request.headers.get("content-type", "").partition(";")[0].strip().lower()
                    if media_type != "application/json":
                        raise HTTPException(415, "Send a JSON submission.")
                    if len(await request.body()) > 32_768:
                        raise HTTPException(413, "The submission is too large.")
                response = await handler(request)
            except RequestValidationError:
                return JSONResponse({"detail": "Check the submission fields."}, status_code=422, headers=_PRIVATE)
            except StarletteHTTPException as exc:
                exc.headers = {**(exc.headers or {}), **_PRIVATE}
                if exc.status_code in {401, 403}:
                    exc.detail = "Administrator access required."
                elif exc.status_code >= 500:
                    exc.detail = "Corrections is temporarily unavailable."
                raise
            except Exception:
                # Validation exceptions and database/driver errors can carry
                # exact request values. Log only the failure event.
                logger.error("Corrections request failed")
                return JSONResponse({"detail": "Corrections is temporarily unavailable."},
                                    status_code=503, headers=_PRIVATE)
            response.headers.update(_PRIVATE)
            return response

        return safe_response


public = APIRouter(prefix="/api/v1/corrections", tags=["Corrections"], route_class=CorrectionsRoute)
admin = APIRouter(prefix="/api/v1/admin/corrections", tags=["Admin"], route_class=CorrectionsRoute,
                  dependencies=[Depends(require_admin)])

PageSize = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0, le=100_000)]
IdempotencyKey = Annotated[str, Header(pattern=r"^[a-f0-9]{64}$", alias="Idempotency-Key")]


class Availability(BaseModel):
    available: Literal[True] = True


@public.get("/availability", response_model=Availability)
def get_corrections_availability(db: Session = Depends(get_db)):
    # Check the owned tables and the serving connection's permissions without
    # reading either private submissions or published entries.
    tables = ((corrections, ("SELECT", "INSERT", "UPDATE")),
              (notifications, ("INSERT",)), (rate_buckets, ("SELECT", "INSERT", "UPDATE")))
    checks = [
        func.has_table_privilege(func.to_regclass(table.fullname), operation).is_(True)
        for table, operations in tables for operation in operations
    ]
    if db.scalar(select(and_(*checks))) is not True:
        raise HTTPException(503, "Corrections is temporarily unavailable.")
    return Availability()


class Intake(CorrectionDraft):
    website: Annotated[str, Field(max_length=256)] = ""


class IntakeReceipt(BaseModel):
    receiptId: UUID
    outcome: Literal["received", "duplicate"]


class Decision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["accept", "reject"]
    revision: Annotated[int, Field(strict=True, ge=1, le=2_147_483_646)]


class PublishDecision(Publication):
    action: Literal["publish"]
    revision: Annotated[int, Field(strict=True, ge=1, le=2_147_483_646)]


class ModerationReceipt(BaseModel):
    id: UUID
    revision: int
    status: Literal["accepted", "rejected", "published"]


@public.post("/submissions", response_model=IntakeReceipt, status_code=201,
             responses={409: {"model": IntakeReceipt}})
def submit_correction_request(
    submission: Intake, key: IdempotencyKey, request: Request, response: Response, db: Session = Depends(get_db),
):
    if submission.website:
        raise HTTPException(422, "Check the submission fields.")
    draft = CorrectionDraft.model_validate(submission.model_dump(exclude={"website"}))
    now = datetime.now(timezone.utc)
    try:
        with db.begin():
            identity, created = submit_correction(
                db, draft, key, now, lambda page, finding: resolve_correction_target(db, page, finding),
            )
            if created:
                peer = request.client.host if request.client else "unknown"
                admit_new_submission(db, now, settings.SECRET_KEY, peer, draft.email)
    except CorrectionTargetUnavailable:
        raise HTTPException(422, "Choose an available public page and finding.") from None
    except CorrectionConflict:
        raise HTTPException(409, "The retry does not match the stored submission.") from None
    except CorrectionRateLimited:
        next_window = 3600 - (now.minute * 60 + now.second)
        raise HTTPException(429, "Please try again later.", headers={"Retry-After": str(next_window)}) from None
    response.status_code = 201 if created else 409
    return IntakeReceipt(receiptId=identity, outcome="received" if created else "duplicate")


@public.get("/log", response_model=list[PublicCorrection], response_model_exclude_none=True)
def get_public_log(limit: PageSize = 50, offset: Offset = 0, db: Session = Depends(get_db)):
    return list_published_corrections(db, limit=limit, offset=offset, require_visible_finding=True)


@public.get("/findings/{finding_id}/replies", response_model=list[PublicCorrection], response_model_exclude_none=True)
def get_finding_replies(
    finding_id: Annotated[int, Field(ge=1, le=2_147_483_647)],
    limit: PageSize = 50, offset: Offset = 0, db: Session = Depends(get_db),
):
    return list_published_corrections(db, limit=limit, offset=offset, finding_id=finding_id, require_visible_finding=True)


@admin.get("", response_model=list[ModerationEntry])
def get_corrections_queue(limit: PageSize = 50, offset: Offset = 0, db: Session = Depends(get_db)):
    return list_moderation_queue(db, limit=limit, offset=offset)


@admin.post("/{correction_id}", response_model=ModerationReceipt)
def moderate_correction_request(
    correction_id: UUID, decision: Annotated[Decision | PublishDecision, Field(discriminator="action")],
    actor: AdminUser = Depends(require_admin), db: Session = Depends(get_db),
):
    now, admin_id = datetime.now(timezone.utc), UUID(actor.id)
    try:
        with db.begin():
            if isinstance(decision, PublishDecision):
                publication = Publication(summary=decision.summary, named_body=decision.named_body)
                revision = publish_correction(
                    db, correction_id, decision.revision, admin_id, publication, now,
                    lambda page, finding: resolve_correction_target(db, page, finding),
                )
                status = "published"
            else:
                status = "accepted" if decision.action == "accept" else "rejected"
                revision = review_correction(db, correction_id, decision.revision, admin_id, status, now)
    except CorrectionTargetUnavailable:
        raise HTTPException(422, "The public page or finding is unavailable.") from None
    except CorrectionConflict:
        raise HTTPException(409, "The correction could not be changed. Reload the queue.") from None
    return ModerationReceipt(id=correction_id, revision=revision, status=status)


router = APIRouter()
router.include_router(public)
router.include_router(admin)



def register_corrections_routes(app: FastAPI) -> None:
    # Omit the routes and their OpenAPI contracts from the default deployment.
    # The handler also checks the flag before body parsing and dependencies.
    if corrections_enabled():
        app.include_router(router)
