"""Add the admin's runs, the figures each one replaced, and which sources the night reads."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "a80e27010001"
down_revision = "a62e12020001"
branch_labels = None
depends_on = None

SCHEMA = "auditgava_private"
RUNS, ROWS, SWITCHES = "admin_source_runs", "admin_source_run_rows", "admin_source_switches"


def upgrade():
    db = op.get_bind()
    if db.dialect.name != "postgresql":
        raise RuntimeError("The admin's source runs require PostgreSQL")
    op.execute("SET LOCAL lock_timeout = '2s'")
    op.execute("SET LOCAL statement_timeout = '30s'")
    op.execute(sa.schema.CreateSchema(SCHEMA, if_not_exists=True))
    op.create_table(
        RUNS,
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("source", sa.String(40), nullable=False),
        sa.Column("kind", sa.String(8), nullable=False),
        sa.Column("of_run", sa.String(36)),
        sa.Column("file_sha256", sa.String(64)),
        sa.Column("asked_by", sa.String(64), nullable=False),
        sa.Column("asked_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("release_sha", sa.String(40), nullable=False),
        sa.Column("github_run_id", sa.BigInteger()),
        sa.Column("state", sa.String(12), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True)),
        sa.Column("finished_at", sa.DateTime(timezone=True)),
        sa.Column("over_at", sa.DateTime(timezone=True)),
        sa.Column("reason", JSONB(none_as_null=True)),
        sa.Column("job_id", sa.Integer()),
        sa.Column("changes_sha256", sa.String(64)),
        sa.Column("result", JSONB(none_as_null=True)),
        sa.Column("kept", JSONB(none_as_null=True)),
        sa.Column("pages_refreshed", sa.Boolean()),
        sa.CheckConstraint("kind IN ('try', 'load', 'put_back')", name="admin_source_runs_kind"),
        sa.CheckConstraint("state IN ('asked', 'started', 'finished', 'failed', 'not_started')",
                           name="admin_source_runs_state"),
        sa.CheckConstraint("kind = 'try' OR of_run IS NOT NULL OR (kind = 'load' AND source = 'all')",
                           name="admin_source_runs_follows_another"),
        sa.CheckConstraint("state <> 'not_started' OR over_at IS NOT NULL", name="admin_source_runs_given_up"),
        schema=SCHEMA,
    )
    op.create_index("uq_admin_source_runs_open", RUNS, [sa.text("(over_at IS NULL)")], unique=True, schema=SCHEMA,
                    postgresql_where=sa.text("over_at IS NULL"))
    op.create_index("ix_admin_source_runs_source", RUNS, ["source", "asked_at"], schema=SCHEMA)
    op.create_table(
        ROWS,
        sa.Column("run_id", sa.String(36), sa.ForeignKey(f"{SCHEMA}.{RUNS}.id"), primary_key=True),
        sa.Column("table_name", sa.String(63), primary_key=True),
        sa.Column("row_id", sa.BigInteger(), primary_key=True, autoincrement=False),
        sa.Column("was", JSONB(none_as_null=True)),
        sa.Column("became", JSONB(none_as_null=True)),
        schema=SCHEMA,
    )
    op.create_table(
        SWITCHES,
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("source", sa.String(40), nullable=False),
        sa.Column("read_nightly", sa.Boolean(), nullable=False),
        sa.Column("changed_by", sa.String(64), nullable=False),
        sa.Column("changed_at", sa.DateTime(timezone=True), nullable=False),
        schema=SCHEMA,
    )
    op.create_index("ix_admin_source_switches_source", SWITCHES, ["source", "id"], schema=SCHEMA)

    # Only the server's own login may use them. Hosted roles can inherit default grants.
    table_operations = "SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER"
    if int(db.scalar(sa.text("SHOW server_version_num"))) >= 170000:
        table_operations += ",MAINTAIN"
    for table in (RUNS, ROWS, SWITCHES):
        op.execute(f"ALTER TABLE {SCHEMA}.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"REVOKE ALL ON {SCHEMA}.{table} FROM PUBLIC")
    op.execute(f"REVOKE ALL ON SEQUENCE {SCHEMA}.{SWITCHES}_id_seq FROM PUBLIC")
    for role in ("anon", "authenticated", "service_role"):
        if not db.scalar(sa.text("SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname = :role)"), {"role": role}):
            continue
        op.execute(f"REVOKE ALL ON SEQUENCE {SCHEMA}.{SWITCHES}_id_seq FROM {role}")
        for table in (RUNS, ROWS, SWITCHES):
            op.execute(f"REVOKE ALL ON {SCHEMA}.{table} FROM {role}")
            if db.scalar(sa.text("""
                SELECT has_table_privilege(:role, :table, :table_operations)
                    OR has_any_column_privilege(:role, :table, 'SELECT,INSERT,UPDATE,REFERENCES')
            """), {"role": role, "table": f"{SCHEMA}.{table}", "table_operations": table_operations}):
                raise RuntimeError("The admin's source run privileges are inherited by an API role")


def downgrade():
    db = op.get_bind()
    if db.scalar(sa.text("SHOW transaction_isolation")) != "read committed":
        raise RuntimeError("The admin's source runs downgrade requires READ COMMITTED")
    op.execute("SET LOCAL lock_timeout = '2s'")
    op.execute("SET LOCAL statement_timeout = '30s'")
    for table in (RUNS, ROWS, SWITCHES):
        op.execute(f"LOCK TABLE {SCHEMA}.{table} IN ACCESS EXCLUSIVE MODE")
        if db.scalar(sa.text(f"SELECT EXISTS(SELECT 1 FROM {SCHEMA}.{table})")):
            raise RuntimeError("The admin's source runs or switches exist; retain them before downgrading")
    op.drop_table(SWITCHES, schema=SCHEMA)
    op.drop_table(ROWS, schema=SCHEMA)
    op.drop_table(RUNS, schema=SCHEMA)
