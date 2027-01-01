"""The posting switch: what would go out is what the owner saw, and nothing else."""
from dataclasses import replace
from datetime import timedelta
from uuid import uuid4

import pytest
from sqlalchemy import event, select

from admin_gate import refusals
from posting_support import states, stored, waiting_post
from services import post_figures
from social.api import router
from social.models import SocialAccount, SocialAuditEvent, SocialControls, SocialMediaAsset, SocialWorkerHeartbeat
from social.posting_switch import Confirmed, Move, TurnOff, TurnOn, move, posting, send_waiting, turn_off, turn_on
from social.service import SocialError, SocialService, iso
from test_api_admin import key, make_client
from test_domain_support import ACTOR, account, call
from test_media_support import media, media_db

ADAPTERS = ('facebook', 'instagram')


@pytest.fixture
def db(media_db):
    return media_db


def read(db):
    db.rollback()
    return posting(SocialService(db, available_adapters=ADAPTERS))


def on(db, seen, *posts, right_away=True):
    body = TurnOn(expected_controls_version=seen['controls_version'], list_token=seen['list_token'],
                  posts=[Confirmed(post_id=post, right_away=right_away) for post in posts])
    return call(db, body, lambda s: turn_on(s, body), route='on', adapters=ADAPTERS)[1]


def off(db):
    body = TurnOff()
    return call(db, body, turn_off, route='off', adapters=ADAPTERS)[1]


def test_three_wait_two_are_confirmed_and_only_two_are_queued(db):
    page = account(db)
    first, second, third = (waiting_post(db, (page,), title, hours) for title, hours in (('One', None), ('Two', 48), ('Three', None)))
    seen = read(db)
    assert seen['on'] is False
    assert {(post['title'], post['right_away']) for post in seen['waiting']} == {('One', True), ('Two', False), ('Three', True)}
    assert all(post['platforms'] == ('Facebook',) and post['problem'] is None for post in seen['waiting'])
    planned = stored(db, second)[0].scheduled_for

    answer = on(db, seen, first, second)
    assert answer['on'] is True and answer['queued'] == [str(first), str(second)]
    assert states(db, first, second, third) == [['queued'], ['queued'], ['ready']]
    assert stored(db, second)[0].scheduled_for == planned, 'its own time was kept'
    assert stored(db, third)[0].dispatch_requested_at is None


def undescribed(db):
    """A picture with no words for people who can't see it. The check warns about it."""
    row = SocialMediaAsset(id=uuid4(), storage_provider='fixture', bucket='fixture', storage_key=str(uuid4()), original_filename='market.jpg',
                           mime_type='image/jpeg', byte_size=100, sha256='a' * 64, width=1080, height=1080, state='ready', created_by=ACTOR)
    db.add(row)
    db.commit()
    return row.id


NO_DESCRIPTION = {'code': 'ALT_TEXT_MISSING', 'text': 'Its picture has no description for blind readers.'}


@pytest.mark.parametrize('later', [False, True])
def test_a_warning_is_shown_in_plain_words_and_has_to_be_agreed_to(db, later):
    page = account(db)
    if later:
        on(db, read(db))
    post = waiting_post(db, (page,), picture=undescribed(db))
    seen = read(db)
    assert seen['waiting'][0]['warnings'] == (NO_DESCRIPTION,) and seen['waiting'][0]['problem'] is None
    action = send_waiting if later else turn_on

    def send(agreed):
        body = TurnOn(expected_controls_version=seen['controls_version'], list_token=seen['list_token'],
                      posts=[Confirmed(post_id=post, right_away=True, agreed_warnings=agreed)])
        return call(db, body, lambda s: action(s, body), route='switch', adapters=ADAPTERS)[1]
    for agreed in ((), ('SOMETHING_ELSE',)):
        with pytest.raises(SocialError, match='WARNINGS_NOT_ACKNOWLEDGED'):
            send(agreed)
    assert states(db, post) == [['ready']] and read(db)['on'] is later, 'nothing was changed'
    assert send(('ALT_TEXT_MISSING',))['queued'] == [str(post)]
    assert states(db, post) == [['queued']]


NO_FIGURE = {'code': 'FIGURE_NOT_FOUND', 'text': 'We can’t find its figure on the site now. Check it in the report first.'}


def bills():
    return next(figure for figure in post_figures._from_files() if figure.public['key'] == 'county-unpaid-bills:nairobi:2025/26')


