"""Approve now, post later: with posting off a plan is kept and nothing is queued."""
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select

from social.contracts import ApprovePlanCommand, CreatePost, PatchPost, QueueWaitingCommand, RejectCommand, ResumeCommand, VersionCommand
from social.models import SocialAuditEvent, SocialControls, SocialPostTarget, SocialPublication
from social.service import SocialError, SocialService, utc
from test_api_admin import key, make_client
from test_domain_commands import enable, make
from test_domain_support import account, call, db, draft_body

REASON = "Posting was turned on"


def nairobi(days=2, hour=18, minute=0):
    local = (datetime.now(timezone.utc) + timedelta(days=days)).replace(hour=hour, minute=minute, second=0, microsecond=0, tzinfo=None)
    return {"local_time": local.isoformat(), "timezone": "Africa/Nairobi", "utc_offset": "+03:00"}


def approve(db, post, plan=None, **more):
    body = ApprovePlanCommand.model_validate({"expected_version": post["version"], "revision_id": post["revision_id"],
                                              **({"plan": plan} if plan else {}), **more})
    return call(db, body, lambda s: s.approve(UUID(post["id"]), body), route="approve")[1]


def stored(db, post):
    db.expire_all()
    publication = db.scalar(select(SocialPublication).where(SocialPublication.post_id == UUID(post["id"]), SocialPublication.revoked_at.is_(None)))
    return publication, list(db.scalars(select(SocialPostTarget).where(SocialPostTarget.publication_id == publication.id)))


def listed(db, name):
    db.rollback()
    return [post["id"] for post in SocialService(db).posts(delivery_filter=name)["posts"]]


@pytest.mark.parametrize("plan", [{"when": "now"}, {"when": "at", "schedule": nairobi()}])
def test_with_posting_off_a_plan_is_kept_and_nothing_is_queued(db, plan):
    post = make(db, (account(db),))
    answer = approve(db, post, plan)
    publication, targets = stored(db, post)
    assert answer["editorial_state"] == "approved" and answer["waiting"] is True and answer["delivery_status"] == "not_requested"
    assert publication.dispatch_requested_at is None and publication.start_deadline is None
    assert [(t.state, t.next_action, t.next_action_at) for t in targets] == [("ready", None, None)]
    if plan["when"] == "now":
        assert (publication.scheduled_for, publication.schedule_timezone, publication.requested_local_time) == (None, None, None)
    else:
        local = datetime.fromisoformat(plan["schedule"]["local_time"])
        assert utc(publication.scheduled_for) == (local - timedelta(hours=3)).replace(tzinfo=timezone.utc)
        assert answer["publication"]["schedule_timezone"] == "Africa/Nairobi"
        assert answer["publication"]["requested_local_time"] == plan["schedule"]["local_time"]
    db.rollback()
    saved = db.scalar(select(SocialAuditEvent).where(SocialAuditEvent.action == "post.plan_saved"))
    assert saved.details["publication_id"] == str(publication.id)
    assert listed(db, "waiting") == [post["id"]]


@pytest.mark.parametrize("plan, status", [({"when": "now"}, "queued"), ({"when": "at", "schedule": nairobi()}, "scheduled")])
def test_with_posting_on_it_is_queued_through_todays_gates(db, plan, status):
    row = account(db)
    enable(db)
    post = make(db, (row,))
    answer = approve(db, post, plan)
    publication, targets = stored(db, post)
    assert answer["delivery_status"] == status and answer["waiting"] is False
    assert publication.dispatch_requested_at is not None and [t.state for t in targets] == ["queued"]
    assert listed(db, "waiting") == []


def test_approving_without_a_plan_is_as_before(db):
    enable(db)
    post = make(db, (account(db),))
    approve(db, post)
    publication, targets = stored(db, post)
    assert publication.dispatch_requested_at is None and [t.state for t in targets] == ["ready"]


