"""The database step for reported mistakes: the same tables as the code, closed to the public roles, up and down."""
from importlib import util
from uuid import uuid4

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import Index, MetaData, Table, text
from sqlalchemy.dialects import postgresql
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateIndex, CreateTable

from services import corrections
from tests.reported_mistakes_database import BACKEND, BEFORE, ROLES, STEP, own_database

NAMES = [table.name for table in corrections.TABLES]
REPORT = """INSERT INTO auditgava_private.corrections (id, request_key, request_digest, page, kind, message, received_at, revision)
            VALUES (:id, repeat('d', 64), repeat('e', 64), '/debt', 'error', 'Made-up words', now(), 1)"""


def written_down(tables):
    """Each table and index as PostgreSQL would be told to make it, in an order that doesn't matter."""
    dialect = postgresql.dialect()
    statements = []
    for table in tables:
        lines = [line.strip().rstrip(",") for line in str(CreateTable(table).compile(dialect=dialect)).splitlines() if line.strip()]
        statements.append((table.fullname, sorted(lines)))
        statements += [(index.name, str(CreateIndex(index).compile(dialect=dialect))) for index in table.indexes]
    return sorted(statements)


def test_the_step_makes_the_tables_the_code_uses(monkeypatch):
    """Needs no database, so it runs everywhere."""
    path = next((BACKEND / "alembic" / "versions").glob(f"{STEP}_*.py"))
    spec = util.spec_from_file_location("reported_mistakes_step", path)
    step = util.module_from_spec(spec)
    spec.loader.exec_module(step)
    made = MetaData()

    class Paper:
        @staticmethod
        def create_table(name, *columns, schema):
            Table(name, made, *columns, schema=schema)

        @staticmethod
        def create_index(name, table, columns, *, schema, **more):
            held = made.tables[f"{schema}.{table}"]
            Index(name, *(held.c[column] for column in columns), **more)

    monkeypatch.setattr(step, "op", Paper)
    step.create_tables()
    assert list(step.TABLES) == NAMES and (step.revision, step.down_revision) == (STEP, BEFORE)
    assert written_down(made.tables.values()) == written_down(corrections.TABLES)


@pytest.fixture(scope="module")
def rehearsal():
    with own_database() as (engine, migrate):
        result = migrate("upgrade", BEFORE)
        assert result.returncode == 0, result.stderr
        yield engine, migrate


def there(engine):
    with engine.connect() as db:
        return [name for name in NAMES if db.scalar(text("SELECT to_regclass(:name)"), {"name": f"auditgava_private.{name}"})]


def test_up_down_and_up_again(rehearsal):
    engine, migrate = rehearsal
    with Session(engine) as db:
        assert there(engine) == [] and not corrections.tables_ready(db)
    for _ in range(2):
        result = migrate("upgrade", STEP)
        assert result.returncode == 0, result.stderr
        with engine.connect() as db:
            assert there(engine) == NAMES
            context = MigrationContext.configure(db, opts={
                "include_schemas": True, "compare_type": True,
                "include_name": lambda name, kind, parents: (name == "auditgava_private" if kind == "schema"
                                                             else name in NAMES if kind == "table" else True)})
            assert compare_metadata(context, corrections.metadata) == []
            closed = db.execute(text("SELECT relname, relrowsecurity FROM pg_class WHERE relname = ANY(:names)"), {"names": NAMES})
            assert dict(closed.all()) == dict.fromkeys(NAMES, True)
            everything = "SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER"
            assert not any(db.scalar(text("SELECT has_table_privilege(:role, :name, :all)"),
                                     {"role": role, "name": f"auditgava_private.{name}", "all": everything})
                           for role in ROLES for name in NAMES)
        with Session(engine) as db:
            assert corrections.tables_ready(db)
        result = migrate("downgrade", BEFORE)
        assert result.returncode == 0, result.stderr
        assert there(engine) == []
    with engine.connect() as db:
        assert db.scalar(text("SELECT to_regclass('auditgava_private.newsletter_consent_requests')"))


def test_it_refuses_a_role_that_inherits_its_way_in(rehearsal):
    engine, migrate = rehearsal
    helper = f"mistakes_helper_{uuid4().hex[:8]}"
    with engine.begin() as db:
        db.execute(text(f"CREATE ROLE {helper}"))
        db.execute(text(f"GRANT {helper} TO anon"))
        db.execute(text(f"ALTER DEFAULT PRIVILEGES IN SCHEMA auditgava_private GRANT SELECT ON TABLES TO anon, {helper}"))
    try:
        refused = migrate("upgrade", STEP)
        assert refused.returncode != 0 and "open to an API role" in refused.stderr and there(engine) == []
    finally:
        with engine.begin() as db:
            db.execute(text(f"DROP OWNED BY {helper}"))
            db.execute(text(f"ALTER DEFAULT PRIVILEGES IN SCHEMA auditgava_private REVOKE SELECT ON TABLES FROM anon"))
            db.execute(text(f"DROP ROLE {helper}"))


def test_going_down_keeps_what_readers_wrote(rehearsal):
    engine, migrate = rehearsal
    assert migrate("upgrade", STEP).returncode == 0
    with engine.begin() as db:
        db.execute(text(REPORT), {"id": str(uuid4())})
    refused = migrate("downgrade", BEFORE)
    assert refused.returncode != 0 and "Readers have reported mistakes" in refused.stderr and there(engine) == NAMES
    with engine.begin() as db:
        db.execute(text("DELETE FROM auditgava_private.corrections"))
    assert migrate("downgrade", BEFORE).returncode == 0


@pytest.mark.parametrize("change", [
    "kind = 'reply'",                                        # a reply that says no office
    "verdict = 'maybe'",
    "done_at = now()",                                       # done, with nobody's decision
    "published_at = now(), public_summary = 'Words'",        # on the site before it is done
    "verdict = 'we_right', done_by = 'x', done_at = now(), published_at = now(), public_summary = 'Words'",
    "redacted_at = now()",                                   # marked as deleted with the words still there
])
def test_the_database_itself_refuses_a_broken_row(rehearsal, change):
    engine, migrate = rehearsal
    assert migrate("upgrade", STEP).returncode == 0
    with engine.connect() as db, db.begin() as undo:
        db.execute(text(REPORT), {"id": str(uuid4())})
        with pytest.raises(IntegrityError):
            db.execute(text(f"UPDATE auditgava_private.corrections SET {change}"))
        undo.rollback()
