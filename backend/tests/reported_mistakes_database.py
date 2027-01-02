"""A PostgreSQL of this test's own, at the newest database step. Never any server but one on this computer.

Set ``TEST_CORRECTIONS_DATABASE_URL`` or ``DATABASE_URL`` to a local server whose login may create databases.
"""
import os
from pathlib import Path
import subprocess
import sys
from contextlib import contextmanager
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

import database
import supabase_auth
from config.settings import settings
from models import AdminAuditLog
from routers import admin_mistakes, admin_site
from routers.corrections import register_corrections_routes
from services import corrections as store

BACKEND = Path(__file__).resolve().parents[1]
BEFORE, STEP = "a62e12020001", "c9e101010001"
ROLES = ("anon", "authenticated", "service_role")
OWNER, READER = "0a000000-0000-4000-8000-000000000001", "0b000000-0000-4000-8000-000000000002"
WORDS = "The report says something else than your page does."


def local_server():
    for name in ("TEST_CORRECTIONS_DATABASE_URL", "DATABASE_URL"):
        given = os.getenv(name, "")
        if given.startswith("postgresql") and make_url(given).host in {"localhost", "127.0.0.1"}:
            return make_url(given).set(drivername="postgresql+psycopg2")
    return None


@contextmanager
def own_database():
    """An empty database, and ``migrate(direction, revision)`` that runs the real command on it."""
    server = local_server()
    if server is None:
        pytest.skip("no PostgreSQL on this computer")
    whole = create_engine(server, isolation_level="AUTOCOMMIT")
    url = server.set(database=f"corrections_disposable_{uuid4().hex[:12]}")
    with whole.connect() as db:
        for role in ROLES:
            if not db.scalar(text("SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname = :role)"), {"role": role}):
                db.execute(text(f"CREATE ROLE {role}"))
        db.execute(text(f"CREATE DATABASE {url.database}"))
    engine = create_engine(url, hide_parameters=True)
    environment = {"PATH": os.environ["PATH"], "PYTHON_DOTENV_DISABLED": "1", "PYTHONDONTWRITEBYTECODE": "1",
                   "DATABASE_URL": url.render_as_string(hide_password=False)}

    def migrate(direction, revision):
        return subprocess.run([sys.executable, "-m", "alembic", direction, revision], cwd=BACKEND, env=environment,
                              capture_output=True, text=True, timeout=120)
    try:
        yield engine, migrate
    finally:
        engine.dispose()
        with whole.connect() as db:
            db.execute(text(f"DROP DATABASE {url.database} WITH (FORCE)"))
        whole.dispose()


class Mailbox(list):
    """In place of an email server. ``arrives`` is what it answers, or an error it raises."""

    arrives = True

    def __call__(self, to, subject, body):
        self.append((to, subject, body))
        if isinstance(self.arrives, Exception):
            raise self.arrives
        return self.arrives


@pytest.fixture(scope="module")
def newest_database():
    with own_database() as (engine, migrate):
        result = migrate("upgrade", STEP)
        assert result.returncode == 0, result.stderr
        yield engine


@pytest.fixture
def mistakes(newest_database, monkeypatch):
    """The form and the admin on one empty database, switched on, with made-up logins and a mailbox."""
    engine = newest_database
    monkeypatch.setenv("AUDITGAVA_CORRECTIONS_ENABLED", "true")
    monkeypatch.setitem(settings.__dict__, "SECRET_KEY", "made-up-key-for-these-tests")
    monkeypatch.setattr(database, "audit_session", lambda: Session(engine))
    real = supabase_auth._decode_supabase_jwt
    monkeypatch.setattr(supabase_auth, "_decode_supabase_jwt", lambda token: {"sub": token} if token in {OWNER, READER} else real(token))
    monkeypatch.setattr(supabase_auth, "_fetch_roles", lambda uid: (f"{uid[:4]}@example.invalid", ["admin"] if uid == OWNER else ["citizen"]))
    with engine.begin() as db:
        for table in (*reversed(store.TABLES[:2]), store.rate_buckets):
            db.execute(table.delete())
        # The history can't be emptied, here either. A test sees only what was written since it began.
        before = db.scalar(text("SELECT coalesce(max(id), 0) FROM admin_audit_log"))
    app, box = FastAPI(), Mailbox()
    app.include_router(admin_site.router)
    register_corrections_routes(app)

    def session():
        with Session(engine) as db:
            yield db

    app.dependency_overrides[database.get_db] = session
    app.dependency_overrides[admin_mistakes.mail_sender] = lambda: box
    app.dependency_overrides[admin_mistakes.email_ready] = lambda: True
    client = TestClient(app, raise_server_exceptions=False)

    def ask(method, path="", who=OWNER, **more):
        return client.request(method, f"/api/v1/admin/mistakes{path}", headers={"Authorization": f"Bearer {who}"} if who else None, **more)

    def report(key=None, **said):
        said = {"page": "/debt", "kind": "error", "message": WORDS, **said}
        return client.post("/api/v1/corrections/submissions", headers={"Idempotency-Key": key or uuid4().hex * 2},
                           json={name: value for name, value in said.items() if value is not None})

    def reported(**said):
        answer = report(**said)
        assert answer.status_code == 201, answer.text
        return answer.json()["receiptId"]

    def history():
        with Session(engine) as db:
            return [(row.action, row.target_id, row.payload) for row in
                    db.query(AdminAuditLog).filter(AdminAuditLog.id > before).order_by(AdminAuditLog.id)]
    return SimpleNamespace(app=app, client=client, engine=engine, box=box, ask=ask, report=report, reported=reported, history=history,
                           public=lambda: client.get("/api/v1/corrections/log").json())
