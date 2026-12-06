"""Fence county email while independently owned Auth deletion is verified."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "f1077e000002"
down_revision = "f1077e000001"
branch_labels = None
depends_on = None

TABLE = "public.county_follow_erasure_holds"
PREFERENCES = "public.county_follow_email_preferences"


def upgrade():
    op.create_table(
        "county_follow_erasure_holds",
        sa.Column("account_id", UUID(as_uuid=True), primary_key=True),
        sa.Column("requested_at", sa.DateTime(timezone=True), nullable=False),
        schema="public",
    )
    op.execute(f"ALTER TABLE {TABLE} ENABLE ROW LEVEL SECURITY")
    op.execute(f"REVOKE ALL ON TABLE {TABLE} FROM PUBLIC")
    op.execute(f"""
        DO $$
        DECLARE role_name text;
        BEGIN
            FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
                    EXECUTE format('REVOKE ALL ON TABLE {TABLE} FROM %I', role_name);
                END IF;
            END LOOP;
        END $$
    """)


def downgrade():
    connection = op.get_bind()
    if connection.scalar(sa.text("SHOW transaction_isolation")) != "read committed":
        raise RuntimeError("County erasure downgrade requires READ COMMITTED")
    op.execute("SET LOCAL lock_timeout = '2s'")
    op.execute("SET LOCAL row_security = off")
    op.execute(f"LOCK TABLE {PREFERENCES}, {TABLE} IN ACCESS EXCLUSIVE MODE")
    if any(connection.scalar(sa.text(f"SELECT EXISTS (SELECT 1 FROM {table})"))
           for table in (TABLE, PREFERENCES)):
        raise RuntimeError("Retain the county erasure fence while holds or preferences exist")
    op.drop_table("county_follow_erasure_holds", schema="public")
