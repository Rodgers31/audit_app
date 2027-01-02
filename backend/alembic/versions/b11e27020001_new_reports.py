"""Keep each report we read, whole and private, until the owner puts it on the site."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "b11e27020001"
down_revision = "a70e27010001"
branch_labels = None
depends_on = None

SCHEMA, REPORTS, LOOKS = "auditgava_private", "admin_new_reports", "admin_new_report_looks"


def create_tables():
    op.create_table(
        REPORTS,
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("kind", sa.String(8), nullable=False),
        sa.Column("year", sa.String(7), nullable=False),
        sa.Column("part", sa.String(16), nullable=False),
        sa.Column("state", sa.String(10), nullable=False),
        sa.Column("url", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("published_on", sa.String(10)),
        sa.Column("sha256", sa.String(64)),
        sa.Column("bytes", sa.BigInteger()),
        sa.Column("reader", sa.String(16)),
        sa.Column("body", postgresql.JSONB(none_as_null=True)),
        sa.Column("checks", postgresql.JSONB(none_as_null=True)),
        sa.Column("notes", postgresql.JSONB(none_as_null=True)),
        sa.Column("confirmed", postgresql.JSONB(none_as_null=True)),
        sa.Column("added_by_owner", sa.Boolean(), nullable=False),
        sa.Column("from_release", sa.Boolean(), nullable=False),
        sa.Column("theirs_seen_at", sa.DateTime(timezone=True)),
        sa.Column("differs_from", sa.String(36)),
        sa.Column("seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True)),
        sa.Column("put_up_at", sa.DateTime(timezone=True)),
        sa.Column("put_up_by", sa.String(64)),
        sa.Column("put_up_seen", sa.String(64)),
        sa.Column("took_the_place_of", sa.String(36)),
        sa.Column("put_back_at", sa.DateTime(timezone=True)),
        sa.Column("pages_refreshed_at", sa.DateTime(timezone=True)),
        sa.Column("changes", sa.Integer(), nullable=False),
        sa.CheckConstraint("kind IN ('county', 'national')", name="admin_new_reports_kind"),
        sa.CheckConstraint("part IN ('first-3-months', 'first-6-months', 'first-9-months', '')", name="admin_new_reports_part"),
        sa.CheckConstraint("state IN ('out', 'ready', 'unreadable', 'up', 'replaced')", name="admin_new_reports_state"),
        sa.CheckConstraint("(state = 'out') = (sha256 IS NULL)", name="admin_new_reports_file"),
        sa.CheckConstraint("(state = 'out') = (read_at IS NULL)", name="admin_new_reports_read"),
        sa.CheckConstraint("state NOT IN ('ready', 'up', 'replaced') OR body IS NOT NULL", name="admin_new_reports_body"),
        sa.CheckConstraint("state <> 'up' OR (put_up_at IS NOT NULL AND put_up_by IS NOT NULL AND put_back_at IS NULL)",
                           name="admin_new_reports_up"),
        schema=SCHEMA,
    )
    op.create_index("uq_admin_new_reports_up", REPORTS, ["kind", "year", "part"], unique=True, schema=SCHEMA,
                    postgresql_where=sa.text("state = 'up'"))
    op.create_index("uq_admin_new_reports_file", REPORTS, ["sha256"], unique=True, schema=SCHEMA,
                    postgresql_where=sa.text("NOT from_release"))
    op.create_table(
        LOOKS,
        sa.Column("kind", sa.String(8), primary_key=True),
        sa.Column("tried_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("looked_at", sa.DateTime(timezone=True)),
        sa.Column("came", sa.String(16), nullable=False),
        sa.Column("known", postgresql.JSONB(), nullable=False),
        sa.CheckConstraint("kind IN ('county', 'national')", name="admin_new_report_looks_kind"),
        schema=SCHEMA,
    )


def upgrade():
    db = op.get_bind()
    if db.dialect.name != "postgresql":
        raise RuntimeError("The new reports require PostgreSQL")
    op.execute("SET LOCAL lock_timeout = '2s'")
    op.execute("SET LOCAL statement_timeout = '30s'")
    create_tables()
    # So "nobody has looked for a week" counts from today, and not only from a first look.
    for kind in ("county", "national"):
        db.execute(sa.text(f"INSERT INTO {SCHEMA}.{LOOKS} (kind, tried_at, came, known) VALUES (:kind, now(), 'not_yet', '{{}}')"),
                   {"kind": kind})

    # Only the server's own login may use them. Hosted roles can inherit default grants.
    everything = "SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER"
    if int(db.scalar(sa.text("SHOW server_version_num"))) >= 170000:
        everything += ",MAINTAIN"
    for table in (REPORTS, LOOKS):
        op.execute(f"ALTER TABLE {SCHEMA}.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"REVOKE ALL ON {SCHEMA}.{table} FROM PUBLIC")
        for role in ("anon", "authenticated", "service_role"):
            if not db.scalar(sa.text("SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname = :role)"), {"role": role}):
                continue
            op.execute(f"REVOKE ALL ON {SCHEMA}.{table} FROM {role}")
            if db.scalar(sa.text("""
                SELECT has_table_privilege(:role, :table, :everything)
                    OR has_any_column_privilege(:role, :table, 'SELECT,INSERT,UPDATE,REFERENCES')
            """), {"role": role, "table": f"{SCHEMA}.{table}", "everything": everything}):
                raise RuntimeError("The new reports are open to an API role through another one")


def downgrade():
    db = op.get_bind()
    if db.scalar(sa.text("SHOW transaction_isolation")) != "read committed":
        raise RuntimeError("The new reports downgrade requires READ COMMITTED")
    op.execute("SET LOCAL lock_timeout = '2s'")
    op.execute("SET LOCAL statement_timeout = '30s'")
    op.execute(f"LOCK TABLE {SCHEMA}.{REPORTS}, {SCHEMA}.{LOOKS} IN ACCESS EXCLUSIVE MODE")
    if db.scalar(sa.text(f"SELECT EXISTS(SELECT 1 FROM {SCHEMA}.{REPORTS})")):
        raise RuntimeError("Reports have been read; retain them before downgrading")
    op.drop_table(LOOKS, schema=SCHEMA)
    op.drop_table(REPORTS, schema=SCHEMA)
