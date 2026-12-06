"""Private county report email consent, event identity and delivery queue."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "f1077e000001"
down_revision = "a939e1206001"
branch_labels = None
depends_on = None

PREFERENCES = "county_follow_email_preferences"
PUBLICATIONS = "county_follow_publications"
DELIVERIES = "county_follow_email_deliveries"


def upgrade():
    op.create_table(
        PREFERENCES,
        sa.Column("id", sa.BigInteger(), sa.Identity(), primary_key=True),
        sa.Column("account_id", UUID(as_uuid=True), nullable=False),
        sa.Column("county_id", sa.Integer(), sa.ForeignKey("entities.id", ondelete="CASCADE"), nullable=False),
        sa.Column("watchlist_id", sa.BigInteger(), nullable=False),
        sa.Column("email_binding", sa.String(64), nullable=False),
        sa.Column("notice_version", sa.String(32), nullable=False),
        sa.Column("notice_language", sa.String(5), nullable=False),
        sa.Column("notice_digest", sa.String(64), nullable=False),
        sa.Column("consented_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("opted_out_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("account_id", "county_id", name="uq_county_follow_email_preference"),
    )
    op.create_index("ix_county_follow_email_preference_county", PREFERENCES, ["county_id", "consented_at"])
    op.create_table(
        PUBLICATIONS,
        sa.Column("id", sa.BigInteger(), sa.Identity(), primary_key=True),
        sa.Column("county_id", sa.Integer(), sa.ForeignKey("entities.id", ondelete="CASCADE"), nullable=False),
        sa.Column("series", sa.String(32), nullable=False),
        sa.Column("period_start", sa.Date(), nullable=False),
        sa.Column("period_end", sa.Date(), nullable=False),
        sa.Column("published_on", sa.Date(), nullable=False),
        sa.Column("document_id", sa.Integer(), sa.ForeignKey("source_documents.id", ondelete="SET NULL")),
        sa.Column("document_digest", sa.String(64), nullable=False),
        sa.Column("source_record_id", sa.Integer()),
        sa.Column("report_url", sa.String(600), nullable=False),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("withdrawn_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("county_id", "series", "period_start", "period_end", name="uq_county_follow_publication_period"),
        sa.CheckConstraint("series IN ('budget', 'audit_executive', 'audit_assembly')", name="ck_county_follow_publication_series"),
        sa.CheckConstraint("period_start <= period_end", name="ck_county_follow_publication_period"),
    )
    op.create_table(
        DELIVERIES,
        sa.Column("id", sa.BigInteger(), sa.Identity(), primary_key=True),
        sa.Column("publication_id", sa.BigInteger(), sa.ForeignKey(f"{PUBLICATIONS}.id", ondelete="CASCADE"), nullable=False),
        sa.Column("preference_id", sa.BigInteger(), sa.ForeignKey(f"{PREFERENCES}.id", ondelete="CASCADE"), nullable=False),
        sa.Column("consented_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("available_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("claim", UUID(as_uuid=True)),
        sa.Column("last_result", sa.String(48)),
        sa.UniqueConstraint("publication_id", "preference_id", name="uq_county_follow_email_delivery"),
        sa.CheckConstraint("status IN ('queued', 'sending', 'sent', 'suppressed', 'failed', 'uncertain')",
                           name="ck_county_follow_email_delivery_status"),
        sa.CheckConstraint("attempts BETWEEN 0 AND 3", name="ck_county_follow_email_delivery_attempts"),
    )
    op.create_index("ix_county_follow_email_delivery_ready", DELIVERIES, ["status", "available_at"])
    # Hosted public-schema default grants must not disclose consent or queue
    # state via PostgREST. Only the backend's existing database owner uses it.
    for table in (PREFERENCES, PUBLICATIONS, DELIVERIES):
        sequence = f"{table}_id_seq"
        op.execute(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"REVOKE ALL ON TABLE public.{table} FROM PUBLIC")
        op.execute(f"REVOKE ALL ON SEQUENCE public.{sequence} FROM PUBLIC")
        op.execute(f"""
            DO $$
            DECLARE
                role_name text;
                table_operations text := 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER';
            BEGIN
                IF pg_catalog.current_setting('server_version_num')::integer >= 170000 THEN
                    table_operations := table_operations || ', MAINTAIN';
                END IF;
                FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
                    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = role_name) THEN
                        EXECUTE format('REVOKE ALL ON TABLE public.{table} FROM %I', role_name);
                        EXECUTE format('REVOKE ALL ON SEQUENCE public.{sequence} FROM %I', role_name);
                        -- Do not alter shared memberships to fix inherited grants.
                        IF pg_catalog.has_table_privilege(role_name, 'public.{table}', table_operations)
                           OR pg_catalog.has_any_column_privilege(role_name, 'public.{table}',
                               'SELECT, INSERT, UPDATE, REFERENCES')
                           OR pg_catalog.has_sequence_privilege(role_name, 'public.{sequence}',
                               'SELECT, UPDATE, USAGE') THEN
                            RAISE EXCEPTION 'Unexpected effective county email privilege for % on %',
                                role_name, '{table}';
                        END IF;
                    END IF;
                END LOOP;
            END $$
        """)


def downgrade():
    connection = op.get_bind()
    if connection.scalar(sa.text("SHOW transaction_isolation")) != "read committed":
        raise RuntimeError("County email downgrade requires READ COMMITTED")
    op.execute("SET LOCAL lock_timeout = '2s'")
    op.execute("SET LOCAL row_security = off")
    op.execute(f"LOCK TABLE {PREFERENCES}, {PUBLICATIONS}, {DELIVERIES} IN ACCESS EXCLUSIVE MODE")
    if any(connection.scalar(sa.text(f"SELECT EXISTS (SELECT 1 FROM {table})"))
           for table in (PREFERENCES, PUBLICATIONS, DELIVERIES)):
        raise RuntimeError("Retain county follow consent and delivery history before downgrade")
    for table in (DELIVERIES, PUBLICATIONS, PREFERENCES):
        op.drop_table(table)
