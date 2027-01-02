"""The publisher's site as the night finds it, made up. Nothing here opens the network."""
import hashlib
from contextlib import contextmanager
from types import SimpleNamespace

import httpx
from sqlalchemy.orm import Session

from seeding import cob_cbirr, new_reports as night
from seeding.cob_report_reader import Reading
from services import budget_records

SLUGS = {
    ("county", "2025/26", None): "county-governments-budget-implementation-review-report-for-the-financial-year-2025-26",
    ("county", "2024/25", None): "county-governments-budget-implementation-review-report-for-the-fy-2024-25",
    ("county", "2026/27", "first-3-months"): "county-governments-budget-implementation-review-report-first-quarter-of-fy-2026-27",
    ("county", "2026/27", "first-6-months"): "county-governments-budget-implementation-review-report-first-half-of-fy-2026-27",
    ("county", "2023/24", None): "county-governments-budget-implementation-review-report-for-the-fy-2023-24",
    ("county", "2025/26", "first-9-months"): "county-governments-budget-implementation-review-report-first-nine-months-of-fy-2025-26",
    ("national", "2025/26", None): "national-government-budget-implementation-review-report-fy-2025-2026",
    ("national", "2024/25", None): "national-government-budget-implementation-review-report-fy-2024-2025",
    ("national", "2026/27", "first-3-months"): "national-government-budget-implementation-review-report-first-three-months-fy-2026-27"}


def address(months, number):
    return f"https://cob.go.ke/download/{SLUGS[months]}/?wpdmdl={number}"


def as_read(key, **over):
    """What the reader gives for a report that holds these figures."""
    head = ("schema", "key", "publisher", "money_unit", "sha256", "url", "title", "published", "level", "year", "part", "covers_from",
            "covers_to", "bytes")
    body = {name: part for name, part in budget_records.load(key).items() if name not in head}
    return Reading([{"ok": True, "code": "its_report", "page": 1, "detail": {}}], {**body, "page_count": 600, "printed_month": "2027-02", **over})


NOT_READ = Reading([{"ok": False, "code": "tables_add_up", "page": 51, "detail": {"problem": "gap_too_big", "table": "Table 2.2"}}], None)


class Their:
    """Their site: what is on its two lists, and how it answers."""

    def __init__(self):
        self.links, self.files, self.names, self.asked = {"county": [], "national": []}, {}, {}, []
        self.instead = {}          # kind: what comes in place of the list
        self.readings = {}         # the file's bytes: what the reader makes of it
        self.read = []
        self.store = {}

    def has(self, months, number, body, reading, name=None, url=None):
        url = url or address(months, number)
        self.links[months[0]].append(url)
        self.files[url], self.names[url] = body, name or f"report-{number}.pdf"
        self.readings[body] = reading
        return url

    # A client, as the reader of lists uses one.
    def get(self, url, **_):
        self.asked.append(("list", url))
        kind = "national" if "national" in url else "county"
        came = self.instead.get(kind)
        if isinstance(came, Exception):
            raise came
        text = came if came is not None else "<title>Reports - Office of the Controller of Budget</title>" + "".join(
            f"<a href='#' onclick=\"location.href='{link}&#038;refresh=123'\">Download</a>" for link in self.links[kind])
        return httpx.Response(200, text=text, request=httpx.Request("GET", url))

    def head(self, url, **_):
        self.asked.append(("name", url))
        return httpx.Response(200, headers={"content-type": "application/pdf", "content-disposition": self.names[url]},
                              request=httpx.Request("HEAD", url))

    def downloads(self):
        return [url for what, url in self.asked if what == "file"]


def their_site(engine, monkeypatch, tmp_path):
    their = Their()

    @contextmanager
    def site():
        cob_cbirr._FINGERPRINTS.clear()  # each night is a program of its own
        yield their, SimpleNamespace()

    def download(client, url, settings):
        their.asked.append(("file", url))
        body = their.files[url]
        if isinstance(body, Exception):
            raise body
        path = tmp_path / "their.pdf"
        path.write_bytes(body)
        their.store[hashlib.sha256(body).hexdigest()] = body
        return cob_cbirr.CbirrPdf(url=url, path=path, sha256=None, fingerprint=cob_cbirr.server_fingerprint(client, url))

    def read_report(path, **asked):
        their.read.append(asked)
        reading = their.readings[path.read_bytes()]
        if isinstance(reading, Exception):
            raise reading
        return reading
    monkeypatch.setattr(night, "_session", lambda: Session(engine))
    monkeypatch.setattr(night, "_their_site", site)
    monkeypatch.setattr(cob_cbirr, "download_cbirr", download)
    monkeypatch.setattr(night, "read_report", read_report)
    monkeypatch.setattr("services.receipt_store.configured_receipt_store", lambda _settings: SimpleNamespace(read=their.store.__getitem__))
    return their
