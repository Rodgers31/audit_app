"""Ask the website to make its pages again after the figures behind them changed.

The same signed request the nightly load sends. ``PAGES`` repeats the list in
``frontend/lib/revalidation/paths.json``, because the server is built without
the website's files; a test holds the two together.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import time
from typing import Callable

import httpx

logger = logging.getLogger(__name__)

WEBSITE = "https://www.auditgava.com"
PAGES = (
    "/", "/audits", "/audits/ministries", "/audits/ministries/[group]", "/budget", "/counties", "/counties/[id]",
    "/counties/compare", "/debt", "/transparency", "/accountability/unaccounted-funds", "/sources",
)
WAIT_SECONDS = 12


def _post(url: str, body: bytes, signature: str) -> tuple:
    answer = httpx.post(url, content=body, timeout=WAIT_SECONDS, follow_redirects=False,
                        headers={"content-type": "application/json", "x-revalidate-signature": signature})
    return answer.status_code, answer.json()


#: A test puts a made-up website here.
post: Callable[[str, bytes, str], tuple] = _post


def refresh() -> bool:
    """``True`` only when the website says it took every page on the list."""
    secret = os.getenv("REVALIDATE_SECRET") or ""
    if not secret:
        logger.warning("The website was not asked to refresh its pages: this server has no key for that")
        return False
    body = json.dumps({"paths": list(PAGES), "ts": int(time.time())}, separators=(",", ":")).encode()
    try:
        status, said = post(f"{WEBSITE}/api/revalidate", body, hmac.new(secret.encode(), body, hashlib.sha256).hexdigest())
    except (httpx.HTTPError, ValueError) as error:
        logger.warning("The website did not say that it refreshed its pages: %s", type(error).__name__)
        return False
    if status != 200 or not isinstance(said, dict) or set(said.get("revalidated") or ()) != set(PAGES):
        logger.warning("The website did not refresh every page: HTTP %s", status)
        return False
    return True
