"""The audit review migration refuses inherited grants on the private ledger."""

from contextlib import nullcontext
from types import SimpleNamespace

from alembic import command
from alembic.config import Config
import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from test_b17_opendata_migration import BACKEND, migrated, opendata_url  # noqa: F401


def test_inherited_maintain_refuses_audit_ledger_upgrade(migrated, monkeypatch):
    engine, migrate = migrated
    parent = migrate("upgrade", "b953a11e0001")
    assert parent.returncode == 0, parent.stderr

    # Keep Alembic's CLI logging configuration out of the pytest process.
    config = Config()
    config.set_main_option("script_location", str(BACKEND / "alembic"))
    fixture_url = engine.url.render_as_string(hide_password=False).replace("%", "%%")
    config.set_main_option("sqlalchemy.url", fixture_url)
    with engine.connect() as db:
        if db.dialect.server_version_info < (17,):
            pytest.skip("PostgreSQL 17 introduced MAINTAIN")
        # Keep fixture roles and ACLs inside this uncommitted transaction.
        db.execute(text("""
            DO $fixture$
            BEGIN
                IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'service_role') THEN
                    CREATE ROLE service_role;
                END IF;
            END;
            $fixture$;
            CREATE ROLE audit_review_fixture_maintainer;
            GRANT audit_review_fixture_maintainer TO service_role WITH INHERIT TRUE;
            CREATE SCHEMA auditgava_private;
            ALTER DEFAULT PRIVILEGES IN SCHEMA auditgava_private
                GRANT MAINTAIN ON TABLES TO audit_review_fixture_maintainer;
            CREATE TABLE auditgava_private.audit_review_preservation_fixture (marker text);
            INSERT INTO auditgava_private.audit_review_preservation_fixture VALUES ('prior row');
        """))
        assert not db.scalar(text("""
            SELECT has_schema_privilege('service_role', 'auditgava_private', 'USAGE')
        """))

        assert db.scalar(text("""
            SELECT has_table_privilege(
                'service_role', 'auditgava_private.audit_review_preservation_fixture', 'MAINTAIN'
            )
        """))

        connectable = SimpleNamespace(connect=lambda: nullcontext(db))
        monkeypatch.setattr("sqlalchemy.engine_from_config", lambda *args, **kwargs: connectable)
        with pytest.raises(DBAPIError, match="Browser role inherits access"), db.begin_nested():
            command.upgrade(config, "a939e1206001")

        assert db.scalar(text("SELECT version_num FROM alembic_version")) == "b953a11e0001"
        for name in ("audit_questioned_amount_reviews", "audit_questioned_amount_reviews_id_seq"):
            assert db.scalar(text("SELECT to_regclass(:name)"), {"name": f"auditgava_private.{name}"}) is None
        assert db.scalar(text("SELECT marker FROM auditgava_private.audit_review_preservation_fixture")) == "prior row"
