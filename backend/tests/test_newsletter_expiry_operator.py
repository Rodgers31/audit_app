"""Newsletter expiry transactions and the dormant schedule boundary."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys

import pytest
from sqlalchemy import create_engine, delete, select, text, update
from sqlalchemy.engine import make_url
import yaml

from services.newsletter_receipt_store import requests

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "backend"
ROLE = "w11_fixture"
DATABASE = "w11_expiry"
NOW = datetime.now(timezone.utc)


def test_schedule_attaches_existing_admission_without_passing_secrets_to_setup():
    source = (ROOT / ".github/workflows/newsletter-expiry.yml").read_text()
    workflow = yaml.load(source, Loader=yaml.BaseLoader)
    job = workflow["jobs"]["expire"]
    assert set(workflow["on"]) == {"schedule"}
    assert "github.repository == 'Rodgers31/audit_app'" in job["if"]
    assert "github.ref == 'refs/heads/main'" in job["if"]
    assert "vars.NEWSLETTER_EXPIRY_ENABLED == 'true'" in job["if"]
    assert job["env"]["APPROVED_SHA"] == "${{ vars.INGESTION_WRITE_APPROVED_SHA }}"
    assert job["env"]["AUDIT_GITHUB_DATABASE_TLS"] == "1"
    assert workflow["concurrency"]["cancel-in-progress"] == "false"
    assert workflow["permissions"] == {} and job["permissions"] == {"contents": "read"}
    assert "git cat-file -t" in source and "git rev-parse HEAD" in source
    assert "--prepare-writer-tls" in source
    final = job["steps"][-1]
    assert final["env"] == {"DATABASE_URL": "${{ secrets.DATABASE_URL }}"}
    assert "--apply" in final["run"]
    assert source.count("secrets.") == 1
    assert "SMTP" not in source and "seeding" not in source


def test_schedule_shell_refuses_unpinned_old_or_moved_tags(tmp_path):
    workflow = yaml.load((ROOT / ".github/workflows/newsletter-expiry.yml").read_text(), Loader=yaml.BaseLoader)
    resolve, _, verify, *_ = workflow["jobs"]["expire"]["steps"]

    def git(*args):
        return subprocess.check_output(["git", *args], cwd=tmp_path, text=True).strip()

    def shell(step, approved):
        return subprocess.run(
            ["bash", "-e", "-c", step["run"]], cwd=tmp_path,
            env=os.environ | {"APPROVED_SHA": approved, "GITHUB_OUTPUT": str(tmp_path / "result")},
            capture_output=True, text=True, timeout=5,
        ).returncode

    git("init", "-q")
    git("config", "user.name", "Fixture")
    git("config", "user.email", "fixture@example.com")
    git("commit", "--allow-empty", "-qm", "Older release")
    older = git("rev-parse", "HEAD")
    (tmp_path / "backend/services").mkdir(parents=True)
    (tmp_path / "backend/services/newsletter_receipt_store.py").touch()
    git("add", "backend")
    git("commit", "-qm", "Expiry-capable release")
    approved = git("rev-parse", "HEAD")
    tag = "ingestion-release-" + approved

    assert shell(resolve, "wrong") != 0
    assert shell(resolve, approved) == 0
    assert shell(verify, approved) != 0
    git("tag", tag)
    assert shell(verify, approved) == 0
    git("tag", "-f", tag, older)
    assert shell(verify, approved) != 0
    git("tag", "-f", "-am", "Not a direct tag", tag, approved)
    assert shell(verify, approved) != 0
    git("tag", "-f", "ingestion-release-" + older, older)
    git("checkout", "--quiet", "--detach", older)
    assert shell(verify, older) != 0


@pytest.fixture
def operator_pg():
    dsn = os.environ.get("NEWSLETTER_EXPIRY_TEST_DSN")
    if not dsn:
        pytest.skip("An owned loopback newsletter expiry database is required")
    target = make_url(dsn)
    assert target.host == "127.0.0.1" and target.database == DATABASE and target.username == ROLE
    assert target.password and target.query.get("sslmode") == "verify-full"
    engine = create_engine(target, hide_parameters=True)
    with engine.begin() as connection:
        assert connection.exec_driver_sql("SELECT current_database(), current_user").one() == (DATABASE, ROLE)
        assert connection.connection.driver_connection.info.ssl_in_use
        connection.execute(delete(requests))
    try:
        yield engine, target
    finally:
        with engine.begin() as connection:
            connection.execute(delete(requests))
        engine.dispose()


def record(name, days, *, confirmed=False):
    starts = NOW - timedelta(days=days)
    return dict(
        email=f"{name}@example.com", wording_version="fixture", language="en", wording="Fixture notice",
        privacy_version="fixture", privacy_label="Fixture policy", privacy_path="/privacy/fixture",
        token_digest=sha256(name.encode()).hexdigest(), requested_at=starts,
        expires_at=starts + timedelta(hours=24),
        confirmed_at=starts + timedelta(hours=1) if confirmed else None,
    )


def call_operator(target, *flags, database=DATABASE, role=ROLE):
    env = {k: v for k, v in os.environ.items() if not k.startswith("PG") and k != "GITHUB_ACTIONS"}
    env.pop("AUDIT_GITHUB_DATABASE_TLS", None)
    env.update(DATABASE_URL=target.render_as_string(hide_password=False), PYTHON_DOTENV_DISABLED="1")
    result = subprocess.run(
        [sys.executable, "-m", "scripts.expire_newsletter_confirmations",
         "--expected-database", database, "--expected-role", role, *flags],
        cwd=BACKEND, env=env, capture_output=True, text=True, timeout=12,
    )
    assert not result.stderr
    return result.returncode, json.loads(result.stdout)


def receipt(status, deleted, remaining, *, apply=True):
    return dict(operation="newsletter_expiry", apply=apply, status=status, deleted=deleted, remaining=remaining)


def observed_names(engine):
    with engine.connect() as connection:
        return set(connection.scalars(select(requests.c.email)))


def test_authenticated_readback_and_bounded_idempotent_catchup(operator_pg):
    engine, target = operator_pg
    with engine.begin() as connection:
        connection.execute(requests.insert(), [
            record("first", 40), record("second", 35), record("third", 31),
            record("young", 29), record("confirmed", 50, confirmed=True), record("valid", 0),
        ])
    assert call_operator(target) == (0, receipt("observed", 0, True, apply=False))
    assert len(observed_names(engine)) == 6
    assert call_operator(target, "--apply", "--limit", "2") == (2, receipt("partial", 2, True))
    assert observed_names(engine) == {
        "third@example.com", "young@example.com", "confirmed@example.com", "valid@example.com",
    }
    assert call_operator(target, "--apply", "--limit", "2") == (0, receipt("complete", 1, False))
    assert call_operator(target, "--apply") == (0, receipt("complete", 0, False))
    with engine.connect() as connection:
        assert connection.scalar(select(requests.c.confirmed_at).where(requests.c.email == "confirmed@example.com"))
    assert call_operator(target) == (0, receipt("observed", 0, False, apply=False))


def test_locked_renewal_and_parallel_batches_do_not_lose_requests(operator_pg):
    engine, target = operator_pg
    with engine.begin() as connection:
        connection.execute(requests.insert(), [
            record("renewed", 42), *(record(f"expire-{i}", 35 + i) for i in range(5)),
        ])
    with engine.begin() as renewal:
        renewal.execute(update(requests).where(requests.c.email == "renewed@example.com").values(
            requested_at=NOW, expires_at=NOW + timedelta(hours=24),
            token_digest=sha256(b"renewed-valid-link").hexdigest(),
        ))
        with ThreadPoolExecutor(max_workers=2) as pool:
            runs = list(pool.map(lambda _: call_operator(target, "--apply", "--limit", "2"), range(2)))
        assert runs == [(2, receipt("partial", 2, True))] * 2
    remaining = observed_names(engine)
    assert "renewed@example.com" in remaining and len(remaining) == 2
    assert call_operator(target, "--apply") == (0, receipt("complete", 1, False))
    assert observed_names(engine) == {"renewed@example.com"}


def test_wrong_password_and_database_role_are_refused_without_details(operator_pg):
    engine, target = operator_pg
    with engine.begin() as connection:
        connection.execute(requests.insert(), record("must-stay", 31))
    rejected = 1, receipt("unconfirmed", None, None)
    assert call_operator(target.set(password="wrong-private-fixture"), "--apply") == rejected
    assert call_operator(target, "--apply", role="unexpected") == rejected
    assert call_operator(target, "--apply", database="unexpected") == rejected
    assert observed_names(engine) == {"must-stay@example.com"}


def test_older_schema_returns_a_distinct_unsuccessful_state(operator_pg):
    _, target = operator_pg
    uninstalled = target.set(database="w11_expiry_uninstalled")
    assert call_operator(uninstalled, "--apply", database=uninstalled.database) == (
        1, receipt("not_migrated", 0, None),
    )
