"""Every router of the redesigned admin, in one place.

``main.py`` includes this one router and calls ``start`` and ``stop`` once, so a
new admin page never has to change ``main.py``. Each router below checks for an
admin itself, and so does this one: a route added without a check is still closed.
"""
import logging

from fastapi import APIRouter, Depends

from routers import (
    admin_alerts, admin_health, admin_mistakes, admin_new_reports, admin_newsletter, admin_nights, admin_post_figures, admin_reports, admin_runs, admin_sources,
    admin_waiting,
)
from services import admin_alerts as alerts
from services.github_runs import github_runs
from supabase_auth import require_admin

logger = logging.getLogger(__name__)

router = APIRouter(dependencies=[Depends(require_admin)])
for part in (admin_nights, admin_waiting, admin_health, admin_alerts, admin_sources, admin_post_figures,
             admin_newsletter, admin_reports, admin_mistakes, admin_runs, admin_new_reports):
    router.include_router(part.router)


async def start() -> None:
    """The server started. What fails here must not stop the public site."""
    try:
        github_runs.start()
        await alerts.start()
    except Exception as error:
        logger.error("The admin's background parts did not start: %s", type(error).__name__)


async def stop() -> None:
    try:
        github_runs.stop()
        await alerts.stop()
    except Exception as error:
        logger.error("The admin's background parts did not stop cleanly: %s", type(error).__name__)