def release(monkeypatch, old, amount=None):
    """The next release of the site: the figure is gone, or says another amount."""
    left = [figure for figure in post_figures._from_files() if figure is not old]
    if amount:
        left.append(replace(old, marks=(old.marks[0], amount)))
    monkeypatch.setattr(post_figures, '_from_files', lambda: tuple(left))


def test_a_post_whose_figure_is_still_on_the_site_has_no_warning(db):
    figure = bills().public
    waiting_post(db, (account(db),), words=figure['words'], report=figure['source']['url'])
    assert [(post['problem'], post['warnings']) for post in read(db)['waiting']] == [(None, ())]


@pytest.mark.parametrize('later', [False, True])
@pytest.mark.parametrize('amount', [None, 'KES 91.4 billion'])
def test_a_post_whose_figure_is_gone_or_changed_goes_only_when_that_is_agreed_to(db, monkeypatch, amount, later):
    page, old = account(db), bills()
    if later:
        on(db, read(db))
    post = waiting_post(db, (page,), words=old.public['words'], report=old.public['source']['url'])
    release(monkeypatch, old, amount)
    seen = read(db)
    assert [(post['problem'], post['warnings']) for post in seen['waiting']] == [(None, (NO_FIGURE,))]

    def send(*agreed):
        body = TurnOn(expected_controls_version=seen['controls_version'], list_token=seen['list_token'],
                      posts=[Confirmed(post_id=post, right_away=True, agreed_warnings=agreed)])
        return call(db, body, lambda s: (send_waiting if later else turn_on)(s, body), route='switch', adapters=ADAPTERS)[1]
    with pytest.raises(SocialError, match='WARNINGS_NOT_ACKNOWLEDGED'):
        send()
    assert states(db, post) == [['ready']] and read(db)['on'] is later, 'nothing was changed'
    assert send('FIGURE_NOT_FOUND')['queued'] == [str(post)]
    assert states(db, post) == [['queued']]


def test_a_figure_that_changed_while_the_list_was_open_is_not_sent(db, monkeypatch):
    old = bills()
    post = waiting_post(db, (account(db),), words=old.public['words'], report=old.public['source']['url'])
    seen = read(db)
    release(monkeypatch, old, 'KES 91.4 billion')
    with pytest.raises(SocialError, match='LIST_CHANGED'):
        on(db, seen, post)
    assert states(db, post) == [['ready']] and read(db)['on'] is False


@pytest.mark.parametrize('words, report', [
    ('The Controller of Budget’s report for 2025/26 is out.', 'https://cob.go.ke/report.pdf'),
    ('Nairobi County owes KES 1 billion.', None),
])
def test_a_post_with_no_amount_or_no_report_has_no_such_warning(db, words, report):
    waiting_post(db, (account(db),), words=words, report=report)
    assert read(db)['waiting'][0]['warnings'] == ()


def test_findings_that_cant_be_read_undo_nothing_while_posting_is_turned_on(db, monkeypatch):
    """The findings are read in the middle of it. Undoing the whole session there would let go of its locks."""
    def fail(asked, **more):
        raise RuntimeError('the findings are away')
    monkeypatch.setattr(post_figures.audit_records, 'findings', fail)
    post_figures.forget()
    post = waiting_post(db, (account(db),), words='Kakamega County’s health projects worth KES 6.85B have stopped.', report='https://www.oagkenya.go.ke/report.pdf')
    seen = read(db)
    assert seen['waiting'][0]['warnings'] == (NO_FIGURE,)
    undone = []
    event.listen(db.get_bind(), 'rollback', undone.append)
    body = TurnOn(expected_controls_version=seen['controls_version'], list_token=seen['list_token'],
                  posts=[Confirmed(post_id=post, right_away=True, agreed_warnings=('FIGURE_NOT_FOUND',))])
    db.rollback(); undone.clear()
    assert call(db, body, lambda s: turn_on(s, body), route='on', adapters=ADAPTERS)[1]['queued'] == [str(post)]
    assert undone == [] and states(db, post) == [['queued']]


def test_a_warning_we_have_no_words_for_is_still_shown():
    from social.posting_switch import _warnings
    assert _warnings(['NEW_ONE']) == (dict(code='NEW_ONE', text='Something about it needs a look. Open the post to read it.'),)


