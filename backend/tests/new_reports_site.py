"""The public budget pages and the admin's new reports on one PostgreSQL of the test's own, with made-up logins.

The reports are this release's own files. Some are taken out of the release, so
they can come in as new ones. Nothing here opens the network.
"""
import copy
from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import insert, select, update
from sqlalchemy.orm import Session

import database
import supabase_auth
from models import AdminAuditLog
from routers import admin_site
from routers.budget_records import router as public_router
from services import budget_records, new_reports, website_pages
from services.report_rows import TABLES, reports
from tests.reported_mistakes_database import OWNER, READER

ADMIN = "/api/v1/admin/new-reports"
PUBLIC = "/api/v1/budget-records"
SECOND_OWNER = "0c000000-0000-4000-8000-000000000003"
ALL_FILES = ("county_2025_26", "county_2024_25", "county_2026_27_first_3_months", "national_2025_26", "national_2024_25",
             "national_2026_27_first_3_months")


class Website:
    """In place of the website. ``answers`` says if it takes the request."""

    def __init__(self):
        self.asked, self.answers, self.during = [], True, None

    def __call__(self, url, body, signature):
        self.asked.append((url, body, signature))
        if self.during:
            self.during()
        pages = list(website_pages.PAGES)
        return (200, {"revalidated": pages, "rejected": []}) if self.answers else (503, {"error": "no"})


def new_row(record, **over):
    """A row as the night leaves it: read, checked and waiting."""
    now = datetime(2027, 1, 2, 3, 0, tzinfo=timezone.utc)
    body = copy.deepcopy(record)
    if record["level"] == "county":
        body["notes"] = []
    return {"id": str(uuid4()), "kind": record["level"], "year": record["year"], "part": record["part"] or "", "state": "ready",
            "url": record["url"], "title": record["title"], "published_on": record["published"], "sha256": record["sha256"],
            "bytes": record["bytes"], "reader": "made-up", "body": body, "checks": [], "notes": [], "confirmed": {},
            "added_by_owner": False, "from_release": False, "seen_at": now, "read_at": now, "changes": 1, **over}


def site(engine, monkeypatch, files=ALL_FILES):
    """A running server with these files in its release, and a table with nothing in it."""
    real = supabase_auth._decode_supabase_jwt
    people = {OWNER, READER, SECOND_OWNER}
    monkeypatch.setattr(database, "audit_session", lambda: Session(engine))
    monkeypatch.setattr(supabase_auth, "_decode_supabase_jwt", lambda token: {"sub": token} if token in people else real(token))
    monkeypatch.setattr(supabase_auth, "_fetch_roles",
                        lambda uid: (f"{uid[:4]}@example.invalid", ["citizen"] if uid == READER else ["admin"]))
    monkeypatch.setenv("REVALIDATE_SECRET", "made-up-key-for-these-tests")
    with engine.begin() as db:
        for table in TABLES:
            db.execute(table.delete())
    with Session(engine) as db:
        before = db.scalar(select(AdminAuditLog.id).order_by(AdminAuditLog.id.desc()).limit(1)) or 0
    release, website = list(files), Website()
    monkeypatch.setattr(website_pages, "post", website)
    monkeypatch.setattr(budget_records, "released", lambda level: [
        budget_records.load(key) for key in release if key.startswith(level)])

    def started():
        """The server starts: nothing is kept in memory."""
        monkeypatch.setattr(budget_records, "_shown", budget_records._Shown(lambda: Session(engine)))
    started()
    app = FastAPI()
    app.include_router(admin_site.router)
    app.include_router(public_router)

    def session():
        with Session(engine) as db:
            yield db
    app.dependency_overrides[database.get_db] = session
    client = TestClient(app, raise_server_exceptions=False)

    def ask(method, path="", who=OWNER, **more):
        return client.request(method, f"{ADMIN}{path}", headers={"Authorization": f"Bearer {who}"} if who else None, **more)

    def add(record, **over):
        row = new_row(record, **over)
        with engine.begin() as db:
            db.execute(insert(reports).values(**row))
        return row["id"]

    def look(report_id, who=OWNER):
        answer = ask("GET", f"/{report_id}", who)
        assert answer.status_code == 200, answer.text
        return answer.json()

    def press(what, report_id, seen=None, who=OWNER):
        return ask("POST", f"/{report_id}/{what}", who, json={"seen": seen or look(report_id, who)["seen"]})

    def rows():
        with Session(engine) as db:
            return {row.id: dict(row._mapping) for row in db.execute(select(reports))}

    def change(report_id, **values):
        with engine.begin() as db:
            db.execute(update(reports).where(reports.c.id == report_id).values(**values))

    def history():
        with Session(engine) as db:
            return [(row.actor_id, row.action, row.target_id, row.payload) for row in
                    db.query(AdminAuditLog).filter(AdminAuditLog.id > before).order_by(AdminAuditLog.id)]

    def public(path):
        answer = client.get(PUBLIC + path)
        return answer.status_code, answer.text
    return SimpleNamespace(app=app, client=client, engine=engine, ask=ask, add=add, look=look, press=press, rows=rows, change=change,
                           history=history, public=public, website=website, started=started, release=release,
                           monkeypatch=monkeypatch, new_reports=new_reports)


def every_address():
    """Every address of the public budget pages, for every year and part a file of ours has, and one nobody has."""
    counties = sorted(budget_records.load("county_2025_26")["tables"]["budget"]["rows"])
    asked = ["/periods"]
    for year in ("2023-24", "2024-25", "2025-26", "2026-27"):
        for part in ("", "&part=first-3-months"):
            when = f"?year={year}{part}"
            asked += [f"/counties{when}", f"/national{when}", *(f"/counties/{slug}{when}" for slug in (*counties, "atlantis"))]
    return asked


def every_answer(server):
    return {path: server.public(path) for path in every_address()}


def those_that_differ(one, other):
    return [path for path in one if one[path] != other[path]]
