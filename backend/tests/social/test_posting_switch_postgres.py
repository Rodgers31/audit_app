"""The real sender, on PostgreSQL: it takes what was ticked, and nothing after posting is turned off.

Run only with an explicitly supplied LOCAL SOCIAL_WORKER_TEST_DATABASE_URL.
"""
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

import posting_support  # noqa: F401  (gives the service its queue_waiting until card 4's is here)
from social.contracts import ApproveCommand, CapabilitySet, CreatePost
from social.models import SocialAccount
from social.posting_switch import Confirmed, TurnOff, TurnOn, posting, turn_off, turn_on
from social.service import SocialService
from test_queue_postgres import engine, repository  # noqa: F401


def command(engine, body, action):
    with Session(engine, expire_on_commit=False) as db:
        svc = SocialService(db, available_adapters=('facebook',))
        return svc.command(actor=uuid4(), route=str(uuid4()), key=uuid4(), body=body.model_dump(mode='json'), request_id=uuid4(), action=lambda: action(svc))[1]


@pytest.fixture
def posts(engine):
    capability = CapabilitySet(eligible=True, supported_formats=('text',), feature_states={'publishing': 'supported'}, price_class='free',
                               adapter_available=True, provider_api_version='fake-v1', granted_scopes=('publish',), required_scopes=('publish',))
    account = uuid4()
    with Session(engine) as db, db.begin():
        db.add(SocialAccount(id=account, platform='facebook', api_product='fake', connection_method='fixture', external_account_id='1', display_name='Test page',
                             connection_state='connected', granted_scopes=['publish'], publishing_enabled=True, capability_snapshot=capability.model_dump(mode='json')))
    found = []
    for title in ('One', 'Two', 'Three'):
        body = CreatePost.model_validate({'title': title, 'document': {'master': {'text': title}, 'targets': [{'account_id': str(account), 'format': 'text'}]}})
        post = command(engine, body, lambda svc: svc.create(body))
        yes = ApproveCommand(expected_version=post['version'], revision_id=post['revision_id'])
        command(engine, yes, lambda svc: svc.approve(UUID(post['id']), yes))
        found.append(post['id'])
    return found


def on(engine, *posts):
    with Session(engine) as db:
        seen = posting(SocialService(db, available_adapters=('facebook',)))
    body = TurnOn(expected_controls_version=seen['controls_version'], list_token=seen['list_token'], posts=[Confirmed(post_id=p, right_away=True) for p in posts])
    return command(engine, body, lambda svc: turn_on(svc, body))


def off(engine):
    return command(engine, TurnOff(), turn_off)


def taken(engine):
    sender = repository(engine)
    ids = [claim.publication_id for _ in range(4) for claim in sender.claim_due()]
    with engine.connect() as conn:
        return sorted(conn.execute(text('SELECT post_id::text FROM social_publications WHERE id::text = ANY(:ids)'), {'ids': ids}).scalars())


def test_the_sender_takes_the_two_that_were_ticked(engine, posts):
    assert taken(engine) == []
    on(engine, *posts[:2])
    assert taken(engine) == sorted(posts[:2])
    assert taken(engine) == []


def test_off_leaves_the_sender_nothing_then_or_when_it_is_on_again(engine, posts):
    on(engine, *posts)
    assert sorted(off(engine)['held_back']) == sorted(posts)
    assert taken(engine) == []
    on(engine)
    assert taken(engine) == []
    with engine.connect() as conn:
        assert conn.execute(text('SELECT count(*) FROM social_publish_attempts')).scalar() == 0


def test_one_the_sender_already_took_is_shown_as_started(engine, posts):
    on(engine, posts[0])
    assert taken(engine) == [posts[0]]
    answer = off(engine)
    assert answer['held_back'] == [] and [row['title'] for row in answer['started']] == ['One']
    assert {row['title'] for row in answer['waiting']} == {'Two', 'Three'}
