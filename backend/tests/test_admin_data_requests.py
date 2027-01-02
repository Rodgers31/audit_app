"""A request to see or delete someone's data: two people for a deletion, and no address kept."""
from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

import pytest

from models import AdminAuditLog, NewsletterSubscriber
from routers import admin_users
from tests.admin_people_site import EMAILS, FIRST, READER, SECOND, people  # noqa: F401

REQUESTS = "/api/v1/admin/users/requests"
ASKED = date(2026, 12, 20).isoformat()


@pytest.fixture(autouse=True)
def account_eraser(monkeypatch):
    """The real one is tested with its own database. Here it only has to be asked."""
    def erase(db, user_id, *, lookup_auth, delete_auth):
        delete_auth()
    monkeypatch.setattr(admin_users, "coordinate_account_erasure", erase)
    monkeypatch.setattr(admin_users, "resume_confirmed_erasure", lambda *args, **more: False)


@pytest.fixture
def sign_up(people):  # noqa: F811
    row = NewsletterSubscriber(email=EMAILS[READER].lower(), confirmed=False, subscribed_at=datetime(2026, 10, 1, tzinfo=timezone.utc))
    people.db.add(row)
    people.db.commit()
    return row.id


def add(people, who=FIRST, status=201, **more):  # noqa: F811
    answer = people.ask(who, "POST", REQUESTS, json={
        "email": "reader@example.com", "kind": "delete", "covers": ["account", "sign_up"], "asked_on": ASKED, **more})
    assert answer.status_code == status, answer.text
    return answer.json()


def state(people, one):  # noqa: F811
    return people.ask(FIRST, "GET", f"{REQUESTS}/{one['id']}").json()["state"]


def test_who_gets_in(people, sign_up):  # noqa: F811
    one = add(people)
    before = len(people.history())
    for method, path in (("GET", REQUESTS), ("POST", REQUESTS), ("GET", f"{REQUESTS}/{one['id']}"), *(
            ("POST", f"{REQUESTS}/{one['id']}/{step}") for step in ("agree", "finish", "copy", "close"))):
        for who, status in ((None, 401), ("x", 401), (READER, 403)):
            answer = people.ask(who, method, path)
            assert (answer.status_code, set(answer.json())) == (status, {"detail"}), path
    assert len(people.history()) == before and READER in people.provider.profiles


def test_a_deletion_waits_for_a_second_admin(people, sign_up):  # noqa: F811
    one = add(people)
    assert (one["state"], one["address"], one["added_by_you"]) == ("needs_second", "reader@example.com", True)
    assert people.ask(FIRST, "POST", f"{REQUESTS}/{one['id']}/agree").status_code == 409
    assert READER in people.provider.profiles and people.db.query(NewsletterSubscriber).count() == 1

    assert people.ask(SECOND, "POST", f"{REQUESTS}/{one['id']}/agree").json() == {"ok": True}
    assert READER not in people.provider.profiles and people.db.query(NewsletterSubscriber).count() == 0
    assert state(people, one) == "done"
    assert people.ask(SECOND, "POST", f"{REQUESTS}/{one['id']}/agree").status_code == 409


def test_an_agreement_by_the_one_who_added_it_counts_for_nothing(people, sign_up):  # noqa: F811
    """Even if such an entry got into the history another way."""
    one = add(people)
    for action in ("privacy.request_agreed", "privacy.request_done"):
        people.db.add(AdminAuditLog(actor_id=FIRST, action=action, target_type="data_request", target_id=one["id"], payload={}))
    people.db.commit()
    assert state(people, one) == "needs_second"


def test_the_list_hides_the_address_and_the_history_never_has_it(people, sign_up):  # noqa: F811
    one = add(people)
    answer = people.ask(SECOND, "GET", REQUESTS)
    assert "reader@" not in answer.text.lower()
    row, = answer.json()["requests"]
    assert (row["hidden_address"], row["added_by_you"], row["asked_on"]) == ("r••••@example.com", False, ASKED)
    assert people.ask(SECOND, "GET", f"{REQUESTS}/{one['id']}").json()["address"] == "reader@example.com"
    people.ask(SECOND, "POST", f"{REQUESTS}/{one['id']}/agree")
    assert [entry.action for entry in people.history()] == [
        "privacy.request_added", "privacy.request_agreed", "privacy.request_done"]
    assert "@" not in "".join(str(entry.payload) + str(entry.target_id) for entry in people.history())
    gone = people.ask(SECOND, "GET", f"{REQUESTS}/{one['id']}").json()
    assert (gone["address"], gone["hidden_address"]) == (None, None)


