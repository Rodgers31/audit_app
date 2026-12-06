"""Exercise #953 against isolated PostgreSQL databases built by the CI job."""

import os
import subprocess
import sys
from contextlib import closing
from pathlib import Path

import psycopg2
import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy.engine import make_url


BROWSER_OPERATIONS = {
    ("authenticated", "profiles"): {"SELECT", "INSERT", "UPDATE"},
    ("authenticated", "watchlist_items"): {"SELECT", "INSERT", "UPDATE", "DELETE"},
    ("authenticated", "data_alerts"): {"SELECT", "UPDATE"},
}

INSPECT_TABLES = """
WITH public_tables AS (
    SELECT c.oid, c.relname::text, c.relrowsecurity
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'f')
),
browser_roles AS (
    SELECT oid, rolname::text
    FROM pg_catalog.pg_roles
    WHERE rolname IN ('anon', 'authenticated')
)
SELECT t.relname, 'rls' AS problem, NULL AS role, NULL AS operation
FROM public_tables AS t
WHERE NOT t.relrowsecurity
UNION ALL
SELECT t.relname, 'privilege', r.rolname, p.operation
FROM public_tables AS t
CROSS JOIN browser_roles AS r
CROSS JOIN unnest(%s::text[]) AS p(operation)
WHERE pg_catalog.has_table_privilege(r.oid, t.oid, p.operation)
   OR CASE WHEN p.operation IN ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES',
                                'SELECT WITH GRANT OPTION', 'INSERT WITH GRANT OPTION',
                                'UPDATE WITH GRANT OPTION', 'REFERENCES WITH GRANT OPTION')
           THEN pg_catalog.has_any_column_privilege(r.oid, t.oid, p.operation)
           ELSE false END
"""


def schema_violations(cursor):
    cursor.execute("SHOW server_version_num")
    operations = ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]
    if int(cursor.fetchone()[0]) >= 170000:
        operations.append("MAINTAIN")
    cursor.execute(INSPECT_TABLES, (operations + [f"{operation} WITH GRANT OPTION"
                                                  for operation in operations],))
    return [
        (table, problem, role, operation)
        for table, problem, role, operation in cursor
        if problem == "rls" or operation not in BROWSER_OPERATIONS.get((role, table), set())
    ]


def fixture_url():
    raw = os.environ.get("PUBLIC_SCHEMA_MIGRATION_TEST_URL")
    if not raw:
        pytest.skip("Requires the dedicated disposable schema migration databases")
    url = make_url(raw)
    if (
        url.drivername != "postgresql"
        or url.host != "127.0.0.1"
        or url.port != 55497
        or url.database != "auditgava_schema_fresh"
        or not url.username
        or url.query
    ):
        raise ValueError("Use the dedicated loopback schema migration database")
    return url


def connect_fixture(url):
    return psycopg2.connect(
        host="127.0.0.1", hostaddr="127.0.0.1", port=55497,
        dbname=url.database, user=url.username, password=url.password or "",
        passfile="/nonexistent-schema-migration-passfile", connect_timeout=3,
        sslmode="disable", gssencmode="disable", options="-c search_path=pg_catalog",
    )


def assert_protected_schema(cursor, *, allowed_sequence=None):
    assert schema_violations(cursor) == []
    cursor.execute("""
        SELECT r.rolname, c.relname
        FROM pg_roles AS r CROSS JOIN pg_class AS c
        WHERE r.rolname IN ('anon', 'authenticated')
          AND c.relnamespace = 'public'::regnamespace AND c.relkind = 'S'
          AND (has_sequence_privilege(r.oid, c.oid, 'SELECT, UPDATE, USAGE WITH GRANT OPTION')
               OR (has_sequence_privilege(r.oid, c.oid, 'USAGE')
                   AND NOT (r.rolname = 'authenticated' AND c.relname IS NOT DISTINCT FROM %s)))
    """, (allowed_sequence,))
    assert cursor.fetchall() == []


def upgrade_database(url, revision="head"):
    return subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", revision],
        cwd=Path(__file__).resolve().parents[1],
        env={
            "PATH": os.environ["PATH"],
            "PYTHON_DOTENV_DISABLED": "1",
            "DATABASE_URL": url.set(query={"hostaddr": "127.0.0.1"}).render_as_string(hide_password=False),
        },
        capture_output=True,
        text=True,
        timeout=90,
    )


