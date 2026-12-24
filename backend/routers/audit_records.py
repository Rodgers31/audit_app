"""The audit records behind the audit, ministry, county and Home pages.

No route here returns a sum of audit amounts. The shapes are described in
``services/audit_records.py``.
"""

import logging
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.exc import OperationalError, SQLAlchemyError
from sqlalchemy.orm import Session

from cache.redis_cache import cached
from database import get_db
from services import audit_records

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1/audit-records", tags=["Audit Records"])

TWELVE_HOURS = 43200
Scope = Literal["county", "national"]


def _answer(read, *args, **kwargs):
    try:
        return read(*args, **kwargs)
    except audit_records.UnknownPlace as error:
        raise HTTPException(status_code=404, detail=f"Unknown {error}")
    except OperationalError as error:
        logger.error("Audit records: database unavailable: %s", error)
        raise HTTPException(status_code=503, detail="Database unavailable")
    except SQLAlchemyError as error:
        logger.error("Audit records: database error: %s", error)
        raise HTTPException(status_code=500, detail="Database query failed")


@router.get("/findings")
@cached(key_prefix="audit_records:findings", ttl=TWELVE_HOURS)
def get_findings(
    scope: Scope = "county",
    county: Optional[str] = Query(None, max_length=60),
    group: Optional[str] = Query(None, max_length=60),
    office: Optional[str] = Query(
        None, max_length=20, pattern=r"^(executive|assembly|\d{4}(-\d+)?)$",
        description="executive or assembly for a county, an account id for a ministry",
    ),
    year: Optional[str] = Query(None, max_length=7, description="Such as 2024/25"),
    level: Optional[Literal["serious", "warning", "note"]] = None,
    q: Optional[str] = Query(None, min_length=2, max_length=100),
    sort: Literal["level", "amount"] = "level",
    page: int = Query(1, ge=1, le=1000),
    limit: int = Query(20, ge=1, le=50),
    db: Session = Depends(get_db),
):
    """One page of findings, the total, and the count at each level."""
    return _answer(
        audit_records.findings, db, scope=scope, county=county, group=group, office=office,
        year=year, level=level, q=q, sort=sort, page=page, limit=limit,
    )


@router.get("/counts")
@cached(key_prefix="audit_records:counts", ttl=TWELVE_HOURS)
def get_counts(
    scope: Scope = "county",
    county: Optional[str] = Query(None, max_length=60),
    group: Optional[str] = Query(None, max_length=60),
    year: Optional[str] = Query(None, max_length=7),
    db: Session = Depends(get_db),
):
    """Findings by county or national account, year and level."""
    return _answer(audit_records.counts, db, scope=scope, county=county, group=group, year=year)


@router.get("/verdicts")
def get_verdicts(
    scope: Scope = "county",
    county: Optional[str] = Query(None, max_length=60),
    group: Optional[str] = Query(None, max_length=60),
    year: Optional[str] = Query(None, max_length=7),
):
    """The auditor's verdicts, from the auditor's own lists. No database."""
    return _answer(audit_records.verdicts, scope=scope, county=county, group=group, year=year)


@router.get("/ministries")
@cached(key_prefix="audit_records:ministries", ttl=TWELVE_HOURS)
def get_ministries(db: Session = Depends(get_db)):
    """The ten ministry groups."""
    return _answer(audit_records.ministries, db)


@router.get("/ministries/{group}")
@cached(key_prefix="audit_records:ministry", ttl=TWELVE_HOURS)
def get_ministry_group(group: str, db: Session = Depends(get_db)):
    """One ministry group, its accounts, projects and unfixed problems."""
    return _answer(audit_records.ministry_group, db, group)


@cached(key_prefix="audit_records:daily", ttl=TWELVE_HOURS)
def _daily_words(day: str, db: Session):
    return _answer(audit_records.daily_words, db, day)


@router.get("/daily-words")
def get_daily_words(db: Session = Depends(get_db)):
    """The auditor's words for Home: one set a day, the same for everyone."""
    return _daily_words(audit_records.today_in_kenya(), db)