def test_one_left_waiting_can_be_sent_later(db):
    page = account(db)
    first, second, third = (waiting_post(db, (page,), title) for title in ('One', 'Two', 'Three'))
    on(db, read(db), first)
    seen = read(db)
    assert {post['title'] for post in seen['waiting']} == {'Two', 'Three'}, 'one already in the queue no longer waits'
    body = TurnOn(expected_controls_version=seen['controls_version'], list_token=seen['list_token'], posts=[Confirmed(post_id=third, right_away=True)])
    assert call(db, body, lambda s: send_waiting(s, body), route='send', adapters=ADAPTERS)[1]['queued'] == [str(third)]
    assert states(db, first, second, third) == [['queued'], ['ready'], ['queued']]


def test_nothing_is_sent_later_while_posting_is_off(db):
    post = waiting_post(db, (account(db),))
    seen = read(db)
    body = TurnOn(expected_controls_version=seen['controls_version'], list_token=seen['list_token'], posts=[Confirmed(post_id=post, right_away=True)])
    with pytest.raises(SocialError, match='PUBLISHING_PAUSED'):
        call(db, body, lambda s: send_waiting(s, body), route='send', adapters=ADAPTERS)
    assert states(db, post) == [['ready']]


def test_turning_it_on_with_nothing_ticked_queues_nothing(db):
    post = waiting_post(db, (account(db),))
    assert on(db, read(db))['queued'] == []
    assert states(db, post) == [['ready']]


def test_off_takes_back_what_was_scheduled_and_on_again_sends_none_of_it(db):
    page = account(db)
    later, now = waiting_post(db, (page,), 'Later', 48), waiting_post(db, (page,), 'Now')
    on(db, read(db), later, now)
    planned = stored(db, later)[0].scheduled_for
    answer = off(db)
    assert answer['on'] is False and set(answer['held_back']) == {str(later), str(now)}
    for post in (later, now):
        publication, targets = stored(db, post)
        assert publication.dispatch_requested_at is None and publication.start_deadline is None and publication.retry_deadline is None
        assert [(t.state, t.next_action, t.next_action_at) for t in targets] == [('ready', None, None)]
    assert stored(db, later)[0].scheduled_for == planned
    assert {post['title']: post['right_away'] for post in answer['waiting']} == {'Later': False, 'Now': True}
    on(db, read(db))
    assert states(db, later, now) == [['ready'], ['ready']]
    db.rollback()
    assert [e.action for e in db.scalars(select(SocialAuditEvent)) if e.action == 'post.held_back'] == ['post.held_back'] * 2


def test_a_post_left_queued_by_the_old_controls_cannot_ride_along(db):
    """The old settings page only flipped the flag. Its queued posts used to go out when it was flipped back."""
    post = waiting_post(db, (account(db),), 'Old one', 48)
    on(db, read(db), post)
    db.rollback()
    with db.begin():
        db.get(SocialControls, 1).publishing_enabled = False
    seen = read(db)
    assert [row['title'] for row in seen['waiting']] == ['Old one']
    on(db, seen)
    assert states(db, post) == [['ready']]


def test_off_is_never_refused(db):
    assert off(db)['on'] is False
    assert off(db)['on'] is False


def test_a_post_that_had_started_is_shown_and_left_to_the_sender(db):
    post = waiting_post(db, (account(db),), 'Half way')
    on(db, read(db), post)
    db.rollback()
    with db.begin():
        target = stored_target(db, post)
        target.state, target.submit_count = 'processing', 1
    answer = off(db)
    assert answer['held_back'] == [] and answer['waiting'] == []
    assert [(row['title'], row['platforms']) for row in answer['started']] == [('Half way', ('Facebook',))]
    assert states(db, post) == [['processing']]


def stored_target(db, post):
    from social.models import SocialPostTarget, SocialPublication
    return db.scalar(select(SocialPostTarget).join(SocialPublication, SocialPublication.id == SocialPostTarget.publication_id).where(SocialPublication.post_id == post))


