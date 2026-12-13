"""Add private storage for newsletter confirmation and consent receipts."""

from alembic import op
import sqlalchemy as sa

revision = "a62e12020001"
down_revision = "f1077e000002"
branch_labels = None
depends_on = None

SCHEMA = "auditgava_private"
TABLE = "newsletter_consent_requests"


def upgrade():
    db = op.get_bind()
    if db.dialect.name != "postgresql":
        raise RuntimeError("Newsletter consent receipts require PostgreSQL")
    op.execute("SET LOCAL lock_timeout = '2s'")
    op.execute("SET LOCAL statement_timeout = '30s'")
    op.execute(sa.schema.CreateSchema(SCHEMA, if_not_exists=True))
    op.create_table(
        TABLE,
        sa.Column("email", sa.String(254), primary_key=True),
        sa.Column("wording_version", sa.String(80), primary_key=True),
        sa.Column("language", sa.String(8), nullable=False),
        sa.Column("wording", sa.Text(), nullable=False),
        sa.Column("privacy_version", sa.String(80), nullable=False),
        sa.Column("privacy_label", sa.String(80), nullable=False),
        sa.Column("privacy_path", sa.String(100), nullable=False),
        sa.Column("token_digest", sa.String(64), unique=True, nullable=False),
        sa.Column("requested_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("confirmed_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("email = lower(email)", name="newsletter_consent_normalized_email"),
        sa.CheckConstraint("language IN ('en', 'sw', 'plain')", name="newsletter_consent_language"),
        sa.CheckConstraint("expires_at > requested_at", name="newsletter_consent_expiry"),
        sa.CheckConstraint(
            "confirmed_at IS NULL OR confirmed_at >= requested_at AND confirmed_at < expires_at",
            name="newsletter_consent_confirmation_window",
        ),
        schema=SCHEMA,
    )
    op.create_index(
        "ix_newsletter_consent_pending_requested_at", TABLE, ["requested_at"], schema=SCHEMA,
        postgresql_where=sa.text("confirmed_at IS NULL"),
    )
    op.execute(f"ALTER TABLE {SCHEMA}.{TABLE} ENABLE ROW LEVEL SECURITY")
    op.execute(f"REVOKE ALL ON {SCHEMA}.{TABLE} FROM PUBLIC")
    # Restrict the receipt table without changing grants or other tables in
    # the shared private schema. Hosted roles can inherit default grants.
    table_operations = "SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER"
    if int(db.scalar(sa.text("SHOW server_version_num"))) >= 170000:
        table_operations += ",MAINTAIN"
    for role in ("anon", "authenticated", "service_role"):
        if db.scalar(sa.text("SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname = :role)"), {"role": role}):
            op.execute(f"REVOKE ALL ON {SCHEMA}.{TABLE} FROM {role}")
            if db.scalar(sa.text("""
                SELECT has_table_privilege(:role, :table, :table_operations)
                    OR has_any_column_privilege(:role, :table, 'SELECT,INSERT,UPDATE,REFERENCES')
            """), {"role": role, "table": f"{SCHEMA}.{TABLE}", "table_operations": table_operations}):
                raise RuntimeError("Newsletter receipt privileges are inherited by an API role")


def downgrade():
    db = op.get_bind()
    if db.scalar(sa.text("SHOW transaction_isolation")) != "read committed":
        raise RuntimeError("Newsletter consent downgrade requires READ COMMITTED")
    op.execute("SET LOCAL lock_timeout = '2s'")
    op.execute("SET LOCAL statement_timeout = '30s'")
    op.execute(f"LOCK TABLE {SCHEMA}.{TABLE} IN ACCESS EXCLUSIVE MODE")
    if db.scalar(sa.text(f"SELECT EXISTS(SELECT 1 FROM {SCHEMA}.{TABLE})")):
        raise RuntimeError("Newsletter consent receipts exist; retain them before downgrading")
    op.drop_table(TABLE, schema=SCHEMA)
