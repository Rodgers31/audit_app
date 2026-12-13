"""The private newsletter migration must refuse inherited PostgreSQL grants."""

from pathlib import Path
import subprocess
import sys

from sqlalchemy import create_engine, text

from batch11_native_sources_fixture.owned_postgres import command_environment, postgres


BACKEND = Path(__file__).resolve().parents[1]
COUNTY_HEAD = "f1077e000002"
NEWSLETTER_HEAD = "a62e12020001"
TABLE = "auditgava_private.newsletter_consent_requests"


def test_newsletter_migration_refuses_inherited_maintain(tmp_path):
    with postgres(tmp_path / "resources") as url:
        engine = create_engine(url)
        try:
            _check_newsletter_privilege_guard(engine, url)
        finally:
            engine.dispose()


def _check_newsletter_privilege_guard(engine, url):
    def migrate(direction, revision):
        return subprocess.run(
            [sys.executable, "-m", "alembic", direction, revision],
            cwd=BACKEND,
            env=command_environment(url),
            capture_output=True,
            text=True,
            timeout=90,
        )

    result = migrate("downgrade", COUNTY_HEAD)
    assert result.returncode == 0, result.stderr
    with engine.begin() as db:
        if not db.scalar(text("SELECT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated')")):
            db.exec_driver_sql("CREATE ROLE authenticated")
        db.exec_driver_sql("CREATE ROLE newsletter_test_maintenance")
        db.exec_driver_sql("GRANT newsletter_test_maintenance TO authenticated")
        db.exec_driver_sql(
            "ALTER DEFAULT PRIVILEGES IN SCHEMA auditgava_private GRANT MAINTAIN ON TABLES "
            "TO authenticated, newsletter_test_maintenance"
        )

    refused = migrate("upgrade", NEWSLETTER_HEAD)
    assert refused.returncode != 0
    assert "Newsletter receipt privileges are inherited by an API role" in refused.stderr
    with engine.begin() as db:
        assert db.scalar(text("SELECT version_num FROM alembic_version")) == COUNTY_HEAD
        assert db.scalar(text("SELECT to_regclass(:table)"), {"table": TABLE}) is None
        db.exec_driver_sql(
            "ALTER DEFAULT PRIVILEGES IN SCHEMA auditgava_private REVOKE MAINTAIN ON TABLES "
            "FROM newsletter_test_maintenance"
        )

    accepted = migrate("upgrade", NEWSLETTER_HEAD)
    assert accepted.returncode == 0, accepted.stderr
    with engine.connect() as db:
        assert db.scalar(text("SELECT version_num FROM alembic_version")) == NEWSLETTER_HEAD
        assert not db.scalar(
            text("SELECT has_table_privilege('authenticated', :table, 'MAINTAIN')"),
            {"table": TABLE},
        )
