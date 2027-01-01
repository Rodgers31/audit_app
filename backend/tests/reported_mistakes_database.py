"""A PostgreSQL of this test's own, at the newest database step. Never any server but one on this computer.

Set ``TEST_CORRECTIONS_DATABASE_URL`` or ``DATABASE_URL`` to a local server whose login may create databases.
"""
import os
from pathlib import Path
import subprocess
import sys
from contextlib import contextmanager
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

BACKEND = Path(__file__).resolve().parents[1]
BEFORE, STEP = "a62e12020001", "c9e101010001"
ROLES = ("anon", "authenticated", "service_role")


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