@pytest.mark.parametrize('change', ['another post', 'its time passed', 'somebody turned it on'])
def test_a_list_that_changed_is_refused(db, change):
    page = account(db)
    post = waiting_post(db, (page,), 'Seen', 48)
    seen = read(db)
    code = 'LIST_CHANGED'
    if change == 'another post':
        waiting_post(db, (page,), 'Not seen')
    elif change == 'its time passed':
        db.rollback()
        publication = stored(db, post)[0]
        publication.scheduled_for -= timedelta(hours=49); db.commit()
    else:
        on(db, seen); code = 'VERSION_CONFLICT'
    with pytest.raises(SocialError, match=code):
        on(db, seen, post)
    assert states(db, post) == [['ready']]


def test_right_away_has_to_be_agreed_to(db):
    post = waiting_post(db, (account(db),), 'Late', -5)
    seen = read(db)
    assert seen['waiting'][0]['right_away'] is True and seen['waiting'][0]['planned_for'] is not None
    with pytest.raises(SocialError, match='RIGHT_AWAY_NOT_CONFIRMED'):
        on(db, seen, post, right_away=False)
    assert read(db)['on'] is False


def test_one_that_cannot_go_out_says_why_and_turns_nothing_on(db):
    page = account(db)
    good, bad = waiting_post(db, (page,), 'Good'), waiting_post(db, (account(db, 'instagram'),), 'Bad')
    db.rollback()
    with db.begin():
        db.scalar(select(SocialAccount).where(SocialAccount.platform == 'instagram')).publishing_enabled = False
    seen = read(db)
    assert {row['title']: row['problem'] for row in seen['waiting']} == {'Good': None, 'Bad': 'Instagram is switched off.'}
    with pytest.raises(SocialError, match='POST_NOT_READY'):
        on(db, seen, good, bad)
    assert read(db)['on'] is False and states(db, good, bad) == [['ready'], ['ready']]


def test_a_post_that_is_not_on_the_list_is_refused(db):
    with pytest.raises(SocialError, match='INVALID_REQUEST'):
        on(db, read(db), uuid4())


@pytest.mark.parametrize('beat, sender', [(None, 'stopped'), (('idle', 0), 'running'), (('active', 0), 'running'), (('idle', 3600), 'stopped'), (('stopped', 0), 'stopped'), (('idle', -600), 'unknown')])
def test_it_says_whether_the_sender_runs(db, beat, sender):
    if beat:
        when = SocialService(db).now() - timedelta(seconds=beat[1]); db.rollback()
        db.add(SocialWorkerHeartbeat(worker_id=uuid4(), state=beat[0], heartbeat_at=when, last_scan_at=when, started_at=when, deployment_version='1')); db.commit()
    assert read(db)['sender'] == sender


def test_since_is_the_last_time_it_was_put_this_way(db):
    assert read(db)['since'] is None
    now = SocialService(db).now(); db.rollback()
    with db.begin():
        for days, value in ((9, False), (6, True), (3, False), (1, False)):
            db.add(SocialAuditEvent(id=uuid4(), action='controls.updated', actor_kind='admin', actor_id=ACTOR, request_id='r',
                                    details={'publishing_enabled': value}, created_at=now - timedelta(days=days)))
    assert read(db)['since'] == iso(now - timedelta(days=3))


def test_accounts_say_why_they_cannot_be_turned_on(db):
    from test_account_publishing import REGISTRY, connected
    from social.connections.models import SocialCredential
    row = connected(db)
    ends = SocialService(db).now() + timedelta(days=15); db.rollback()
    with db.begin():
        parent = db.scalar(select(SocialCredential).where(SocialCredential.credential_kind == 'facebook_user'))
        parent.data_access_expires_at = ends
    found = posting(SocialService(db, available_adapters=REGISTRY))['accounts']
    assert [(a['name'], a['connected'], a['can_turn_on'], a['reasons']) for a in found] == [(row.display_name, True, True, ())]
    assert found[0]['access_ends_at'] is not None
    db.rollback()
    with db.begin():
        db.get(SocialAccount, row.id).capability_snapshot = {}
    found = posting(SocialService(db, available_adapters=REGISTRY))['accounts']
    assert found[0]['can_turn_on'] is False and found[0]['reasons'] == ('We haven’t checked that it lets us post. Use “Check it” first.',)


BODY = {'expected_controls_version': 1, 'list_token': 'a' * 64, 'posts': []}


@pytest.mark.parametrize('method, path, body', [('GET', '', None), ('POST', '/on', BODY), ('POST', '/send', BODY), ('POST', '/off', {}),
                                                ('POST', '/posts/00000000-0000-4000-8000-000000000001/move', {'expected_version': 1, 'local_time': '2031-01-05T18:00:00'})])