def checkout_migration_head():
    backend = Path(__file__).resolve().parents[1]
    config = Config(str(backend / "alembic.ini"))
    config.set_main_option("script_location", str(backend / "alembic"))
    heads = ScriptDirectory.from_config(config).get_heads()
    assert len(heads) == 1, f"Expected one migration head, found {heads!r}"
    return heads[0]


def test_fresh_replay_protects_public_tables_and_sequences():
    url = fixture_url()
    result = upgrade_database(url)
    assert result.returncode == 0, result.stderr
    with closing(connect_fixture(url)) as connection, connection.cursor() as cursor:
        cursor.execute("SELECT version_num FROM public.alembic_version")
        assert cursor.fetchall() == [(checkout_migration_head(),)]
        assert_protected_schema(cursor)


def test_upgrade_removes_browser_grants_and_preserves_authorized_writes():
    url = fixture_url().set(database="auditgava_schema_upgrade")
    result = upgrade_database(url, "a756b20a0001")
    assert result.returncode == 0, result.stderr
    with closing(connect_fixture(url)) as connection, connection.cursor() as cursor:
        cursor.execute("SELECT current_database(), version_num FROM public.alembic_version")
        assert cursor.fetchall() == [("auditgava_schema_upgrade", "a756b20a0001")]
        cursor.execute("""
            INSERT INTO public.users (email, password_hash)
            VALUES ('rls-one@example.invalid', 'fixture'), ('rls-two@example.invalid', 'fixture');
            INSERT INTO public.debt_instruments (isin, issue_no, instrument_type, face_value, maturity_date)
            VALUES ('952-DEBT', 'fixture', 'bond', 100, '2030-01-01');
            INSERT INTO public.watchlist_items (user_id, item_type, item_id, label)
            SELECT id, 'county', '1', email FROM public.users;
            ALTER TABLE public.watchlist_items ENABLE ROW LEVEL SECURITY;
            CREATE POLICY fixture_own_watchlist ON public.watchlist_items
                TO authenticated USING (user_id::text = current_setting('request.jwt.claim.sub', true))
                WITH CHECK (user_id::text = current_setting('request.jwt.claim.sub', true));
            GRANT SELECT, UPDATE, DELETE ON public.watchlist_items TO authenticated;
            GRANT INSERT (user_id, item_type, item_id, label) ON public.watchlist_items TO authenticated;
            GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
            ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE ON SEQUENCES TO anon, authenticated;
            GRANT SELECT ON public.debt_instruments TO anon;
            GRANT INSERT (isin, issue_no, instrument_type, face_value, maturity_date)
                ON public.debt_instruments TO authenticated;
            GRANT SELECT, INSERT, UPDATE, DELETE ON public.debt_instruments TO service_role;
        """)
        cursor.execute("SELECT relrowsecurity FROM pg_class WHERE oid='public.debt_instruments'::regclass")
        assert cursor.fetchone() == (False,)
        cursor.execute("SELECT has_sequence_privilege('anon', 'public.debt_instruments_id_seq', 'USAGE')")
        assert cursor.fetchone() == (True,)
        cursor.execute("""
            CREATE ROLE schema_guard_inherited_reader;
            GRANT SELECT (isin) ON public.debt_instruments TO schema_guard_inherited_reader;
            GRANT schema_guard_inherited_reader TO authenticated;
        """)
        connection.commit()
        result = upgrade_database(url)
        assert result.returncode != 0
        assert "Unexpected public table boundary for authenticated on debt_instruments (SELECT)" in result.stderr
        cursor.execute("SELECT version_num FROM public.alembic_version")
        assert cursor.fetchall() == [("a756b20a0001",)]
        cursor.execute("SELECT relrowsecurity FROM pg_class WHERE oid='public.debt_instruments'::regclass")
        assert cursor.fetchone() == (False,)
        cursor.execute("SELECT has_column_privilege('authenticated', 'public.debt_instruments', 'isin', 'SELECT')")
        assert cursor.fetchone() == (True,)
        cursor.execute("""
            REVOKE schema_guard_inherited_reader FROM authenticated;
            REVOKE SELECT (isin) ON public.debt_instruments FROM schema_guard_inherited_reader;
            DROP ROLE schema_guard_inherited_reader;
        """)
        connection.commit()

        result = upgrade_database(url)
        assert result.returncode == 0, result.stderr
        cursor.execute(
            "SELECT version_num FROM public.alembic_version"
        )
        assert cursor.fetchall() == [(checkout_migration_head(),)]
        cursor.execute("CREATE SEQUENCE public.schema_migration_later_seq")
        assert_protected_schema(cursor, allowed_sequence="watchlist_items_id_seq")

        cursor.execute("SELECT id FROM public.users WHERE email = 'rls-one@example.invalid'")
        actor, = cursor.fetchone()
        for role in ("anon", "authenticated"):
            cursor.execute(f"SET LOCAL ROLE {role}")
            for statement in (
                "SELECT * FROM public.debt_instruments",
                "UPDATE public.debt_instruments SET face_value = 500",
                "SELECT nextval('public.debt_instruments_id_seq')",
            ):
                cursor.execute("SAVEPOINT guard_refusal")
                with pytest.raises(psycopg2.errors.InsufficientPrivilege):
                    cursor.execute(statement)
                cursor.execute("ROLLBACK TO guard_refusal")
            cursor.execute("RESET ROLE")

        cursor.execute("SELECT set_config('request.jwt.claim.sub', %s, true)", (str(actor),))
        cursor.execute("SET LOCAL ROLE authenticated")
        cursor.execute("SELECT DISTINCT user_id FROM public.watchlist_items")
        assert cursor.fetchall() == [(actor,)]
        cursor.execute("""
            INSERT INTO public.watchlist_items (user_id, item_type, item_id, label)
            VALUES (%s, 'county', '2', 'owned row') RETURNING user_id
        """, (actor,))
        assert cursor.fetchone() == (actor,)
        cursor.execute("RESET ROLE")
        cursor.execute("SET LOCAL ROLE service_role")
        cursor.execute("SELECT face_value FROM public.debt_instruments WHERE isin = '952-DEBT'")
        assert cursor.fetchone() == (100,)
        cursor.execute("""
            INSERT INTO public.debt_instruments (isin, issue_no, instrument_type, face_value, maturity_date)
            VALUES ('952-SERVICE', 'fixture', 'bond', 200, '2030-01-01') RETURNING face_value
        """)
        assert cursor.fetchone() == (200,)
        cursor.execute("RESET ROLE")
        cursor.execute("SELECT count(*) FROM public.debt_instruments")
        assert cursor.fetchone() == (2,)


