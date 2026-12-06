from datetime import datetime, timedelta, timezone
import os
from urllib.parse import urlparse
from unittest.mock import Mock

import pytest
from sqlalchemy import create_engine, select, update
from sqlalchemy.orm import Session

from database import get_db
from main import app
from models import NewsletterSubscriber
from routers import user_features
from services import account_export, email_service
from services.newsletter_consent import (
    ConsentNotice, begin_confirmation, confirm_subscription, consented_digest_recipients,
    expire_pending_confirmations, metadata, requests,
)

NOW = datetime(2026, 12, 2, 13, 30, tzinfo=timezone.utc)
NOTICE = ConsentNotice(
    version="test.1", language="en", wording="Synthetic consent notice for tests.",
    privacy_version="test-privacy.1", privacy_label="Synthetic policy", privacy_path="/privacy/test-privacy.1",
)
SUBSCRIBERS = NewsletterSubscriber.__table__


@pytest.fixture(autouse=True)
def newsletter_signing_key(monkeypatch):
    monkeypatch.setitem(
        email_service.settings.__dict__, "SECRET_KEY", "synthetic-newsletter-confirmation-test-key",
    )


@pytest.fixture
def consent_engine(tmp_path):
    local_url = os.getenv("W11_TEST_POSTGRES_URL")
    if local_url:
        destination = urlparse(local_url)
        assert destination.hostname == "127.0.0.1" and destination.path == "/w11"
        engine = create_engine(local_url)
    else:
        engine = create_engine(
            f"sqlite:///{tmp_path / 'consent.db'}", connect_args={"check_same_thread": False}
        ).execution_options(schema_translate_map={"auditgava_private": None})
        SUBSCRIBERS.create(engine)
        metadata.create_all(engine)
    try:
        yield engine
    finally:
        engine.dispose()


@pytest.fixture
def consent_db(consent_engine):
    with consent_engine.connect() as connection, connection.begin() as transaction:
        try:
            with Session(bind=connection, join_transaction_mode="create_savepoint") as db:
                yield db
        finally:
            transaction.rollback()


@pytest.fixture
def consent_api(client, consent_db, monkeypatch):
    def use_disposable_db():
        try:
            yield consent_db
        finally:
            consent_db.rollback()

    previous = app.dependency_overrides[get_db]
    app.dependency_overrides[get_db] = use_disposable_db
    delivered = []

    def provider(message):
        # Provider stub remains below the actual mail formatter.
        delivered.append(message)
        with consent_db.begin():
            assert consent_db.execute(select(requests.c.confirmed_at)).scalar_one() is None

    welcome = Mock()
    monkeypatch.setattr(user_features, "reviewed_newsletter_notices", lambda: (NOTICE,))
    monkeypatch.setattr(user_features, "_confirmation_dispatch", user_features._NewsletterDispatch())
    monkeypatch.setattr(email_service, "_smtp_configured", lambda: True)
    monkeypatch.setattr(email_service, "_send_message", provider)
    monkeypatch.setattr(email_service, "send_welcome_email", welcome)
    try:
        yield client, delivered
    finally:
        app.dependency_overrides[get_db] = previous
        welcome.assert_not_called()


def test_request_is_private_and_confirmation_atomically_preserves_the_notice(consent_db):
    db = consent_db
    with db.begin():
        token = begin_confirmation(db, "Reader@Example.com", NOTICE, NOW)
        assert token and db.execute(select(SUBSCRIBERS)).all() == []
        assert begin_confirmation(db, "reader@example.com", NOTICE, NOW) is None
        stored = db.execute(select(requests)).one()
        assert token not in str(stored)
        assert (stored.wording_version, stored.language, stored.wording) == (
            NOTICE.version, NOTICE.language, NOTICE.wording,
        )
    with pytest.raises(RuntimeError, match="commit prevented"), db.begin():
        assert confirm_subscription(db, token, NOW) == "confirmed"
        raise RuntimeError("commit prevented")
    with db.begin():
        assert db.execute(select(SUBSCRIBERS)).all() == []
        assert db.execute(select(requests.c.confirmed_at)).scalar_one() is None
        assert confirm_subscription(db, token, NOW) == "confirmed"
    with db.begin():
        assert db.execute(select(SUBSCRIBERS.c.email, SUBSCRIBERS.c.confirmed)).one() == (
            "reader@example.com", True,
        )
        assert confirm_subscription(db, token, NOW) == "already_confirmed"
        assert expire_pending_confirmations(db, NOW + timedelta(days=31)) == 0


def test_expired_and_wrong_purpose_links_cannot_subscribe(consent_db):
    db = consent_db
    with db.begin():
        expired = begin_confirmation(db, "reader@example.com", NOTICE, NOW)
    later = NOW + timedelta(days=1)
    with db.begin():
        assert confirm_subscription(db, expired, later) is None
        assert confirm_subscription(db, "a" * 64, NOW) is None
        renewed = begin_confirmation(db, "reader@example.com", NOTICE, later)
        assert renewed and renewed != expired
        assert confirm_subscription(db, expired, later) is None
        assert expire_pending_confirmations(db, later + timedelta(days=1)) == 0
        assert expire_pending_confirmations(db, later + timedelta(days=30)) == 1
        assert db.execute(select(SUBSCRIBERS)).all() == []


def test_legacy_unsubscribe_is_never_overwritten_by_pending_confirmation(consent_db):
    db = consent_db
    with db.begin():
        db.add(NewsletterSubscriber(email="legacy@example.com", confirmed=False))
    with db.begin():
        token = begin_confirmation(db, "legacy@example.com", NOTICE, NOW)
        db.execute(update(SUBSCRIBERS).values(unsubscribed_at=NOW))
    with db.begin():
        assert confirm_subscription(db, token, NOW) is None
        assert begin_confirmation(db, "legacy@example.com", NOTICE, NOW) is None
        assert db.execute(select(SUBSCRIBERS.c.confirmed)).scalar_one() is False
        assert db.execute(select(requests.c.confirmed_at)).scalar_one() is None


