"""The public side of reported mistakes: the form, and what the Corrections page prints. Off unless it is switched on."""

import logging
import os
from datetime import datetime, timezone
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from starlette.exceptions import HTTPException as StarletteHTTPException

from config.settings import settings
from database import get_db
from services.correction_targets import resolve_correction_target
from services.corrections import (
    DAYS_WE_KEEP_DETAILS, CorrectionConflict, CorrectionDraft, CorrectionRateLimited, CorrectionTargetUnavailable,
    PublicCorrection, admit_new_submission, list_published_corrections, submit_correction, tables_ready,
)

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


router = APIRouter(prefix="/api/v1/corrections", tags=["Corrections"], route_class=CorrectionsRoute)

PageSize = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0, le=100_000)]
IdempotencyKey = Annotated[str, Header(pattern=r"^[a-f0-9]{64}$", alias="Idempotency-Key")]


class Availability(BaseModel):
    available: Literal[True] = True
    #: How long what a reader sends is kept. The form says it, so it is the same number that is kept to.
    kept_days: int = DAYS_WE_KEEP_DETAILS


@router.get("/availability", response_model=Availability)
def get_corrections_availability(db: Session = Depends(get_db)):
    if not tables_ready(db):
        raise HTTPException(503, "Corrections is temporarily unavailable.")
    return Availability()


class Intake(CorrectionDraft):
    website: Annotated[str, Field(max_length=256)] = ""


class IntakeReceipt(BaseModel):
    receiptId: UUID
    outcome: Literal["received", "duplicate"]


@router.post("/submissions", response_model=IntakeReceipt, status_code=201,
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
                db, draft, key, now, lambda page: resolve_correction_target(db, page),
            )
            if created:
                peer = request.client.host if request.client else "unknown"
                admit_new_submission(db, now, settings.SECRET_KEY, peer, draft.email)
    except CorrectionTargetUnavailable:
        raise HTTPException(422, "Choose an available public page.") from None
    except CorrectionConflict:
        raise HTTPException(409, "The retry does not match the stored submission.") from None
    except CorrectionRateLimited:
        next_window = 3600 - (now.minute * 60 + now.second)
        raise HTTPException(429, "Please try again later.", headers={"Retry-After": str(next_window)}) from None
    response.status_code = 201 if created else 409
    return IntakeReceipt(receiptId=identity, outcome="received" if created else "duplicate")


@router.get("/log", response_model=list[PublicCorrection], response_model_exclude_none=True)
def get_public_log(limit: PageSize = 50, offset: Offset = 0, db: Session = Depends(get_db)):
    return list_published_corrections(db, limit=limit, offset=offset)


def register_corrections_routes(app: FastAPI) -> None:
    # Omit the routes and their OpenAPI contracts from the default deployment.
    # The handler also checks the flag before body parsing and dependencies.
    if corrections_enabled():
        app.include_router(router)
