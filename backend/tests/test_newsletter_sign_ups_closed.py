"""Nobody new can join the newsletter, and everyone on it can still leave."""
from datetime import datetime, timezone
from unittest.mock import Mock

import pytest

from models import NewsletterSubscriber
from routers import user_features
from services import email_service

SUBSCRIBE, CONFIRM = "/api/v1/newsletter/subscribe", "/api/v1/newsletter/confirm"
NOTICE = {"notice_version": "2026-12-06-v1", "notice_language": "en", "notice_sha256": "a" * 64}
CLOSED = {"detail": "Newsletter sign-ups are closed."}


@pytest.fixture(autouse=True)
def mail(monkeypatch):
    sent = {"welcome": Mock(), "leave": Mock()}
    monkeypatch.setattr(email_service, "_hmac_key", lambda: b"newsletter-test-key")
    monkeypatch.setattr(email_service, "send_welcome_email", sent["welcome"])
    monkeypatch.setattr(email_service, "send_unsubscribe_link_email", sent["leave"])
    monkeypatch.setattr(email_service, "unsubscribe_email_ready", lambda: True)
    monkeypatch.setattr(user_features, "_unsubscribe_dispatch", user_features._NewsletterDispatch())
    return sent


@pytest.mark.parametrize("confirming", [False, True])
@pytest.mark.parametrize("more", [{}, NOTICE])
def test_a_saved_form_cannot_add_anyone(client, db_session, mail, monkeypatch, confirming, more):
    monkeypatch.setattr(email_service.settings, "NEWSLETTER_CONFIRMATION_ENABLED", confirming)
    answer = client.post(SUBSCRIBE, json={"email": "new@example.com", **more})
    assert (answer.status_code, answer.json()) == (410, CLOSED)
    assert answer.headers["cache-control"] == "no-store"
    assert db_session.query(NewsletterSubscriber).count() == 0
    mail["welcome"].assert_not_called()


def test_somebody_who_left_is_not_put_back(client, db_session):
    db_session.add(NewsletterSubscriber(email="left@example.com", unsubscribed_at=datetime.now(timezone.utc)))
    db_session.commit()
    token = email_service.generate_unsubscribe_token("left@example.com")
    assert client.post(SUBSCRIBE, json={"email": "left@example.com", "token": token}).status_code == 410
    assert db_session.query(NewsletterSubscriber).one().unsubscribed_at is not None


def test_an_old_confirmation_link_adds_nobody_and_no_notice_is_offered(client, db_session, monkeypatch):
    monkeypatch.setattr(email_service.settings, "NEWSLETTER_CONFIRMATION_ENABLED", True)
    answer = client.post(CONFIRM, json={"token": "a" * 43})
    assert (answer.status_code, answer.json()) == (410, CLOSED)
    assert client.get("/api/v1/newsletter/consent-notice").json() == {"active": False, "notice": None}
    assert db_session.query(NewsletterSubscriber).count() == 0


def test_everyone_who_signed_up_can_still_leave(client, db_session, mail):
    db_session.add(NewsletterSubscriber(email="stays@example.com"))
    db_session.commit()
    asked = client.post("/api/v1/newsletter/unsubscribe-request", json={"email": "stays@example.com"})
    assert (asked.status_code, asked.json()["status"]) == (202, "requested")
    mail["leave"].assert_called_once_with("stays@example.com")
    old_link = {"email": "stays@example.com", "token": email_service.generate_unsubscribe_token("stays@example.com")}
    left = client.post("/api/v1/newsletter/unsubscribe-verify", json=old_link)
    assert (left.status_code, left.json()["status"]) == (200, "unsubscribed")
    assert db_session.query(NewsletterSubscriber).one().unsubscribed_at is not None