@pytest.mark.parametrize("port", ["", ":5432"])
def test_schema_guard_refuses_wrong_loopback_port(monkeypatch, port):
    monkeypatch.setenv("PUBLIC_SCHEMA_MIGRATION_TEST_URL", f"postgresql://postgres@127.0.0.1{port}/auditgava_schema_fresh")
    with pytest.raises(ValueError, match="dedicated loopback schema migration database"):
        fixture_url()


def test_schema_guard_pins_libpq_address(monkeypatch):
    monkeypatch.setenv("PUBLIC_SCHEMA_MIGRATION_TEST_URL", "postgresql://postgres@127.0.0.1:55497/auditgava_schema_fresh")
    # A conflicting libpq environment must not supersede the owned fixture address.
    monkeypatch.setenv("PGHOSTADDR", "192.0.2.10")
    monkeypatch.setenv("PGPORT", "5432")

    def check_connection_options(**options):
        assert options["host"] == options["hostaddr"] == "127.0.0.1"
        assert options["port"] == 55497
        assert options["dbname"] == "auditgava_schema_fresh"

    monkeypatch.setattr(psycopg2, "connect", check_connection_options)
    connect_fixture(fixture_url())


def test_schema_guard_detects_disabled_rls_and_inherited_column_privilege():
    with closing(connect_fixture(fixture_url())) as connection, connection.cursor() as cursor:
        cursor.execute("""
            CREATE TABLE public.schema_guard_probe (id integer);
            CREATE ROLE schema_guard_probe_reader;
            GRANT SELECT (id) ON public.schema_guard_probe TO schema_guard_probe_reader;
            GRANT schema_guard_probe_reader TO anon;
        """)
        assert set(schema_violations(cursor)) == {
            ("schema_guard_probe", "rls", None, None),
            ("schema_guard_probe", "privilege", "anon", "SELECT"),
        }
        cursor.execute("""
            ALTER TABLE public.schema_guard_probe ENABLE ROW LEVEL SECURITY;
            REVOKE schema_guard_probe_reader FROM anon;
        """)
        assert schema_violations(cursor) == []
