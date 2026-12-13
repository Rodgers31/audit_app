"""Create the private review history for questioned amounts (#939)."""

import sqlalchemy as sa
from alembic import op

revision = "a939e1206001"
down_revision = "b953a11e0001"
branch_labels = None
depends_on = None

_SCHEMA = "auditgava_private"
_TABLE = "audit_questioned_amount_reviews"


def upgrade():
    if op.get_context().dialect.name != "postgresql":
        return
    op.execute("SET LOCAL lock_timeout = '2s'")
    op.execute("SET LOCAL statement_timeout = '30s'")
    op.execute("CREATE SCHEMA IF NOT EXISTS auditgava_private")
    op.create_table(
        _TABLE,
        sa.Column("id", sa.BigInteger(), sa.Identity(), primary_key=True),
        # The audit writer may retire and replace findings. Keep the history
        # without holding the source tables by FK or inheriting their deletes.
        sa.Column("finding_id", sa.Integer(), nullable=False),
        sa.Column("finding_identity", sa.String(64), nullable=False),
        sa.Column("document_sha256", sa.String(64), nullable=False),
        sa.Column("decision", sa.String(16), nullable=False),
        sa.Column("amount_kes", sa.Numeric(20, 2)),
        sa.Column("source_quote", sa.Text()),
        sa.Column("quote_pdf_page", sa.Integer()),
        sa.CheckConstraint(
            "quote_pdf_page IS NULL OR (quote_pdf_page > 0 AND decision <> 'withdrawn')",
            name="ck_questioned_review_quote_page",
        ),
        sa.Column("reviewed_by", sa.Uuid(), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("finding_id > 0", name="ck_questioned_review_finding_id"),
        sa.CheckConstraint(
            "finding_identity ~ '^[0-9a-f]{64}$' AND document_sha256 ~ '^[0-9a-f]{64}$'",
            name="ck_questioned_review_digests",
        ),
        sa.CheckConstraint(
            """(decision = 'reviewed' AND amount_kes IS NOT NULL
                    AND amount_kes > 0 AND amount_kes <> 'NaN'::numeric
                    AND source_quote IS NOT NULL AND length(source_quote) BETWEEN 12 AND 1800)
               OR (decision IN ('not_stated', 'withheld') AND amount_kes IS NULL
                    AND source_quote IS NOT NULL AND length(source_quote) BETWEEN 12 AND 1800)
               OR (decision = 'withdrawn' AND amount_kes IS NULL AND source_quote IS NULL)""",
            name="ck_questioned_review_shape",
        ),
        schema=_SCHEMA,
    )
    op.create_index("ix_questioned_reviews_finding_event", _TABLE, ["finding_id", "id"], schema=_SCHEMA)

    op.execute("ALTER TABLE auditgava_private.audit_questioned_amount_reviews ENABLE ROW LEVEL SECURITY")
    op.execute("REVOKE ALL PRIVILEGES ON TABLE auditgava_private.audit_questioned_amount_reviews FROM PUBLIC")
    op.execute("REVOKE ALL PRIVILEGES ON SEQUENCE auditgava_private.audit_questioned_amount_reviews_id_seq FROM PUBLIC")
    op.execute("""
        DO $review_privacy$
        DECLARE
            role_name text;
            table_operations text := 'DELETE,TRUNCATE,TRIGGER';
        BEGIN
            IF pg_catalog.current_setting('server_version_num')::integer >= 170000 THEN
                table_operations := table_operations || ',MAINTAIN';
            END IF;
            FOR role_name IN SELECT rolname FROM pg_catalog.pg_roles
                WHERE rolname IN ('anon', 'authenticated', 'service_role')
            LOOP
                EXECUTE format(
                    'REVOKE ALL PRIVILEGES ON TABLE auditgava_private.audit_questioned_amount_reviews FROM %I',
                    role_name
                );
                EXECUTE format(
                    'REVOKE ALL PRIVILEGES ON SEQUENCE auditgava_private.audit_questioned_amount_reviews_id_seq FROM %I',
                    role_name
                );
                IF pg_catalog.has_any_column_privilege(
                    role_name, 'auditgava_private.audit_questioned_amount_reviews', 'SELECT,INSERT,UPDATE,REFERENCES'
                ) OR pg_catalog.has_table_privilege(
                    role_name, 'auditgava_private.audit_questioned_amount_reviews', table_operations
                ) OR pg_catalog.has_sequence_privilege(
                    role_name, 'auditgava_private.audit_questioned_amount_reviews_id_seq', 'SELECT,UPDATE,USAGE'
                ) THEN
                    RAISE EXCEPTION 'Browser role inherits access to the private review history';
                END IF;
            END LOOP;
        END;
        $review_privacy$;
    """)


def downgrade():
    if op.get_context().dialect.name != "postgresql":
        return
    connection = op.get_bind()
    if connection.scalar(sa.text("SHOW transaction_isolation")) != "read committed":
        raise RuntimeError("Questioned-amount review downgrade requires READ COMMITTED")
    # Retain the ledger if the application is rolled back after reviews.
    op.execute("SET LOCAL lock_timeout = '2s'")
    op.execute("SET LOCAL statement_timeout = '30s'")
    op.execute("LOCK TABLE auditgava_private.audit_questioned_amount_reviews IN ACCESS EXCLUSIVE MODE")
    if connection.scalar(sa.text(
        "SELECT EXISTS (SELECT 1 FROM auditgava_private.audit_questioned_amount_reviews)"
    )):
        raise RuntimeError("Questioned-amount history exists; retain the table on application rollback.")
    op.drop_table(_TABLE, schema=_SCHEMA)
