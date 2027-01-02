"""Two lists read as one: nothing missing, nothing twice, newest first."""
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest

from models import AdminAuditLog
from social.models import SocialAuditEvent, SocialPost
from tests.admin_people_site import EMAILS, FIRST, READER, SECOND, people  # noqa: F401

HISTORY = "/api/v1/admin/audit-log/history"
START = datetime(2026, 11, 1, 5, tzinfo=timezone.utc)


def own(action, minutes, who=FIRST, **more):
    return AdminAuditLog(actor_id=who, actor_email=EMAILS[who], action=action, payload=more.pop("payload", {}),
                         created_at=(START + timedelta(minutes=minutes)).replace(tzinfo=None), **more)


def posting(action, minutes, kind="admin", who=FIRST, **more):
    return SocialAuditEvent(id=uuid4(), action=action, actor_kind=kind, actor_id=UUID(who) if who else None, details={},
                            request_id=more.pop("request_id", str(uuid4())), created_at=START + timedelta(minutes=minutes), **more)


def read(people, **query):  # noqa: F811
    answer = people.ask(FIRST, "GET", HISTORY, params=query)
    assert answer.status_code == 200, answer.text
    return answer.json()


@pytest.fixture
def filled(people):  # noqa: F811
    people.db.add_all([
        own("etl.trigger", 0, payload={"job_id": 4, "dry_run": True}), posting("post.created", 1), posting("controls.updated", 2),
        own("users.update_roles", 3, target_type="user", target_id=READER, payload={"old": ["citizen"], "new": ["admin"]}),
        posting("generation.source_superseded", 4, "pipeline", None), posting("target_claimed", 5, "worker", None),
        own("something.new", 6), posting("connection.publishing_access_verified", 7), own("newsletter.opened", 8, SECOND)])
    people.db.commit()
    return people


@pytest.mark.parametrize("who, status", [(None, 401), ("x", 401), (READER, 403), (FIRST, 200)])
def test_who_gets_in(people, who, status):  # noqa: F811
    answer = people.ask(who, "GET", HISTORY)
    assert answer.status_code == status and answer.headers["cache-control"] == "private, no-store"


def test_both_lists_newest_first_and_who_did_it(filled):
    entries = read(filled)["entries"]
    assert [(row["action"], row["who"]) for row in entries] == [
        ("newsletter.opened", "admin"), ("connection.publishing_access_verified", "you"), ("something.new", "you"),
        ("target_claimed", "site"), ("generation.source_superseded", "nightly"), ("users.update_roles", "you"),
        ("controls.updated", "you"), ("post.created", "you"), ("etl.trigger", "you")]
    assert entries[0]["who_address"] == "s••••@example.com"
    assert entries[5]["roles_after"] == ["admin"] and entries[5]["person_id"] == READER
    assert entries[-1]["only_tried"] is True and entries[-1]["at"] == "2026-11-01T05:00:00Z"


@pytest.mark.parametrize("group, actions", [
    ("posts", ["target_claimed", "generation.source_superseded", "post.created"]), ("data", ["etl.trigger"]),
    ("people", ["newsletter.opened", "users.update_roles"]),
    ("settings", ["connection.publishing_access_verified", "controls.updated"])])
def test_the_filters(filled, group, actions):
    assert [row["action"] for row in read(filled, group=group)["entries"]] == actions


@pytest.mark.parametrize("size", [1, 2, 3, 4, 100])
def test_page_by_page_is_the_whole_list(people, size):  # noqa: F811
    """Several share one moment, across both lists, so a page can end in the middle of them."""
    people.db.add_all([own("etl.trigger", minutes) for minutes in (0, 0, 0, 1, 2)]
                      + [posting("post.created", minutes) for minutes in (0, 0, 1, 1, 3)])
    people.db.commit()
    whole, seen, older = [row["key"] for row in read(people, limit=100)["entries"]], [], None
    while True:
        page = read(people, limit=size, **({"before": older} if older else {}))
        seen += [row["key"] for row in page["entries"]]
        older = page["older"]
        if older is None:
            break
    assert seen == whole and len(set(whole)) == 10


def test_asking_for_drafts_is_one_line(people):  # noqa: F811
    people.db.add_all([posting(action, 1, request_id="asked") for action in
                       ("generation.detected", "generation.baseline", *["generation.draft_created"] * 3)])
    people.db.add(posting("generation.draft_created", 2, "pipeline", None, request_id="etl-generation:1"))
    people.db.commit()
    assert [(row["action"], row["drafts"]) for row in read(people)["entries"]] == [
        ("generation.draft_created", None), ("generation.detected", 3)]


def alert(minutes, outcome, key="site-down:1", event="site_down"):
    return AdminAuditLog(actor_id="auditgava", actor_email=None, action="alerts.sent", target_type="alert", target_id=key,
                         payload={"event": event, "outcome": outcome, "items": ["1"]} if outcome else {},
                         created_at=(START + timedelta(minutes=minutes)).replace(tzinfo=None))


