from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import create_engine, select, update
from sqlalchemy.orm import Session

from models import NewsletterSubscriber
from services.newsletter_consent import (
    ConsentNotice, begin_confirmation, confirm_subscription, discard_unsent_confirmation,
    expire_pending_confirmations, metadata, requests,
)

NOW = datetime(2026, 12, 2, 13, 30, tzinfo=timezone.utc)
NOTICE = ConsentNotice(version="test.1", language="en", wording="Synthetic consent notice for tests.")
SUBSCRIBERS = NewsletterSubscriber.__table__


@pytest.fixture
def consent_db(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'consent.db'}").execution_options(
        schema_translate_map={"auditgava_private": None}
    )
    SUBSCRIBERS.create(engine)
    metadata.create_all(engine)
    try:
        with Session(engine) as db:
            yield db
    finally:
        engine.dispose()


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
        assert not discard_unsent_confirmation(db, token)
        assert expire_pending_confirmations(db, NOW + timedelta(days=1)) == 0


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
        assert discard_unsent_confirmation(db, renewed)
        assert begin_confirmation(db, "reader@example.com", NOTICE, later)
        assert expire_pending_confirmations(db, later + timedelta(days=1)) == 1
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
