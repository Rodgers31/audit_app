"""Registration routes keep the notice selected by the server."""

from datetime import datetime, timezone

import pytest

from main import app
from routers import user_features
from services.signup_consent import SignupNotice
from supabase_auth import get_verified_account_id

NOTICE = SignupNotice(
    version="test-v1", language="en", wording="Synthetic registration notice.",
    terms_version="t1", terms_label="Test terms", terms_path="/terms/t1",
    privacy_version="p1", privacy_label="Test privacy", privacy_path="/privacy/p1",
)
ACCOUNT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
OFFER = "/api/v1/signup/consent-notice"
INTENT = "/api/v1/signup/consent-intent"
ACCEPTANCE = "/api/v1/user/terms-acceptance"
ACCEPTED = {
    "accepted": True, "notice_version": NOTICE.version,
    "notice_language": NOTICE.language, "notice_sha256": NOTICE.digest(),
}


def test_inactive_catalogue_uses_no_provider(client, monkeypatch):
    def unavailable():
        raise AssertionError("The inactive catalogue reached the provider")

    monkeypatch.setattr(user_features.supabase_admin, "signup_consent_enabled", unavailable)
    assert client.get(OFFER).json() == {"active": False, "notice": None}
    assert client.post(INTENT, json={**ACCEPTED, "email": "reader@example.com"}).status_code == 503


def test_active_catalogue_requires_live_storage_and_the_exact_notice(client, monkeypatch):
    monkeypatch.setattr(user_features, "reviewed_signup_notices", lambda: (NOTICE,))
    monkeypatch.setattr(user_features.supabase_admin, "signup_consent_enabled", lambda: True)
    writes = []

    def issue(email, notice):
        writes.append((email, notice))
        return "a" * 64

    monkeypatch.setattr(user_features.supabase_admin, "issue_signup_intent", issue)
    assert client.get(OFFER).json() == {"active": True, "notice": NOTICE.reviewed_payload()}
    assert client.get(OFFER + "?language=sw").json() == {"active": True, "notice": None}
    assert writes == []
    response = client.post(INTENT, json={**ACCEPTED, "email": "reader@example.com"})
    assert response.status_code == 200 and response.json() == {"token": "a" * 64}
    assert response.headers["Cache-Control"] == "private, no-store"
    assert writes == [("reader@example.com", NOTICE.reviewed_payload())]


@pytest.mark.parametrize("changed, status", [
    ({"accepted": False}, 422),
    ({"accepted": "true"}, 422),
    ({"notice_sha256": "0" * 64}, 409),
    ({"notice_version": "old"}, 409),
    ({"notice_language": "sw"}, 409),
    ({"created_at": "2020-01-01"}, 422),
    ({"user_id": ACCOUNT}, 422),
])
def test_forged_and_missing_claims_do_not_mint(client, monkeypatch, changed, status):
    monkeypatch.setattr(user_features, "reviewed_signup_notices", lambda: (NOTICE,))

    def reject(*args):
        raise AssertionError("An unapproved request reached the provider")

    monkeypatch.setattr(user_features.supabase_admin, "issue_signup_intent", reject)
    assert client.post(INTENT, json={**ACCEPTED, **changed, "email": "reader@example.com"}).status_code == status
    assert client.post(INTENT, json={"email": "reader@example.com"}).status_code == 422


def test_legacy_acceptance_needs_the_live_account_and_uses_only_its_id(client, monkeypatch):
    assert client.post(ACCEPTANCE, json=ACCEPTED).status_code == 401
    monkeypatch.setitem(app.dependency_overrides, get_verified_account_id, lambda: ACCOUNT)
    monkeypatch.setattr(user_features, "reviewed_signup_notices", lambda: (NOTICE,))
    received = []

    def accept(account, notice):
        received.append(account)
        return {
            "schema_version": 1, "source": "signed_in_account",
            "accepted_at": datetime.now(timezone.utc).isoformat(), "notice": notice,
        }

    monkeypatch.setattr(user_features.supabase_admin, "accept_account_terms", accept)
    assert client.post(ACCEPTANCE, json={**ACCEPTED, "user_id": "other"}).status_code == 422
    assert received == []
    response = client.post(ACCEPTANCE + "?user_id=other", json=ACCEPTED)
    assert response.status_code == 200
    assert received == [ACCOUNT]
    assert response.json()["notice"] == NOTICE.reviewed_payload()
    assert response.json()["source"] == "signed_in_account"
