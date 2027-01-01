"""Somebody who sent us a message asks to see it, or to have it deleted."""
from types import SimpleNamespace

import pytest
from sqlalchemy.orm import Session

from routers import admin_users
from services import admin_audit_storage
from supabase_auth import get_current_user
from tests.reported_mistakes_database import OWNER, WORDS, mistakes, newest_database  # noqa: F401

REQUESTS = "/api/v1/admin/users/requests"
MAIL, SECOND = "amina@example.com", "0c000000-0000-4000-8000-000000000003"


@pytest.fixture
def ask(mistakes, monkeypatch):  # noqa: F811
    """Two admins, and nobody by this address with an account."""
    now = SimpleNamespace(who=OWNER)
    monkeypatch.setattr(admin_users, "_all_users", lambda: [])

    def history():
        with Session(mistakes.engine) as db:
            yield db

    # Who may read the history in the real database has tests of its own.
    mistakes.app.dependency_overrides[admin_audit_storage.get_audit_db] = history
    monkeypatch.setattr(admin_audit_storage, "capability", lambda db: None)
    mistakes.app.include_router(admin_users.router)
    mistakes.app.dependency_overrides[get_current_user] = lambda: admin_users.AdminUser(id=now.who, email=None, roles=["admin"])

    def request(method, path="", who=OWNER, **more):
        now.who = who
        answer = mistakes.client.request(method, REQUESTS + path, **more)
        assert answer.status_code in {200, 201}, answer.text
        return answer.json()
    return request


def request_for(kind):
    return {"json": {"email": MAIL, "kind": kind, "covers": ["account", "sign_up", "messages"], "asked_on": "2026-12-20"}}


def test_deleting_takes_everything_this_address_sent_and_leaves_our_own_line(mistakes, ask):  # noqa: F811
    published = mistakes.reported(email=MAIL.upper())
    done = {"revision": 1, "work": {"verdict": "they_right", "public_summary": "We had the wrong year.", "answer": "Thank you."}}
    assert mistakes.ask("POST", f"/{published}/finish", json=done).status_code == 200
    somebody_else = mistakes.reported(message="Somebody else", email="musa@example.com")
    one = ask("POST", **request_for("delete"))
    assert one["covers"] == ["messages"] and one["address"] == MAIL
    mistakes.reported(message="Sent after the request", email=MAIL)
    assert mistakes.ask("GET").json()["total"] == 2                      # nothing goes before a second admin agrees
    ask("POST", f"/{one['id']}/agree", who=SECOND)
    assert [row["id"] for row in mistakes.ask("GET").json()["mistakes"]] == [somebody_else]
    shown = mistakes.ask("GET", f"/{published}").json()
    assert shown["message"] is None and shown["left_email"] is False and shown["work"]["answer"] is None
    assert [line["summary"] for line in mistakes.public()] == ["We had the wrong year."]
    assert ask("GET", f"/{one['id']}")["state"] == "done"
    assert "@" not in str(mistakes.history()) and WORDS not in str(mistakes.history())
    assert ("privacy.request_done", one["id"], {"removed": ["messages"]}) in mistakes.history()


def test_seeing_gives_what_they_sent_and_what_we_answered(mistakes, ask):  # noqa: F811
    answered = mistakes.reported(email=MAIL, evidence="https://example.com/report")
    mistakes.ask("POST", f"/{answered}/finish", json={"revision": 1, "work": {"verdict": "we_right", "answer": "The report says the same."}})
    mistakes.reported(message="Somebody else", email="musa@example.com")
    one = ask("POST", **request_for("see"))
    held = ask("POST", f"/{one['id']}/copy")
    message, = held["messages"]
    assert message.pop("sent_at")
    assert message == {"page": "/debt", "message": WORDS, "link": "https://example.com/report", "office": None,
                       "our_answer": "The report says the same."}
    assert held["address"] == MAIL and held["account"] is None and held["newsletter_sign_ups"] == []


def test_the_page_knows_whether_messages_can_be_held_also_while_the_form_is_off(mistakes, ask, monkeypatch):  # noqa: F811
    mistakes.reported(email=MAIL)
    monkeypatch.delenv("AUDITGAVA_CORRECTIONS_ENABLED", raising=False)
    assert ask("GET")["messages"] is True
    assert ask("POST", **request_for("see"))["covers"] == ["messages"]
    monkeypatch.setattr(admin_users.corrections, "tables_ready", lambda db: False)
    assert ask("GET")["messages"] is False
