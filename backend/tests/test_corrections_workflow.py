from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from scripts import corrections_operations
from services import email_service
from services.corrections import (
    CorrectionConflict, CorrectionDraft, CorrectionTargetUnavailable,
    Publication, list_moderation_queue, list_published_corrections, metadata, publish_correction,
    review_correction, submit_correction,
)

NOW = datetime(2026, 12, 2, 13, 30, tzinfo=timezone.utc)
REVIEWER, PUBLISHER = uuid4(), uuid4()


@pytest.fixture
def workflow_db(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'corrections.db'}").execution_options(
        schema_translate_map={"auditgava_private": None}
    )
    metadata.create_all(engine)
    try:
        with Session(engine) as db:
            yield db
    finally:
        engine.dispose()


def finding_exists(page, finding_id):
    return (page, finding_id) in {("/audits", 101), ("/budget", None)}


def test_corrections_delivery_uses_the_existing_transactional_smtp(monkeypatch, caplog):
    settings = SimpleNamespace(
        SMTP_HOST="smtp.example.com",
        SMTP_USER="sender@example.com",
        SMTP_PASSWORD="test-only-password",
        SMTP_FROM="",
    )
    monkeypatch.setattr(corrections_operations, "settings", settings)
    monkeypatch.setattr(email_service, "settings", settings)
    sent = []
    monkeypatch.setattr(email_service, "_send_message", sent.append)
    send = corrections_operations.load_mail_sender()
    assert send("recipient@example.com", "Test acknowledgment", "Sample submission received.")
    assert sent[0]["To"] == "recipient@example.com"
    assert sent[0].get_payload(decode=True) == b"Sample submission received."

    def refuse(message):
        raise RuntimeError(f"Refused {message['To']}")

    monkeypatch.setattr(email_service, "_send_message", refuse)
    assert not send("recipient@example.com", "Test acknowledgment", "Sample submission received.")
    assert "recipient@example.com" not in caplog.text


def draft(**overrides):
    fields = {
        "name": "Private Contact",
        "email": "synthetic@example.com",
        "organisation": "Private Organisation",
        "page": "/audits",
        "finding_id": 101,
        "message": "Private submission",
        "evidence": "https://example.com/private-evidence",
        "kind": "reply",
    }
    return CorrectionDraft(**(fields | overrides))


def test_intake_retries_return_same_receipt_and_conflicting_reuse_refuses(workflow_db):
    db, key = workflow_db, uuid4()
    with db.begin():
        identity, created = submit_correction(db, draft(), key, NOW, finding_exists)
        assert created
    with db.begin():
        assert submit_correction(db, draft(), key, NOW, finding_exists) == (identity, False)
        with pytest.raises(CorrectionConflict):
            submit_correction(db, draft(message="Changed private text"), key, NOW, finding_exists)
        assert list_published_corrections(db) == []


def test_only_a_reviewed_projection_is_public(workflow_db):
    db = workflow_db
    with db.begin():
        original = draft()
        wire = original.model_dump(by_alias=True)
        assert wire["findingId"] == 101
        identity, _ = submit_correction(db, CorrectionDraft.model_validate(wire), uuid4(), NOW, finding_exists)
        queue = list_moderation_queue(db)
        assert len(queue) == 1
        assert queue[0].model_dump(mode="json", by_alias=True)["email"] == original.email
    publication = Publication(summary="The county supplied a dated reconciliation.", named_body="Example County")
    with db.begin():
        with pytest.raises(CorrectionConflict):
            publish_correction(db, identity, 1, PUBLISHER, publication, NOW, finding_exists)
        assert review_correction(db, identity, 1, REVIEWER, "accepted", NOW) == 2
        with pytest.raises(CorrectionConflict):
            review_correction(db, identity, 1, REVIEWER, "rejected", NOW)
        assert list_published_corrections(db) == []
    with db.begin():
        with pytest.raises(CorrectionTargetUnavailable):
            publish_correction(db, identity, 2, PUBLISHER, publication, NOW, lambda *_: False)
        assert publish_correction(db, identity, 2, PUBLISHER, publication, NOW, finding_exists) == 3
        with pytest.raises(CorrectionConflict):
            publish_correction(db, identity, 2, PUBLISHER, publication, NOW, finding_exists)
    with db.begin():
        assert list_moderation_queue(db) == []
        public = list_published_corrections(db)[0].model_dump(mode="json", by_alias=True, exclude_none=True)
        assert public == {
            "id": str(identity), "date": "2026-12-02", "path": "/audits",
            "summary": publication.summary, "kind": "reply", "status": "published",
            "namedBody": "Example County", "findingId": 101,
        }


def test_invalid_reference_and_rolled_back_intake_cannot_be_published(workflow_db):
    db = workflow_db
    with pytest.raises(CorrectionTargetUnavailable), db.begin():
        submit_correction(db, draft(page="/budget"), uuid4(), NOW, finding_exists)
    key = uuid4()
    with pytest.raises(RuntimeError, match="commit prevented"), db.begin():
        submit_correction(db, draft(), key, NOW, finding_exists)
        raise RuntimeError("commit prevented")
    with db.begin():
        identity, created = submit_correction(db, draft(), key, NOW, finding_exists)
        assert created and review_correction(db, identity, 1, REVIEWER, "rejected", NOW) == 2
        with pytest.raises(CorrectionConflict):
            publish_correction(db, identity, 2, PUBLISHER, Publication(summary="Rejected"), NOW, finding_exists)
