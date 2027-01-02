"""The database step for handed-in reports: the same table as the code, closed to the public roles, up and down."""
from importlib import util

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import Index, MetaData, Table, text
from sqlalchemy.exc import IntegrityError

from services.handed_in_reports import files
from tests.reported_mistakes_database import BACKEND, ROLES, own_database
from tests.test_reported_mistakes_step import written_down

BEFORE, STEP, NAME = "a80e27010001", "a70e27010001", "auditgava_private.admin_handed_in_reports"
ROW = f"""INSERT INTO {NAME} (id, sha256, bytes, address, state, handed_in_by, asked_at, cleared)
          VALUES ('x', repeat('a', 64), 9, 'https://example.invalid/', 'asked', 'inert', now(), false)"""


def test_the_step_makes_the_table_the_code_uses(monkeypatch):
    """Needs no database, so it runs everywhere."""
    path = next((BACKEND / "alembic" / "versions").glob(f"{STEP}_*.py"))
    spec = util.spec_from_file_location("handed_in_step", path)
    step = util.module_from_spec(spec)
    spec.loader.exec_module(step)
    made = MetaData()

    class Paper:
        create_table = staticmethod(lambda name, *columns, schema: Table(name, made, *columns, schema=schema))

        @staticmethod
        def create_index(name, table, columns, *, schema, **more):
            held = made.tables[f"{schema}.{table}"]
            Index(name, *(held.c[column] for column in columns), **more)
    monkeypatch.setattr(step, "op", Paper)
    step.create_tables()
    assert (step.revision, step.down_revision) == (STEP, BEFORE)
    assert written_down(made.tables.values()) == written_down([files])


@pytest.fixture(scope="module")
def rehearsal():
    with own_database() as (engine, migrate):
        result = migrate("upgrade", BEFORE)
        assert result.returncode == 0, result.stderr
        yield engine, migrate


def test_up_down_and_up_again(rehearsal):
    engine, migrate = rehearsal
    for _ in range(2):
        result = migrate("upgrade", STEP)
        assert result.returncode == 0, result.stderr
        with engine.connect() as db:
            context = MigrationContext.configure(db, opts={
                "include_schemas": True, "compare_type": True,
                "include_name": lambda name, kind, parents: (name == "auditgava_private" if kind == "schema"
                                                             else name == files.name if kind == "table" else True)})
            only = MetaData()
            files.to_metadata(only)
            assert compare_metadata(context, only) == []
            assert db.scalar(text("SELECT relrowsecurity FROM pg_class WHERE oid = CAST(:name AS regclass)"), {"name": NAME})
            assert not any(db.scalar(text("SELECT has_table_privilege(:role, :name, 'SELECT,INSERT,UPDATE,DELETE')"),
                                     {"role": role, "name": NAME}) for role in ROLES)
        assert migrate("downgrade", BEFORE).returncode == 0
        with engine.connect() as db:
            assert db.scalar(text("SELECT to_regclass(:name)"), {"name": NAME}) is None
            assert db.scalar(text("SELECT to_regclass('auditgava_private.admin_source_runs')"))


@pytest.mark.parametrize("change", [
    "state = 'here'",                                         # here, and nobody knows since when
    "state = 'gone', gone_at = now()",                        # thrown away by nobody
    "state = 'refused'",                                      # refused without a reason
    "cleared = true",                                         # still on its way, and already deleted
    "read_link = 'x'",                                        # lent before it was checked
    "state = 'loaded'",
])
def test_the_database_itself_refuses_a_broken_row(rehearsal, change):
    engine, migrate = rehearsal
    assert migrate("upgrade", STEP).returncode == 0
    with engine.connect() as db, db.begin() as undo:
        db.execute(text(ROW))
        with pytest.raises(IntegrityError):
            db.execute(text(f"UPDATE {NAME} SET {change}"))
        undo.rollback()


def test_the_same_file_is_here_once(rehearsal):
    engine, migrate = rehearsal
    assert migrate("upgrade", STEP).returncode == 0
    with engine.connect() as db, db.begin() as undo:
        db.execute(text(ROW))
        db.execute(text(ROW.replace("'x'", "'y'")))
        db.execute(text(f"UPDATE {NAME} SET state = 'here', here_at = now() WHERE id = 'x'"))
        with pytest.raises(IntegrityError):
            db.execute(text(f"UPDATE {NAME} SET state = 'here', here_at = now() WHERE id = 'y'"))
        undo.rollback()