@pytest.mark.parametrize("posting_on", [True, False])
def test_every_gate_still_stands(db, posting_on):
    row = account(db)
    if posting_on:
        enable(db)
    sensitive = CreatePost.model_validate({**draft_body((row,)).model_dump(mode="json"), "content_type": "audit_finding",
                                           "references": [{"url": "https://oagkenya.go.ke/a"}]})
    for body, more, code in (
        (sensitive, {}, "REVIEW_ATTESTATION_REQUIRED"),
        (sensitive, {"review_attestation": {"facts_checked": True, "sources_checked": False}}, "REVIEW_ATTESTATION_REQUIRED"),
        (draft_body(()), {}, "TARGET_VALIDATION_FAILED"),
    ):
        post = call(db, body, lambda s: s.create(body), route="create", status=201)[1]
        with pytest.raises(SocialError, match=code):
            approve(db, post, {"when": "now"}, **more)
    post = make(db, (row,))
    past = {**nairobi(), "local_time": "2026-01-01T18:00:00"}
    for schedule in (past, {**nairobi(), "utc_offset": "+02:00"}):
        with pytest.raises(SocialError, match="INVALID_SCHEDULE_TIME"):
            approve(db, post, {"when": "at", "schedule": schedule})
    assert db.scalar(select(SocialPublication.id)) is None, "a refused plan must not leave an approval behind"


def test_a_warning_has_to_be_seen_before_a_plan_is_kept(db, monkeypatch):
    import social.service as service
    from social.contracts import ValidationIssue
    real = service.validate_document

    def with_a_warning(*args):
        result = real(*args)
        return result.model_copy(update={"warnings": (ValidationIssue(code="ALT_TEXT_MISSING", field="media", message="Describe it"),)})
    monkeypatch.setattr(service, "validate_document", with_a_warning)
    post = make(db, (account(db),))
    with pytest.raises(SocialError, match="WARNINGS_NOT_ACKNOWLEDGED"):
        approve(db, post, {"when": "now"})
    assert approve(db, post, {"when": "now"}, acknowledged_warning_codes=["ALT_TEXT_MISSING"])["waiting"] is True


def test_the_plan_can_change_while_it_waits(db):
    post = make(db, (account(db),))
    first = approve(db, post, {"when": "at", "schedule": nairobi()})
    again = approve(db, first, {"when": "now"})
    assert again["publication"]["scheduled_for"] is None and again["waiting"] is True
    assert again["publication"]["id"] == first["publication"]["id"]
    assert again["publication"]["version"] == first["publication"]["version"] + 1


def test_a_queued_post_is_not_turned_back_into_a_waiting_one(db):
    row = account(db)
    enable(db)
    queued = approve(db, make(db, (row,)), {"when": "at", "schedule": nairobi()})
    db.rollback()
    with db.begin():
        db.get(SocialControls, 1).publishing_enabled = False
    with pytest.raises(SocialError, match="INVALID_STATE"):
        approve(db, queued, {"when": "now"})
    assert stored(db, queued)[1][0].state == "queued"


# ── When posting is turned on ────────────────────────────────────────────────

def queue(db, post, **more):
    publication = post["publication"]
    body = QueueWaitingCommand(expected_version=post["version"], publication_id=publication["id"],
                               expected_publication_version=publication["version"], reason=REASON, **more)
    return call(db, body, lambda s: s.queue_waiting(UUID(post["id"]), body), route="queue")[1]


def test_a_waiting_post_keeps_its_own_time(db):
    plan = {"when": "at", "schedule": nairobi()}
    post = approve(db, make(db, (account(db),)), plan)
    with pytest.raises(SocialError, match="PUBLISHING_PAUSED"):
        queue(db, post)
    enable(db)
    queued = queue(db, post)
    assert queued["delivery_status"] == "scheduled" and queued["waiting"] is False
    for name in ("scheduled_for", "schedule_timezone", "requested_local_time"):
        assert queued["publication"][name] == post["publication"][name]
    assert listed(db, "waiting") == []
    with pytest.raises(SocialError, match="INVALID_STATE"):
        queue(db, queued)


@pytest.mark.parametrize("late", [True, False])
def test_nothing_goes_right_away_unless_that_was_confirmed(db, late):
    post = approve(db, make(db, (account(db),)), {"when": "at", "schedule": nairobi()} if late else {"when": "now"})
    enable(db)
    if late:
        db.rollback()
        with db.begin():
            db.scalar(select(SocialPublication)).scheduled_for = datetime.now(timezone.utc) - timedelta(hours=5)
    with pytest.raises(SocialError, match="RIGHT_AWAY_NOT_CONFIRMED"):
        queue(db, post)
    assert stored(db, post)[0].dispatch_requested_at is None
    db.rollback()
    queued = queue(db, post, right_away=True)
    assert queued["delivery_status"] == "queued" and stored(db, post)[1][0].next_action_at is not None


