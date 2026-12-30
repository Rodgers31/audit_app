"""Give a new release the reports earlier nights already downloaded.

GitHub keeps the nightly's downloaded PDFs per release, so the first night of
every release began with none and asked the publishers for all of them again. On
30 December 2026 the Controller of Budget's site was slow, and that alone ran the
night out of time.

Each download is already kept in our private store under its SHA-256. A job now
writes down which reports it used, and :func:`restore` puts those back in the
cache before a night begins, with the date and the file name the publisher gave
them. So they expire when they would have, and a report the publisher has since
replaced is still downloaded again. A copy that can't be read, or isn't the same
file, is left out, and the night downloads it as before.
"""
from __future__ import annotations

import hashlib
import json
import logging
import math
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory

logger = logging.getLogger("seeding.saved_reports")

KEY = "saved_reports"
#: What ``held_reports`` calls bytes a publisher served us on an earlier night.
ORIGIN = "earlier_download"
_FIELDS = ("url", "sha256", "bytes", "created_at", "fingerprint")
_MAX_BYTES = 64 * 1024 * 1024
#: The night can do without this, so it never gets long.
_MAX_SECONDS = 150
_LOOK_BACK_DAYS = 30

_used: dict[str, dict] = {}


def _entry(raw) -> dict | None:
    """The five facts that identify a saved report, or None when one is wrong."""
    if type(raw) is not dict:
        return None
    entry = {name: raw.get(name) for name in _FIELDS}
    if (type(entry["url"]) is not str or not entry["url"].startswith("https://") or len(entry["url"]) > 2000
            or type(entry["sha256"]) is not str or re.fullmatch(r"[0-9a-f]{64}", entry["sha256"]) is None
            or type(entry["bytes"]) is not int or not 0 < entry["bytes"] <= _MAX_BYTES
            or type(entry["created_at"]) not in (int, float) or not math.isfinite(entry["created_at"])
            or entry["fingerprint"] is not None and type(entry["fingerprint"]) is not str):
        return None
    return entry


def note(sidecar: dict) -> None:
    """Remember a report this source used. Copies from private storage have their own way back."""
    entry = _entry(sidecar)
    if entry is not None and sidecar.get("restored_from") in (None, ORIGIN):
        _used[entry["url"]] = entry


def take() -> list[dict]:
    """The reports used since the last call, for the job's record."""
    used = [_used[url] for url in sorted(_used)]
    _used.clear()
    return used


def recorded(session) -> list[dict]:
    """The newest record of each report, largest first."""
    from sqlalchemy import select

    from models import IngestionJob

    since = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=_LOOK_BACK_DAYS)
    newest: dict[str, dict] = {}
    for rows in session.scalars(select(IngestionJob.meta[KEY]).where(
            IngestionJob.dry_run.is_(False), IngestionJob.started_at >= since).order_by(IngestionJob.id.desc())):
        for entry in filter(None, map(_entry, rows if type(rows) is list else [])):
            newest.setdefault(entry["url"], entry)
    return sorted(newest.values(), key=lambda entry: -entry["bytes"])


def restore(entries: list[dict], store, cache_dir: Path, *, ttl_seconds: int, max_seconds: float = _MAX_SECONDS) -> dict:
    """Put back what is missing from ``cache_dir``, and count what happened."""
    from .pdf_download import _cache_paths, _looks_like_whole_pdf

    counts = {"restored": 0, "already_here": 0, "too_old": 0, "not_read": 0}
    deadline = time.monotonic() + max_seconds
    cache_dir.mkdir(parents=True, exist_ok=True)
    for entry in entries:
        pdf, sidecar = _cache_paths(cache_dir, entry["url"])
        if pdf.exists():
            counts["already_here"] += 1
            continue
        if not 0 <= time.time() - entry["created_at"] < ttl_seconds:
            counts["too_old"] += 1
            continue
        try:
            if time.monotonic() >= deadline:
                raise TimeoutError
            body = store.read(entry["sha256"])
            if len(body) != entry["bytes"] or hashlib.sha256(body).hexdigest() != entry["sha256"]:
                raise ValueError
            with TemporaryDirectory(prefix=".saved-", dir=cache_dir) as folder:
                staged = Path(folder) / "report.pdf"
                staged.write_bytes(body)
                if not _looks_like_whole_pdf(staged):
                    raise ValueError
                sidecar.write_text(json.dumps({**entry, "restored_from": ORIGIN}), encoding="utf-8")
                os.replace(staged, pdf)
            counts["restored"] += 1
        except Exception as exc:
            # The class only: a storage error can name private objects.
            logger.warning("Saved copy not used (%s): %s", type(exc).__name__, entry["url"])
            counts["not_read"] += 1
    return counts


def main() -> int:
    """Always 0: without this the night only downloads more."""
    try:
        from database import SessionLocal
        from services.receipt_store import configured_receipt_store

        from .config import get_settings

        settings = get_settings()
        with SessionLocal() as session:
            entries = recorded(session)
        counts = restore(entries, configured_receipt_store(settings),
                         settings.cache_path.expanduser() / "pdfs", ttl_seconds=settings.pdf_cache_ttl_seconds)
        print(f"Saved reports: {json.dumps(counts)}")
    except Exception as exc:
        print(f"Saved reports: none brought back ({type(exc).__name__}). The night will download them.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
