"""Approving while posting is off sends nothing, even after the sender runs."""
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from social.contracts import ApprovePlanCommand, CapabilitySet, CreatePost, QueueWaitingCommand
from social.models import SocialAccount, SocialControls
from social.service import SocialService
from test_queue_postgres import engine, intent, repository


def approve(engine, plan):
    capability = CapabilitySet(eligible=True, supported_formats=("text",), feature_states={"publishing": "supported"},
                               price_class="free", adapter_available=True, provider_api_version="fake-v1",
                               granted_scopes=("publish",), required_scopes=("publish",))
    account = uuid4()
    with Session(engine) as db, db.begin():
        db.add(SocialControls(id=1, publishing_enabled=False))
        db.add(SocialAccount(id=account, platform="facebook", api_product="fake", connection_method="fixture",
                             external_account_id="1", display_name="Test page", connection_state="connected",
                             granted_scopes=["publish"], publishing_enabled=True,
                             capability_snapshot=capability.model_dump(mode="json")))
    body = CreatePost.model_validate({"title": "Nairobi", "document": {"master": {"text": "Nairobi owes KES 86.9 billion."},
                                                                       "targets": [{"account_id": str(account), "format": "text"}]}})
    post = command(engine, body, lambda svc: svc.create(body))
    yes = ApprovePlanCommand.model_validate({"expected_version": post["version"], "revision_id": post["revision_id"], "plan": plan})
    return command(engine, yes, lambda svc: svc.approve(UUID(post["id"]), yes))


def command(engine, body, action):
    with Session(engine, expire_on_commit=False) as db:
        svc = SocialService(db, available_adapters=("facebook",))
        return svc.command(actor=uuid4(), route=str(uuid4()), key=uuid4(), body=body.model_dump(mode="json"), request_id=uuid4(),
                           action=lambda: action(svc))[1]


def sent(engine):
    with engine.connect() as conn:
        return conn.execute(text("SELECT state, submit_count, lease_epoch, next_action_at FROM social_post_targets")).all(), \
            conn.execute(text("SELECT count(*) FROM social_publish_attempts")).scalar()


def soon():
    local = datetime.now(timezone.utc) + timedelta(hours=3, minutes=5)
    return {"when": "at", "schedule": {"local_time": local.replace(tzinfo=None).isoformat(), "timezone": "Africa/Nairobi", "utc_offset": "+03:00"}}


@pytest.mark.parametrize("plan", [{"when": "now"}, None], ids=["right away", "at a time"])
def test_the_sender_finds_nothing_to_send(engine, plan):
    approve(engine, plan or soon())
    repo = repository(engine)
    for _ in range(3):
        assert repo.claim_due() == []
    assert sent(engine) == ([("ready", 0, 0, None)], 0)
    # Its time passes, and somebody turns posting on without confirming any post: still nothing.
    with engine.begin() as conn:
        conn.execute(text("UPDATE social_publications SET scheduled_for=now()-interval '1 hour' WHERE scheduled_for IS NOT NULL"))
        conn.execute(text("UPDATE social_controls SET publishing_enabled=true"))
    for _ in range(3):
        assert repo.claim_due() == []
    assert sent(engine) == ([("ready", 0, 0, None)], 0)


def test_the_sender_takes_it_once_it_is_confirmed(engine):
    """The test above has to be able to fail: the same post is claimed after ``queue_waiting``."""
    post = approve(engine, {"when": "now"})
    with engine.begin() as conn:
        conn.execute(text("UPDATE social_controls SET publishing_enabled=true"))
    body = QueueWaitingCommand(expected_version=post["version"], publication_id=post["publication"]["id"], right_away=True,
                               expected_publication_version=post["publication"]["version"], reason="Posting was turned on")
    command(engine, body, lambda svc: svc.queue_waiting(UUID(post["id"]), body))
    claims = repository(engine).claim_due()
    assert [claim.target_id for claim in claims] == [post["targets"][0]["id"]]