def test_a_cancelled_or_changed_post_no_longer_waits(db):
    row = account(db)
    cancelled, changed = (approve(db, make(db, (row,)), {"when": "now"}) for _ in range(2))
    body = VersionCommand(expected_version=cancelled["version"])
    call(db, body, lambda s: s.cancel(UUID(cancelled["id"]), body), route="cancel")
    edit = PatchPost(expected_version=changed["version"], title="Another title")
    call(db, edit, lambda s: s.patch(UUID(changed["id"]), edit), route="patch")
    assert listed(db, "waiting") == []
    enable(db)
    with pytest.raises(SocialError):
        queue(db, {**cancelled, "version": cancelled["version"] + 1}, right_away=True)


def test_resuming_a_plan_keeps_its_time_zone(db):
    post = approve(db, make(db, (account(db),)), {"when": "at", "schedule": nairobi()})
    body = VersionCommand(expected_version=post["version"])
    cancelled = call(db, body, lambda s: s.cancel(UUID(post["id"]), body), route="cancel")[1]
    enable(db)
    again = ResumeCommand(expected_version=cancelled["version"], revision_id=cancelled["revision_id"], reason="It was cancelled by mistake")
    call(db, again, lambda s: s.resume(UUID(post["id"]), again), route="resume", status=202)
    assert stored(db, post)[0].schedule_timezone == "Africa/Nairobi"


# ── Saved and sent for a check in one step ───────────────────────────────────

def test_save_for_later_sends_it_to_be_checked(db):
    client = make_client(db.bind, adapters=("facebook",))
    base = "/api/v1/admin/social/posts"
    body = {**draft_body((account(db),)).model_dump(mode="json"), "for_check": True}
    created = client.post(base, json=body, headers=key())
    assert created.status_code == 201 and created.json()["editorial_state"] == "pending_review"
    post = created.json()
    plain = client.patch(f"{base}/{post['id']}", json={"expected_version": post["version"], "title": "A"}, headers=key()).json()
    assert plain["editorial_state"] == "draft"
    back = client.patch(f"{base}/{post['id']}", json={"expected_version": plain["version"], "title": "B", "for_check": True}, headers=key()).json()
    assert back["editorial_state"] == "pending_review" and back["version"] == plain["version"] + 1
    nothing = client.patch(f"{base}/{post['id']}", json={"expected_version": back["version"], "for_check": True}, headers=key())
    assert nothing.status_code == 422


def test_approving_with_a_plan_over_http(db):
    client = make_client(db.bind, adapters=("facebook",))
    base = "/api/v1/admin/social/posts"
    post = client.post(base, json=draft_body((account(db),)).model_dump(mode="json"), headers=key()).json()
    send = lambda plan: client.post(f"{base}/{post['id']}/approve", headers=key(), json={
        "expected_version": post["version"], "revision_id": post["revision_id"], "plan": plan})
    for wrong in ({"when": "later"}, {"when": "at"}, {"when": "now", "schedule": nairobi()}):
        assert send(wrong).status_code == 422
    answer = send({"when": "at", "schedule": nairobi()})
    assert answer.status_code == 200 and answer.json()["waiting"] is True
    assert [p["id"] for p in client.get(base, params={"delivery_filter": "waiting"}).json()["posts"]] == [post["id"]]


def test_dropped_and_unfinished_posts_are_the_old_ones(db):
    waiting, unfinished, dropped = (make(db, (account(db),)) for _ in range(3))
    for post in (waiting, dropped):
        body = VersionCommand(expected_version=post["version"])
        call(db, body, lambda s, post=post, body=body: s.submit(UUID(post["id"]), body), route="submit")
    body = RejectCommand(expected_version=dropped["version"] + 1, reason="It doesn’t say anything new")
    call(db, body, lambda s: s.reject(UUID(dropped["id"]), body), route="reject")
    assert set(listed(db, "old")) == {unfinished["id"], dropped["id"]}
    # It can be brought back.
    body = VersionCommand(expected_version=dropped["version"] + 2)
    assert call(db, body, lambda s: s.submit(UUID(dropped["id"]), body), route="submit")[1]["editorial_state"] == "pending_review"
    assert listed(db, "old") == [unfinished["id"]]