@pytest.fixture
def alerts(people, monkeypatch):  # noqa: F811
    """Read as the server does once it lets an alert's own fields through."""
    from services import admin_history
    monkeypatch.setattr(admin_history, "safe_audit_payload", lambda action, payload: dict(payload))

    def shown(*rows, **query):
        people.db.add_all(rows)
        people.db.commit()
        return [(row["who"], row["alert"], row["alert_outcome"]) for row in read(people, **query)["entries"]]
    return shown


def test_the_site_wrote_it_and_one_email_is_one_line(alerts):
    assert alerts(alert(0, "sending"), alert(1, "sent")) == [("site", "site_down", "sent")]


def test_an_email_that_never_arrived_still_shows(alerts):
    """Another email's answer, or an earlier one, says nothing about this one."""
    assert alerts(alert(0, "sent"), alert(1, "sending"), alert(2, "sent", "morning:1", "morning"),
                  alert(3, "not_sent", "site-back:1", "site_back"), alert(4, None)) == [
        ("site", None, None), ("site", "site_back", "not_sent"), ("site", "morning", "sent"),
        ("site", "site_down", "sending"), ("site", "site_down", "sent")]


def test_the_left_out_line_takes_no_room_on_a_page(alerts, people):  # noqa: F811
    alerts(*[alert(2 * n + done, outcome, f"morning:{n}", "morning") for n in range(3) for done, outcome in enumerate(("sending", "sent"))])
    page = read(people, limit=2, group="settings")
    last = read(people, limit=2, group="settings", before=page["older"])
    assert [len(page["entries"]), len(last["entries"]), last["older"]] == [2, 1, None]


@pytest.mark.parametrize("payload", [{}, {"event": ["x"], "outcome": ["sent"]}, {"event": "a@example.com", "outcome": "a@example.com"}])
def test_an_alert_that_says_nothing_we_know_is_unknown(alerts, payload):
    row = alert(0, "sent")
    row.payload = payload
    assert alerts(row) == [("site", None, None)]


def test_an_alert_before_its_fields_are_let_through(people):  # noqa: F811
    """Whatever the audit policy keeps, the line shows, and says it was the site."""
    people.db.add_all([alert(0, "sending"), alert(1, "sent")])
    people.db.commit()
    [row] = read(people)["entries"]
    assert row["who"] == "site" and row["alert_outcome"] in (None, "sent")


def test_no_address_in_full_and_no_stored_details(people):  # noqa: F811
    post = SocialPost(id=uuid4(), title="A post", content_type="general", editorial_state="draft")
    people.db.add(post)
    people.db.flush()
    people.db.add_all([
        own("users.delete", 0, target_type="user", target_id=READER, payload={"deleted_email": "amina@example.com"}),
        own("users.send_reset", 1, payload={"email": "amina@example.com", "token": "hunter2"}),
        posting("post.rejected", 2, post_id=post.id, reason="amina@example.com asked for it")])
    people.db.commit()
    answer = people.ask(FIRST, "GET", HISTORY)
    assert "amina" not in answer.text and "first@" not in answer.text and "hunter2" not in answer.text
    rejected, reset, deleted = answer.json()["entries"]
    assert rejected["reason"] == "a••••@example.com asked for it" and rejected["post_id"] == str(post.id)
    assert reset["about"] == deleted["about"] == "a••••@example.com" and deleted["person_id"] is None


def test_what_was_done_to_a_source_says_which_one(people):  # noqa: F811
    people.db.add_all([
        own("sources.try_asked", 0, target_type="source", target_id="pending_bills", payload={"run": "0f"}),
        own("sources.night_off", 1, target_type="source", target_id="<script>")])
    people.db.commit()
    odd, tried = read(people, group="data")["entries"]
    assert tried["about"] == "pending_bills" and odd["about"] is None
    assert "0f" not in str(tried)


@pytest.mark.parametrize("query", ["group=secrets", "limit=0", "limit=101", "before=x", "before=2026-11-01T05:00:00~admin~1",
                                   "before=2026-11-01T05:00:00%2B00:00~admin~0", "before=2026-11-01T05:00:00%2B00:00~other~1",
                                   "before=2026-11-01T05:00:00%2B00:00~posting~1"])
def test_bad_questions(people, query):  # noqa: F811
    assert people.ask(FIRST, "GET", f"{HISTORY}?{query}").status_code == 422


def test_one_list_that_fails_is_never_shown_as_all_there_is(filled, monkeypatch):
    from services import admin_history
    monkeypatch.setattr(admin_history, "SocialAuditEvent", object())
    assert filled.ask(FIRST, "GET", HISTORY).status_code == 503
