"""Who signed up for the newsletter: hidden until an admin opens one, and that is written down."""
from datetime import datetime, timezone

import pytest

from models import NewsletterSubscriber
from routers import admin_newsletter
from tests.admin_people_site import FIRST, READER, people  # noqa: F401
from utils.hidden_address import hidden_address

LIST = "/api/v1/admin/newsletter"


@pytest.fixture
def signed_up(people):  # noqa: F811
    at = datetime(2026, 10, 1, 9, tzinfo=timezone.utc)
    rows = [NewsletterSubscriber(email="amina@example.invalid", confirmed=False, subscribed_at=at.replace(day=3)),
            NewsletterSubscriber(email="musa@example.invalid", confirmed=True, subscribed_at=at.replace(day=2)),
            NewsletterSubscriber(email="jane@example.invalid", confirmed=True, subscribed_at=at, unsubscribed_at=at.replace(day=9))]
    people.db.add_all(rows)
    people.db.commit()
    return [row.id for row in rows]


@pytest.mark.parametrize("who, status", [(None, 401), ("x", 401), (READER, 403), (FIRST, 200)])
def test_who_gets_in(people, signed_up, who, status):  # noqa: F811
    for method, path in (("GET", LIST), ("POST", f"{LIST}/{signed_up[0]}/open")):
        answer = people.ask(who, method, path)
        assert answer.status_code == status and answer.headers["cache-control"] == "private, no-store"
        if status != 200:
            assert set(answer.json()) == {"detail"}
    assert len(people.history()) == (1 if status == 200 else 0)


def test_the_list_hides_every_address(people, signed_up):  # noqa: F811
    answer = people.ask(FIRST, "GET", LIST)
    assert "amina" not in answer.text and "musa" not in answer.text and "jane" not in answer.text
    body = answer.json()
    assert (body["sign_ups_open"], body["total"]) == (False, 3)
    assert [(row["hidden_address"], row["state"]) for row in body["newest"]] == [
        ("a••••@example.invalid", "not_confirmed"), ("m••••@example.invalid", "confirmed"), ("j••••@example.invalid", "left")]
    assert body["newest"][0]["signed_up_at"] == "2026-10-03T09:00:00Z"


def test_opening_one_shows_it_and_the_history_keeps_only_its_number(people, signed_up):  # noqa: F811
    assert people.ask(FIRST, "POST", f"{LIST}/{signed_up[0]}/open").json() == {"id": signed_up[0], "address": "amina@example.invalid"}
    entry, = people.history()
    assert (entry.action, entry.target_type, entry.target_id, entry.payload) == (
        "newsletter.opened", "newsletter_sign_up", str(signed_up[0]), {})


def test_an_address_is_not_shown_when_the_history_cannot_be_written(people, signed_up, monkeypatch):  # noqa: F811
    monkeypatch.setattr(admin_newsletter, "record_admin_action", lambda *args, **more: False)
    answer = people.ask(FIRST, "POST", f"{LIST}/{signed_up[0]}/open")
    assert answer.status_code == 503 and "amina" not in answer.text


def test_an_address_that_is_gone(people):  # noqa: F811
    assert people.ask(FIRST, "POST", f"{LIST}/7/open").status_code == 404
    assert people.history() == []


@pytest.mark.parametrize("email, hidden", [("a@b.example", "a••••@b.example"), ('"x@y"@b.example', '"••••@b.example'),
                                           ("nothing", None), ("@b.example", None), ("", None), (None, None)])
def test_hidden_addresses(email, hidden):
    assert hidden_address(email) == hidden
