"""The database step for new reports: the same tables as the code, closed to the public roles, up and down."""
from importlib import util

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import Index, MetaData, Table, text
from sqlalchemy.exc import IntegrityError

from services.report_rows import TABLES, looks, reports
from tests.reported_mistakes_database import BACKEND, ROLES, own_database
from tests.test_reported_mistakes_step import written_down

BEFORE, STEP = "a70e27010001", "b11e27020001"
NAMES = [f"auditgava_private.{table.name}" for table in TABLES]
ROW = f"""INSERT INTO {NAMES[0]} (id, kind, year, part, state, url, title, sha256, read_at, body, added_by_owner, from_release, seen_at, changes)
          VALUES ('x', 'county', '2026/27', 'first-6-months', 'ready', 'https://example.invalid/', 'Made up', repeat('a', 64), now(), '{{}}',
                  false, false, now(), 1)"""


def test_the_step_makes_the_tables_the_code_uses(monkeypatch):
    """Needs no database, so it runs everywhere."""
    path = next((BACKEND / "alembic" / "versions").glob(f"{STEP}_*.py"))
    spec = util.spec_from_file_location("new_reports_step", path)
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
    assert written_down(made.tables.values()) == written_down([reports, looks])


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
                                                             else name in (reports.name, looks.name) if kind == "table" else True)})
            only = MetaData()
            for table in TABLES:
                table.to_metadata(only)
            assert compare_metadata(context, only) == []
            for name in NAMES:
                assert db.scalar(text("SELECT relrowsecurity FROM pg_class WHERE oid = CAST(:name AS regclass)"), {"name": name})
                assert not any(db.scalar(text("SELECT has_table_privilege(:role, :name, 'SELECT,INSERT,UPDATE,DELETE')"),
                                         {"role": role, "name": name}) for role in ROLES)
            # Nobody has looked yet, and a week without a look counts from this day.
            assert db.execute(text(f"SELECT kind, came, looked_at FROM {NAMES[1]} ORDER BY kind")).all() == [
                ("county", "not_yet", None), ("national", "not_yet", None)]
        assert migrate("downgrade", BEFORE).returncode == 0
        with engine.connect() as db:
            assert [db.scalar(text("SELECT to_regclass(:name)"), {"name": name}) for name in NAMES] == [None, None]
            assert db.scalar(text("SELECT to_regclass('auditgava_private.admin_handed_in_reports')"))


def test_down_is_refused_while_it_holds_a_report(rehearsal):
    engine, migrate = rehearsal
    assert migrate("upgrade", STEP).returncode == 0
    with engine.begin() as db:
        db.execute(text(ROW))
    refused = migrate("downgrade", BEFORE)
    assert refused.returncode != 0 and "Reports have been read" in refused.stderr
    with engine.begin() as db:
        assert db.scalar(text("SELECT version_num FROM alembic_version")) == STEP
        assert db.scalar(text(f"SELECT count(*) FROM {NAMES[0]}")) == 1
        db.execute(text(f"DELETE FROM {NAMES[0]}"))


@pytest.mark.parametrize("change", [
    "state = 'up'",                                           # up, and nobody knows who or when
    "state = 'up', put_up_at = now(), put_up_by = 'x', put_back_at = now()",   # up and put back
    "state = 'out'",                                          # not here yet, with its file
    "sha256 = NULL",                                          # read, and nobody knows which file
    "body = NULL",                                            # waiting, with nothing in it
    "read_at = NULL",
    "state = 'gone'", "kind = 'debt'", "part = 'first-5-months'",
])
def test_the_database_itself_refuses_a_broken_row(rehearsal, change):
    engine, migrate = rehearsal
    assert migrate("upgrade", STEP).returncode == 0
    with engine.connect() as db, db.begin() as undo:
        db.execute(text(ROW))
        with pytest.raises(IntegrityError):
            db.execute(text(f"UPDATE {NAMES[0]} SET {change}"))
        undo.rollback()


def test_readers_never_get_two_reports_for_the_same_months_and_a_file_is_here_once(rehearsal):
    engine, migrate = rehearsal
    assert migrate("upgrade", STEP).returncode == 0
    up = f"UPDATE {NAMES[0]} SET state = 'up', put_up_at = now(), put_up_by = 'x' WHERE id = "
    with engine.connect() as db, db.begin() as undo:
        db.execute(text(ROW))
        with pytest.raises(IntegrityError), db.begin_nested():
            db.execute(text(ROW.replace("'x'", "'y'")))
        db.execute(text(ROW.replace("'x'", "'y'").replace("repeat('a', 64)", "repeat('b', 64)")))
        db.execute(text(up + "'x'"))
        with pytest.raises(IntegrityError):
            db.execute(text(up + "'y'"))
        undo.rollback()
