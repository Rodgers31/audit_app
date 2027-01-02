"""Add the three private tables for mistakes readers report."""

from alembic import op
import sqlalchemy as sa

revision = "c9e101010001"
down_revision = "a62e12020001"
branch_labels = None
depends_on = None

SCHEMA = "auditgava_private"
REPORTS, ANSWERS, LIMITS = "corrections", "correction_answers", "correction_rate_buckets"
TABLES = (REPORTS, ANSWERS, LIMITS)


def create_tables():
    """The same tables as ``services/corrections.py``. A test compares the two."""
    op.create_table(
        REPORTS,
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("request_key", sa.String(64), unique=True),
        sa.Column("request_digest", sa.String(64)),
        sa.Column("page", sa.String(2048), nullable=False),
        sa.Column("kind", sa.String(8), nullable=False),
        sa.Column("email", sa.String(254)),
        sa.Column("organisation", sa.String(200)),
        sa.Column("message", sa.Text()),
        sa.Column("evidence", sa.String(2048)),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("redacted_at", sa.DateTime(timezone=True)),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("saved_at", sa.DateTime(timezone=True)),
        sa.Column("verdict", sa.String(12)),
        sa.Column("figure", sa.String(200)),
        sa.Column("site_says", sa.String(200)),
        sa.Column("report_says", sa.String(200)),
        sa.Column("public_summary", sa.Text()),
        sa.Column("named_body", sa.String(200)),
        sa.Column("answer", sa.Text()),
        sa.Column("done_at", sa.DateTime(timezone=True)),
        sa.Column("done_by", sa.String(36)),
        sa.Column("published_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("kind IN ('error', 'reply')", name="corrections_kind"),
        sa.CheckConstraint("revision > 0", name="corrections_revision"),
        sa.CheckConstraint("verdict IN ('they_right', 'we_right', 'no_figure')", name="corrections_verdict"),
        sa.CheckConstraint(
            "(redacted_at IS NULL AND request_key IS NOT NULL AND request_digest IS NOT NULL AND message IS NOT NULL "
            "AND (kind <> 'reply' OR organisation IS NOT NULL)) OR "
            "(redacted_at IS NOT NULL AND published_at IS NOT NULL AND request_key IS NULL AND request_digest IS NULL "
            "AND email IS NULL AND organisation IS NULL AND message IS NULL AND evidence IS NULL AND answer IS NULL)",
            name="corrections_private_payload",
        ),
        sa.CheckConstraint("done_at IS NULL OR (verdict IS NOT NULL AND done_by IS NOT NULL)", name="corrections_done"),
        sa.CheckConstraint(
            "published_at IS NULL OR (done_at IS NOT NULL AND public_summary IS NOT NULL "
            "AND (verdict = 'they_right' OR kind = 'reply') AND (kind <> 'reply' OR named_body IS NOT NULL))",
            name="corrections_publication",
        ),
        schema=SCHEMA,
    )
    op.create_index("ix_corrections_received", REPORTS, ["received_at", "id"], schema=SCHEMA)
    op.create_index("ix_corrections_published", REPORTS, ["published_at", "id"], schema=SCHEMA,
                    postgresql_where=sa.text("published_at IS NOT NULL"))
    op.create_table(
        ANSWERS,
        sa.Column("correction_id", sa.String(36), sa.ForeignKey(f"{SCHEMA}.{REPORTS}.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("attempted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("outcome", sa.String(12), nullable=False),
        sa.CheckConstraint("outcome IN ('unconfirmed', 'sent')", name="correction_answer_outcome"),
        schema=SCHEMA,
    )
    op.create_table(
        LIMITS,
        sa.Column("scope", sa.String(16), primary_key=True),
        sa.Column("identity", sa.String(64), primary_key=True),
        sa.Column("window", sa.DateTime(timezone=True), primary_key=True),
        sa.Column("accepted", sa.Integer(), nullable=False),
        sa.CheckConstraint("accepted > 0", name="correction_rate_count"),
        schema=SCHEMA,
    )
    op.create_index("ix_correction_rate_window", LIMITS, ["window"], schema=SCHEMA)


def upgrade():
    db = op.get_bind()
    if db.dialect.name != "postgresql":
        raise RuntimeError("Reported mistakes require PostgreSQL")
    op.execute("SET LOCAL lock_timeout = '2s'")
    op.execute("SET LOCAL statement_timeout = '30s'")
    op.execute(sa.schema.CreateSchema(SCHEMA, if_not_exists=True))
    create_tables()
    # Close only these tables. Other tables in the shared private schema keep their own
    # grants, and hosted roles can inherit default ones.
    table_operations = "SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER"
    if int(db.scalar(sa.text("SHOW server_version_num"))) >= 170000:
        table_operations += ",MAINTAIN"
    for name in TABLES:
        table = f"{SCHEMA}.{name}"
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"REVOKE ALL ON {table} FROM PUBLIC")
        for role in ("anon", "authenticated", "service_role"):
            if not db.scalar(sa.text("SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname = :role)"), {"role": role}):
                continue
            op.execute(f"REVOKE ALL ON {table} FROM {role}")
            if db.scalar(sa.text("""
                SELECT has_table_privilege(:role, :table, :table_operations)
                    OR has_any_column_privilege(:role, :table, 'SELECT,INSERT,UPDATE,REFERENCES')
            """), {"role": role, "table": table, "table_operations": table_operations}):
                raise RuntimeError("Reported mistakes are open to an API role that inherits its privileges")


def downgrade():
    db = op.get_bind()
    if db.scalar(sa.text("SHOW transaction_isolation")) != "read committed":
        raise RuntimeError("Reported mistakes downgrade requires READ COMMITTED")
    op.execute("SET LOCAL lock_timeout = '2s'")
    op.execute("SET LOCAL statement_timeout = '30s'")
    op.execute("LOCK TABLE " + ", ".join(f"{SCHEMA}.{name}" for name in TABLES) + " IN ACCESS EXCLUSIVE MODE")
    # Limits hold only counts for the last hours. A report or an answer is somebody's words.
    if db.scalar(sa.text(f"SELECT EXISTS(SELECT 1 FROM {SCHEMA}.{REPORTS})")):
        raise RuntimeError("Readers have reported mistakes; answer or export them before downgrading")
    for name in reversed(TABLES):
        op.drop_table(name, schema=SCHEMA)