def test_account_export_uses_current_confirmation_receipt(consent_db, monkeypatch):
    address = "reader@example.com"
    now = datetime.now(timezone.utc)
    monkeypatch.setattr(account_export, "reviewed_newsletter_notices", lambda: (NOTICE,))
    monkeypatch.setattr(account_export, "account_terms_receipt", lambda _user_id: None)
    monkeypatch.setattr(account_export, "get_account_records", lambda _user_id: (
        {"email": "Reader@Example.com", "created_at": now, "email_confirmed_at": now},
        None, [], [],
    ))

    def status():
        return account_export.export_account("synthetic-reader", consent_db).newsletter_status

    with consent_db.begin():
        assert status() == "not_subscribed"
        token = begin_confirmation(consent_db, address, NOTICE, now)
        assert token and status() == "confirmation_pending"
        assert confirm_subscription(consent_db, token, now) == "confirmed"
        assert status() == "subscribed"
        consent_db.execute(update(SUBSCRIBERS).values(unsubscribed_at=now))
        assert status() == "unsubscribed"
        consent_db.execute(update(SUBSCRIBERS).values(unsubscribed_at=None, confirmed=False))
        assert status() == "confirmation_required"


SUBSCRIBE = "/api/v1/newsletter/subscribe"
CONFIRM = "/api/v1/newsletter/confirm"
OFFER = "/api/v1/newsletter/consent-notice"


def subscribe_body(email):
    return {"email": email, "notice_version": NOTICE.version,
            "notice_language": NOTICE.language, "notice_sha256": NOTICE.sha256}


def test_registered_api_keeps_the_legacy_schema_when_no_notice_is_reviewed(client, db_session, monkeypatch):
    monkeypatch.setattr(user_features, "reviewed_newsletter_notices", lambda: ())
    assert client.get(OFFER).json() == {"active": False, "notice": None}
    assert client.post(CONFIRM, json={"token": "a" * 43}).status_code == 503
    assert client.post(SUBSCRIBE, json=subscribe_body("reader@example.com")).status_code == 409
    assert db_session.execute(select(SUBSCRIBERS)).all() == []


def test_registered_api_replays_one_confirmation_and_preserves_source_notice(consent_api, consent_db):
    client, delivered = consent_api
    offer = client.get(OFFER)
    assert offer.headers["Cache-Control"] == "no-store"
    assert offer.json() == {"active": True, "notice": NOTICE.model_dump()}
    assert client.get(OFFER + "?language=sw").json() == {"active": True, "notice": None}
    email = "Reader@Example.COM"
    assert client.post(SUBSCRIBE, json={"email": email}).status_code == 409
    assert client.post(SUBSCRIBE, json=subscribe_body(email) | {"notice_sha256": "0" * 64}).status_code == 409
    assert client.post(SUBSCRIBE, json=subscribe_body(email) | {"notice_language": "sw"}).status_code == 409
    assert delivered == []
    for address in (email, email.lower()):
        assert client.post(SUBSCRIBE, json=subscribe_body(address)).json()["status"] == "pending"
    assert len(delivered) == 1
    message = delivered[0]
    link = message.get_payload(decode=True).decode().splitlines()[2]
    parsed = urlparse(link)
    assert message["To"] == email.lower()
    assert parsed.path == "/newsletter/confirm" and not parsed.query
    assert email.lower() not in link and parsed.fragment.startswith("confirm=")
    token = parsed.fragment.removeprefix("confirm=")
    with consent_db.begin():
        stored = consent_db.execute(select(requests)).one()
        assert token not in str(stored)
        assert (stored.wording, stored.privacy_version, stored.privacy_label, stored.privacy_path) == (
            NOTICE.wording, NOTICE.privacy_version, NOTICE.privacy_label, NOTICE.privacy_path,
        )
        assert consent_db.execute(select(SUBSCRIBERS)).all() == []
    assert client.post(CONFIRM, json={"token": email_service.generate_unsubscribe_token(email)}).status_code == 403
    assert client.post(CONFIRM, json={"token": "x" * 43}).status_code == 403
    for expected in ("confirmed", "already_confirmed"):
        response = client.post(CONFIRM, json={"token": token})
        assert response.headers["Cache-Control"] == "no-store"
        assert response.json() == {"status": expected, "purpose": "newsletter-confirm"}
    with consent_db.begin():
        assert consent_db.execute(consented_digest_recipients()).scalars().all() == [email.lower()]
        confirmed_at = consent_db.scalar(select(requests.c.confirmed_at))
        assert confirmed_at is not None
        signup_at, expires_at = consent_db.execute(select(requests.c.requested_at, requests.c.expires_at)).one()
        assert signup_at <= confirmed_at < expires_at


def test_older_or_ambiguous_addresses_stay_out_of_digest(consent_db):
    db = consent_db
    with db.begin():
        db.add_all([
            NewsletterSubscriber(email="old@example.com", confirmed=True),
            NewsletterSubscriber(email="duplicate@example.com", confirmed=False),
            NewsletterSubscriber(email="DUPLICATE@example.com", confirmed=True),
            NewsletterSubscriber(email="optout@example.com", confirmed=True, unsubscribed_at=NOW),
        ])
        db.flush()
        assert begin_confirmation(db, "duplicate@example.com", NOTICE, NOW) is None
        assert begin_confirmation(db, "optout@example.com", NOTICE, NOW) is None
        assert db.execute(consented_digest_recipients()).all() == []