def test_only_an_admin_gets_in(method, path, body):
    found, touched = refusals(router, method, '/api/v1/admin/social/posting' + path, body)
    assert found == [(401, 'AUTHENTICATION_REQUIRED'), (401, 'AUTHENTICATION_REQUIRED'), (403, 'PERMISSION_DENIED')] or [s for s, _ in found] in ([401, 401, 403], [403, 401, 403])
    assert touched == []


def test_an_admin_turns_it_on_and_off_over_http(db):
    post = waiting_post(db, (account(db),))
    db.rollback()
    with make_client(db.bind, adapters=ADAPTERS) as client:
        seen = client.get('/api/v1/admin/social/posting').json()
        again = key()
        body = {'expected_controls_version': seen['controls_version'], 'list_token': seen['list_token'], 'posts': [{'post_id': str(post), 'right_away': True}]}
        first = client.post('/api/v1/admin/social/posting/on', json=body, headers=again)
        assert first.status_code == 200 and first.json()['queued'] == [str(post)], first.text
        assert client.post('/api/v1/admin/social/posting/on', json=body, headers=again).json() == first.json(), 'a repeat is the same answer'
        stop = client.post('/api/v1/admin/social/posting/off', json={}, headers=key())
        assert stop.status_code == 200 and stop.json()['held_back'] == [str(post)], stop.text
    assert states(db, post) == [['ready']]


def moved(db, post, local_time, version=None):
    from social.models import SocialPost
    stored(db, post); version = version or db.get(SocialPost, post).row_version; db.rollback()
    body = Move(expected_version=version, local_time=local_time)
    return call(db, body, lambda s: move(s, post, body), route='move', adapters=ADAPTERS)[1]


@pytest.mark.parametrize('hours', [None, 48, -5])
def test_a_waiting_post_gets_another_time_and_still_waits(db, hours):
    post = waiting_post(db, (account(db),), hours=hours)
    assert moved(db, post, '2031-01-05T18:00:00')['at'].startswith('2031-01-05T15:00:00')
    publication, _ = stored(db, post)
    assert publication.dispatch_requested_at is None and states(db, post) == [['ready']]
    assert (publication.requested_local_time, publication.schedule_timezone) == ('2031-01-05T18:00:00', 'Africa/Nairobi')
    assert [e.reason for e in db.scalars(select(SocialAuditEvent).where(SocialAuditEvent.action == 'post.waiting_moved'))] == ['Moved in Scheduled']
    db.rollback()
    on(db, read(db), post)
    publication, _ = stored(db, post)
    assert iso(publication.scheduled_for).startswith('2031-01-05T15:00:00') and states(db, post) == [['queued']], 'the new time is the one it goes out at'


def test_a_post_in_line_moves_and_stays_in_line(db):
    post = waiting_post(db, (account(db),), hours=48)
    on(db, read(db), post)
    moved(db, post, '2031-01-05T18:00:00')
    publication, targets = stored(db, post)
    assert publication.dispatch_requested_at is not None and iso(publication.scheduled_for).startswith('2031-01-05T15:00:00')
    assert [t.state for t in targets] == ['queued'] and iso(targets[0].next_action_at).startswith('2031-01-05T15:00:00')


@pytest.mark.parametrize('local_time, code', [('2020-01-05T18:00:00', 'INVALID_SCHEDULE_TIME'), ('2031-02-30T18:00:00', 'INVALID_SCHEDULE_TIME')])
def test_a_time_that_passed_or_never_comes_is_refused(db, local_time, code):
    post = waiting_post(db, (account(db),), hours=48)
    before = stored(db, post)[0].scheduled_for; db.rollback()
    with pytest.raises(SocialError, match=code):
        moved(db, post, local_time)
    assert stored(db, post)[0].scheduled_for == before


def test_a_post_somebody_else_changed_or_the_sender_has_is_not_moved(db):
    post = waiting_post(db, (account(db),), hours=48)
    with pytest.raises(SocialError, match='VERSION_CONFLICT'):
        moved(db, post, '2031-01-05T18:00:00', version=99)
    on(db, read(db), post)
    stored(db, post)[1][0].state = 'dispatching'; db.commit()
    with pytest.raises(SocialError, match='INVALID_STATE'):
        moved(db, post, '2031-01-05T18:00:00')
