"""Read a report the owner handed in, with the source's own reader, in place of the publisher's site.

The bytes come from the private store by a link that ends by itself. Before the
reader begins, the fingerprint is checked again and the cover has to name the
report its address says it is. While it reads, the publisher's site is not asked
for anything: its list of reports is stood in for by the one address, and its
download by the file. Both stay in a folder of their own, so no night ever
finds this file among its downloads.
"""
from __future__ import annotations

import hashlib
import json
import logging
import re
import ssl
import time
import urllib.request
from contextlib import ExitStack, contextmanager
from dataclasses import dataclass, field
from decimal import Decimal
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, Callable, Iterator, Optional

from services.handed_in_reports import MOST_BYTES, Report, here, report_at, said, uses_of

logger = logging.getLogger("seeding.handed_in")

#: A download with this note is never counted as one of the publisher's own.
ORIGIN = "handed_in"
_HOST = re.compile(r"https://[a-f0-9]{32}(?:\.(?:eu|us))?\.r2\.cloudflarestorage\.com/")
_PARTS = ("Q1", "H1", "9M", "")


class CantTake(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class _NoOtherPlace(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None


def fetch(link: str) -> bytes:
    """What the link holds. Nothing here prints the link: GitHub's record of a run is public."""
    if _HOST.match(link) is None:
        raise CantTake("file_not_ready")
    opener = urllib.request.build_opener(_NoOtherPlace, urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    try:
        with opener.open(link, timeout=60) as answer:
            return answer.read(MOST_BYTES + 1)
    except Exception as error:
        logger.warning("The handed-in report could not be fetched: %s", type(error).__name__)
        raise CantTake("file_not_ready") from None


# ── What the report says of itself ───────────────────────────────────────────

def cover_of(pages: list[str]) -> Optional[tuple[str, str, str]]:
    """Kind, year and part from the cover, or nothing when it isn't the publisher's."""
    cover = "\n".join(pages[:2])
    kind, year, part = said(cover)
    if "controller of budget" not in " ".join(cover.split()).lower() or kind is None or year is None or part is None:
        return None
    return kind, year, part


_SECTORS = re.compile(r"Table\s+2\.\d+:\s*Sectoral\s+(Development|Recurrent)\s+Estimates", re.I)
_AMOUNTS = re.compile(r"(?<![\d.,])(?P<a>\d[\d,]*\.\d\d)\s+(?P<b>\d[\d,]*\.\d\d)\s+\d+\b")


def national_tables(pages: list[str]) -> dict[str, int]:
    """The two tables the figures come from: how many were found, and in how many the lines make the printed total."""
    found: dict[str, bool] = {}
    for page in pages[:80]:
        for title in _SECTORS.finditer(page):
            rows, total = [], None
            for line in page[title.end():].splitlines():
                if (amounts := _AMOUNTS.search(line)) is None:
                    continue
                pair = [Decimal(amounts[key].replace(",", "")) for key in ("a", "b")]
                if line.strip().lower().startswith("total"):
                    total = pair
                    break
                rows.append(pair)
            if total is None or len(rows) < 8:
                continue  # the list of tables names them too
            # Each line is rounded to hundredths, so their sum may be off by half of one for every line.
            room = Decimal("0.005") * (len(rows) + 1)
            found[title[1].lower()] = all(abs(sum(row[i] for row in rows) - total[i]) <= room for i in (0, 1))
    return {"checked": len(found), "match": sum(found.values())}


def county_tables(counties: list[dict]) -> dict[str, int]:
    """The reader's own comparison of each county's projects with the totals printed in the report."""
    ways = [(county.get("reconciliation") or {}).get("status") for county in counties]
    return {"checked": sum(way in ("agrees", "agrees_with_gaps", "disagrees") for way in ways),
            "match": sum(way in ("agrees", "agrees_with_gaps") for way in ways)}


# ── The file, in place of their site ─────────────────────────────────────────

def _asks_nobody(*_, **__):
    raise RuntimeError("Their site isn't asked while a handed-in report is read")


@contextmanager
def _in_place_of(place: Any, name: str, stand_in: Any) -> Iterator[None]:
    original = getattr(place, name)
    setattr(place, name, stand_in)
    try:
        yield
    finally:
        setattr(place, name, original)


@dataclass
class Taken:
    """The checked bytes, and what reading them showed."""

    source: str
    sha256: str
    report: Report
    body: bytes = field(repr=False)
    tables: Optional[dict[str, int]] = None
    was_read: bool = False

    def what_we_saw(self) -> dict:
        return {"kind": self.report.kind, "year": self.report.year, "part": self.report.part, "tables": self.tables}

    def as_read(self) -> dict:
        return {"url": self.report.address, "sha256": self.sha256, "bytes": len(self.body), "handed_in": True}

    def check(self, session) -> None:
        """Before the source's own reader begins. Raises when this isn't the report it should be."""
        from .domains.stalled_projects.cob_parser import page_texts

        with TemporaryDirectory(prefix="handed-in-") as folder:
            pdf = Path(folder) / "report.pdf"
            pdf.write_bytes(self.body)
            try:
                pages = page_texts(pdf)
            except Exception as error:
                logger.warning("The handed-in report could not be opened: %s", type(error).__name__)
                raise CantTake("file_broken") from None
        if cover_of(pages) != (self.report.kind, self.report.year, self.report.part):
            raise CantTake("wrong_report")
        if self.source == "national_budget":
            self.tables = national_tables(pages)
            if self.tables["match"] < self.tables["checked"]:
                raise CantTake("tables_differ")
        if self.source == "stalled_projects" and self._is_older(session):
            raise CantTake("older_report")

    def _is_older(self, session) -> bool:
        """This source holds one report at a time, so an older one would take the place of a newer one."""
        from .domains.stalled_projects.writer import published_edition

        held = published_edition(session) or {}
        parts = {"annual": "", "first_quarter": "Q1", "first_half": "H1", "first_nine_months": "9M"}
        year = str(held.get("fiscal_year") or "").removeprefix("FY")
        if not re.fullmatch(r"\d{4}/\d\d", year) or held.get("period") not in parts:
            return False
        return (self.report.year, _PARTS.index(self.report.part)) < (year, _PARTS.index(parts[held["period"]]))

    def _note(self, sidecar: dict) -> None:
        """The reader took a download from its folder. Was it this one?"""
        if sidecar.get("sha256") == self.sha256 and sidecar.get("restored_from") == ORIGIN:
            self.was_read = True

    @contextmanager
    def in_place_of_their_site(self, settings) -> Iterator[Any]:
        """Settings with a folder of downloads that holds only this file, and nobody to ask for another."""
        from . import cob_cbirr, saved_reports
        from .domains.national_budget import fetcher as national
        from .domains.stalled_projects import writer as stalled
        from .http_client import SeedingHttpClient
        from .pdf_download import _cache_paths

        address = self.report.address
        real_write = stalled.write

        def write(counties, *given, **more):
            self.tables = county_tables(counties)
            return real_write(counties, *given, **more)

        with TemporaryDirectory(prefix="handed-in-") as folder, ExitStack() as stack:
            cache = Path(folder)
            (cache / "pdfs").mkdir()
            pdf, sidecar = _cache_paths(cache / "pdfs", address)
            pdf.write_bytes(self.body)
            sidecar.write_text(json.dumps({"url": address, "created_at": time.time(), "bytes": len(self.body),
                                           "sha256": self.sha256, "fingerprint": None, "restored_from": ORIGIN}), encoding="utf-8")
            page = f'<a href="{address}">report</a>'
            for reader in (cob_cbirr, national):
                stack.enter_context(_in_place_of(reader, "read_list_page", lambda *_, **__: page))
            for way_out in ("get", "head", "download_to_file"):
                stack.enter_context(_in_place_of(SeedingHttpClient, way_out, _asks_nobody))
            stack.enter_context(_in_place_of(saved_reports, "note", self._note))
            stack.enter_context(_in_place_of(stalled, "write", write))
            yield settings.model_copy(update={"cache_path": cache})

    def reader(self, handler: Callable) -> Callable:
        """The source's own reader, on this file."""
        def run(session, settings, context):
            self.check(session)
            session.rollback()
            with self.in_place_of_their_site(settings) as settings:
                return handler(session=session, settings=settings, context=context)
        return run


def get(sha256: str) -> tuple[Report, bytes]:
    """The file, if it is here, was lent to this run and is still the one the owner saw."""
    from database import SessionLocal

    with SessionLocal() as db:
        file = here(db, sha256)
    if file is None or not file["read_link"]:
        raise CantTake("file_not_ready")
    body = fetch(file["read_link"])
    if len(body) != file["bytes"] or hashlib.sha256(body).hexdigest() != sha256:
        raise CantTake("file_not_ready")
    return report_at(file["address"]), body


def take(source: str, sha256: str) -> Taken:
    """The file for this source, when this source can read it."""
    report, body = get(sha256)
    if not any(use.ready and use.source == source for use in uses_of(report)):
        raise CantTake("file_not_ready")
    return Taken(source, sha256, report, body)
