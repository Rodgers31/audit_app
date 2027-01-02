"""PostgreSQL receipt ledgers must survive a stale downgrade snapshot."""

from contextlib import nullcontext
from types import SimpleNamespace

from alembic import command
from alembic.config import Config
import pytest
from sqlalchemy import text

from test_b17_opendata_migration import BACKEND, migrated, opendata_url  # noqa: F401


@pytest.mark.parametrize(
    "parent_revision,revision,table,insert_row,retained_error",
    [
        pytest.param(
            "b953a11e0001",
            "a939e1206001",
            "auditgava_private.audit_questioned_amount_reviews",
            """INSERT INTO auditgava_private.audit_questioned_amount_reviews
                (finding_id, finding_identity, document_sha256, decision, source_quote, reviewed_by)
                VALUES (1, repeat('a', 64), repeat('b', 64), 'withheld',
                        'Inert review quotation', '00000000-0000-0000-0000-000000000001')
                RETURNING *""",
            "Questioned-amount history exists",
            id="audit-review",
        ),
        pytest.param(
            "f1077e000002",
            "a62e12020001",
            "auditgava_private.newsletter_consent_requests",
            """INSERT INTO auditgava_private.newsletter_consent_requests
                (email, wording_version, language, wording, privacy_version, privacy_label,
                 privacy_path, token_digest, requested_at, expires_at, confirmed_at)
                VALUES ('reader@example.invalid', 'inert-v1', 'en', 'Inert confirmation notice',
                        'inert-v1', 'Privacy', '/privacy', repeat('c', 64),
                        now(), now() + interval '1 hour', now())
                RETURNING *""",
            "Newsletter consent receipts exist",
            id="newsletter-consent",
        ),
        pytest.param(
            "a62e12020001",
            "c9e101010001",
            "auditgava_private.corrections",
            """INSERT INTO auditgava_private.corrections
                (id, request_key, request_digest, page, kind, message, received_at, revision)
                VALUES ('00000000-0000-0000-0000-000000000009', repeat('d', 64), repeat('e', 64), '/debt', 'error',
                        'Inert report', now(), 1)
                RETURNING *""",
            "Readers have reported mistakes",
            id="reported-mistakes",
        ),
        pytest.param(
            "c9e101010001",
            "a80e27010001",
            "auditgava_private.admin_source_runs",
            """INSERT INTO auditgava_private.admin_source_runs
                (id, source, kind, asked_by, asked_at, release_sha, state, over_at)
                VALUES ('7d8f2a10-3b5c-4e6f-8a9b-0c1d2e3f4a5b', 'learning_hub', 'try', 'inert', now(),
                        repeat('a', 40), 'finished', now())
                RETURNING *""",
            "The admin's source runs or switches exist",
            id="admin-source-run",
        ),
        pytest.param(
            "c9e101010001",
            "a80e27010001",
            "auditgava_private.admin_source_switches",
            """INSERT INTO auditgava_private.admin_source_switches (source, read_nightly, changed_by, changed_at)
                VALUES ('learning_hub', false, 'inert', now())
                RETURNING *""",
            "The admin's source runs or switches exist",
            id="admin-source-switch",
        ),
        pytest.param(
            "a80e27010001",
            "a70e27010001",
            "auditgava_private.admin_handed_in_reports",
            """INSERT INTO auditgava_private.admin_handed_in_reports
                (id, sha256, bytes, address, state, handed_in_by, asked_at, cleared)
                VALUES ('7d8f2a10-3b5c-4e6f-8a9b-0c1d2e3f4a5b', repeat('a', 64), 9, 'https://example.invalid/', 'asked',
                        'inert', now(), false)
                RETURNING *""",
            "Reports have been handed in",
            id="handed-in-report",
        ),
        pytest.param(
            "a70e27010001",
            "b11e27020001",
            "auditgava_private.admin_new_reports",
            """INSERT INTO auditgava_private.admin_new_reports
                (id, kind, year, part, state, url, title, added_by_owner, from_release, seen_at, changes)
                VALUES ('7d8f2a10-3b5c-4e6f-8a9b-0c1d2e3f4a5b', 'county', '2026/27', 'first-6-months', 'out',
                        'https://example.invalid/', 'Made up', false, false, now(), 1)
                RETURNING *""",
            "Reports have been read",
            id="new-report",
        ),
    ],
)
def test_downgrade_preserves_receipts_committed_after_its_snapshot(
    migrated, monkeypatch, parent_revision, revision, table, insert_row, retained_error,
):
    engine, migrate = migrated
    assert migrate("upgrade", revision).returncode == 0

    # A normal new transaction can roll back the empty ledger.
    empty = migrate("downgrade", parent_revision)
    assert empty.returncode == 0, empty.stderr
    with engine.connect() as db:
        assert db.scalar(text("SELECT version_num FROM alembic_version")) == parent_revision
        assert db.scalar(text("SELECT to_regclass(:table)"), {"table": table}) is None
    assert migrate("upgrade", revision).returncode == 0

    config = Config(str(BACKEND / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND / "alembic"))
    refusal = None
    with engine.connect().execution_options(isolation_level="REPEATABLE READ") as stale, stale.begin():
        assert stale.scalar(text(f"SELECT count(*) FROM {table}")) == 0
        with engine.begin() as peer:
            saved = peer.execute(text(insert_row)).one()
        assert stale.scalar(text(f"SELECT count(*) FROM {table}")) == 0

        # Run the application's Alembic environment on the actual stale connection.
        with monkeypatch.context() as patch:
            connectable = SimpleNamespace(connect=lambda: nullcontext(stale))
            patch.setattr("sqlalchemy.engine_from_config", lambda *args, **kwargs: connectable)
            try:
                command.downgrade(config, parent_revision)
            except RuntimeError as error:
                refusal = str(error)

    with engine.connect() as db:
        assert db.scalar(text("SELECT version_num FROM alembic_version")) == revision, (
            "Downgrade advanced past a ledger with a newly committed receipt"
        )
        assert db.execute(text(f"SELECT * FROM {table}")).all() == [saved]
    assert refusal is not None and "requires READ COMMITTED" in refusal

    # A normal new transaction sees the receipt and refuses to drop the ledger.
    populated = migrate("downgrade", parent_revision)
    assert populated.returncode != 0 and retained_error in populated.stderr
    with engine.connect() as db:
        assert db.scalar(text("SELECT version_num FROM alembic_version")) == revision
        assert db.execute(text(f"SELECT * FROM {table}")).all() == [saved]
