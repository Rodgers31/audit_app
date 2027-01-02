"""Add the reports the owner hands in when a publisher's site keeps us out."""

from alembic import op
import sqlalchemy as sa

revision = "a70e27010001"
down_revision = "a80e27010001"
branch_labels = None
depends_on = None

SCHEMA, FILES = "auditgava_private", "admin_handed_in_reports"


def create_tables():
    op.create_table(
        FILES,
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("bytes", sa.BigInteger(), nullable=False),
        sa.Column("address", sa.Text(), nullable=False),
        sa.Column("state", sa.String(8), nullable=False),
        sa.Column("reason", sa.String(40)),
        sa.Column("handed_in_by", sa.String(64), nullable=False),
        sa.Column("asked_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("here_at", sa.DateTime(timezone=True)),
        sa.Column("gone_by", sa.String(64)),
        sa.Column("gone_at", sa.DateTime(timezone=True)),
        sa.Column("cleared", sa.Boolean(), nullable=False),
        sa.Column("read_link", sa.Text()),
        sa.CheckConstraint("state IN ('asked', 'here', 'refused', 'late', 'gone')", name="admin_handed_in_reports_state"),
        sa.CheckConstraint("(state = 'here') = (here_at IS NOT NULL AND gone_at IS NULL)", name="admin_handed_in_reports_here"),
        sa.CheckConstraint("(state = 'gone') = (gone_at IS NOT NULL AND gone_by IS NOT NULL)", name="admin_handed_in_reports_gone"),
        sa.CheckConstraint("(state = 'refused') = (reason IS NOT NULL)", name="admin_handed_in_reports_refused"),
        sa.CheckConstraint("state NOT IN ('asked', 'here') OR NOT cleared", name="admin_handed_in_reports_cleared"),
        sa.CheckConstraint("read_link IS NULL OR state = 'here'", name="admin_handed_in_reports_lent"),
        schema=SCHEMA,
    )
    op.create_index("uq_admin_handed_in_reports_here", FILES, ["sha256"], unique=True, schema=SCHEMA,
                    postgresql_where=sa.text("state = 'here'"))


def upgrade():
    db = op.get_bind()
    if db.dialect.name != "postgresql":
        raise RuntimeError("The handed-in reports require PostgreSQL")
    op.execute("SET LOCAL lock_timeout = '2s'")
    op.execute("SET LOCAL statement_timeout = '30s'")
    create_tables()

    # Only the server's own login may use it. Hosted roles can inherit default grants.
    everything = "SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER"
    if int(db.scalar(sa.text("SHOW server_version_num"))) >= 170000:
        everything += ",MAINTAIN"
    op.execute(f"ALTER TABLE {SCHEMA}.{FILES} ENABLE ROW LEVEL SECURITY")
    op.execute(f"REVOKE ALL ON {SCHEMA}.{FILES} FROM PUBLIC")
    for role in ("anon", "authenticated", "service_role"):
        if not db.scalar(sa.text("SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname = :role)"), {"role": role}):
            continue
        op.execute(f"REVOKE ALL ON {SCHEMA}.{FILES} FROM {role}")
        if db.scalar(sa.text("""
            SELECT has_table_privilege(:role, :table, :everything)
                OR has_any_column_privilege(:role, :table, 'SELECT,INSERT,UPDATE,REFERENCES')
        """), {"role": role, "table": f"{SCHEMA}.{FILES}", "everything": everything}):
            raise RuntimeError("The handed-in reports are open to an API role through another one")


def downgrade():
    db = op.get_bind()
    if db.scalar(sa.text("SHOW transaction_isolation")) != "read committed":
        raise RuntimeError("The handed-in reports downgrade requires READ COMMITTED")
    op.execute("SET LOCAL lock_timeout = '2s'")
    op.execute("SET LOCAL statement_timeout = '30s'")
    op.execute(f"LOCK TABLE {SCHEMA}.{FILES} IN ACCESS EXCLUSIVE MODE")
    if db.scalar(sa.text(f"SELECT EXISTS(SELECT 1 FROM {SCHEMA}.{FILES})")):
        raise RuntimeError("Reports have been handed in; retain their records before downgrading")
    op.drop_table(FILES, schema=SCHEMA)