def test_a_deletion_that_stopped_halfway_can_be_finished(people, sign_up):  # noqa: F811
    one = add(people)
    people.provider.overrides["delete"] = admin_users.supabase_admin.SupabaseAdminError(503, None)
    assert people.ask(SECOND, "POST", f"{REQUESTS}/{one['id']}/agree").status_code == 503
    assert state(people, one) == "unfinished" and READER in people.provider.profiles
    assert people.ask(SECOND, "POST", f"{REQUESTS}/{one['id']}/close", json={"how": "dropped"}).status_code == 409
    people.provider.overrides.clear()
    assert people.ask(FIRST, "POST", f"{REQUESTS}/{one['id']}/finish").status_code == 200
    assert state(people, one) == "done" and READER not in people.provider.profiles


def test_nothing_is_deleted_when_the_agreement_cannot_be_written(people, sign_up, monkeypatch):  # noqa: F811
    one = add(people)
    monkeypatch.setattr(admin_users, "record_admin_action", lambda *args, **more: False)
    assert people.ask(SECOND, "POST", f"{REQUESTS}/{one['id']}/agree").status_code == 503
    assert READER in people.provider.profiles and people.db.query(NewsletterSubscriber).count() == 1


def test_only_what_it_covers_is_deleted(people, sign_up):  # noqa: F811
    one = add(people, covers=["sign_up"])
    people.ask(SECOND, "POST", f"{REQUESTS}/{one['id']}/agree")
    assert READER in people.provider.profiles and people.db.query(NewsletterSubscriber).count() == 0


def test_what_is_refused_and_writes_nothing(people, sign_up):  # noqa: F811
    add(people, status=404, email="stranger@example.com")
    add(people, status=409, email=EMAILS[FIRST])
    add(people, status=422, covers=[])
    add(people, status=422, asked_on=(date.today() + timedelta(days=5)).isoformat())
    add(people, status=422, email="not an address")
    assert people.history() == []
    add(people)
    add(people, status=409)
    add(people, status=409, who=SECOND, covers=["account"])
    assert len(people.history()) == 1


def test_the_admin_it_is_about_cannot_be_the_second_person(people):  # noqa: F811
    one = add(people, email=EMAILS[SECOND], covers=["account"])
    assert people.ask(SECOND, "POST", f"{REQUESTS}/{one['id']}/agree").status_code == 400
    assert SECOND in people.provider.profiles


def test_a_request_to_see(people, sign_up, monkeypatch):  # noqa: F811
    now = datetime(2026, 10, 1, tzinfo=timezone.utc)
    monkeypatch.setattr(admin_users, "export_account", lambda uid, db: {
        "profile": {"id": uid, "email": "reader@example.com", "display_name": None, "created_at": now},
        "watchlist": [], "alerts": [], "newsletter_status": "unverified_email"})
    one = add(people, kind="see")
    assert one["state"] == "to_answer"
    assert people.ask(SECOND, "POST", f"{REQUESTS}/{one['id']}/agree").status_code == 409
    held = people.ask(FIRST, "POST", f"{REQUESTS}/{one['id']}/copy")
    assert held.status_code == 200, held.text
    assert held.json()["address"] == "reader@example.com" and held.json()["account"]["profile"]["id"] == READER
    assert held.json()["newsletter_sign_ups"] == [{"signed_up_at": "2026-10-01T00:00:00Z", "confirmed": False, "left_at": None}]
    assert people.ask(FIRST, "POST", f"{REQUESTS}/{one['id']}/close", json={"how": "answered"}).status_code == 200
    assert state(people, one) == "answered" and READER in people.provider.profiles


def test_a_request_added_by_mistake_can_be_dropped_but_a_deletion_is_never_just_answered(people, sign_up):  # noqa: F811
    one = add(people)
    assert people.ask(FIRST, "POST", f"{REQUESTS}/{one['id']}/close", json={"how": "answered"}).status_code == 409
    assert people.ask(FIRST, "POST", f"{REQUESTS}/{one['id']}/close", json={"how": "dropped"}).status_code == 200
    assert people.ask(SECOND, "POST", f"{REQUESTS}/{one['id']}/agree").status_code == 409
    assert READER in people.provider.profiles


def test_an_unknown_request(people):  # noqa: F811
    assert people.ask(FIRST, "GET", f"{REQUESTS}/{uuid4()}").status_code == 404
    assert people.ask(FIRST, "GET", f"{REQUESTS}/nonsense").status_code == 422
