"""Scheduled and Posted: Kenya's days, and only what is really known."""
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest

from admin_gate import refusals
from models import Base, Country, EconomicIndicator, Entity, Extraction, SourceDocument
from posting_support import stored, waiting_post
from social.models import SocialPublishAttempt
from social.posting_switch import Confirmed, TurnOn, posting, turn_on
from social.service import SocialError, SocialService, iso
from social.studio.api import router
from social.studio.models import MetricCollection, MetricObservation
from social.studio.plan import month, posted, watch
from test_api_admin import make_client
from test_domain_support import account, call
from test_media_support import media, media_db

ADAPTERS = ('facebook', 'instagram')


@pytest.fixture
def db(media_db):
    return media_db


def prices_table(db):
    Base.metadata.create_all(db.get_bind(), tables=[Country.__table__, SourceDocument.__table__, Entity.__table__, Extraction.__table__, EconomicIndicator.__table__])


def now(db):
    moment = SocialService(db).now(); db.rollback()
    return moment


def set_time(db, post, moment):
    publication = stored(db, post)[0]
    publication.scheduled_for = moment; db.commit()


def turn(db, *posts):
    db.rollback()
    seen = posting(SocialService(db, available_adapters=ADAPTERS))
    body = TurnOn(expected_controls_version=seen['controls_version'], list_token=seen['list_token'], posts=[Confirmed(post_id=p, right_away=True) for p in posts])
    call(db, body, lambda s: turn_on(s, body), route='on', adapters=ADAPTERS)


def test_a_month_is_kenyas_month(db):
    page = account(db)
    titles = {'Last minute of December there': '2030-12-31T20:59:00', 'First minute of January there': '2030-12-31T21:00:00', 'Last minute of January there': '2031-01-31T20:59:00', 'February there': '2031-01-31T21:00:00'}
    for title, moment in titles.items():
        set_time(db, waiting_post(db, (page,), title, 48), datetime.fromisoformat(moment).replace(tzinfo=timezone.utc))
    found = month(db, '2031-01', now(db))
    assert [post['title'] for post in found['posts']] == ['First minute of January there', 'Last minute of January there']
    assert [post['title'] for post in month(db, '2030-12', now(db))['posts']] == ['Last minute of December there']


def test_what_waits_is_told_apart_from_what_is_in_line(db):
    page, other = account(db), account(db, 'instagram')
    later, unticked, no_time, late = (waiting_post(db, (page, other), title, hours) for title, hours in (('Later', 48), ('Unticked', 49), ('No time', None), ('Late', -5)))
    before = now(db)
    wanted = (before + timedelta(hours=3 + 48)).strftime('%Y-%m')
    found = month(db, wanted, before)
    assert found['on'] is False and found['waiting'] == 4
    assert {(post['title'], post['state']) for post in found['posts']} >= {('Later', 'waiting')}
    assert {post['title'] for post in found['right_away']} == {'No time', 'Late'}, 'no day on the calendar says when these go out'
    assert all(post['platforms'] == ['Facebook', 'Instagram'] for post in found['right_away'])
    turn(db, later)
    found = month(db, wanted, now(db))
    assert found['on'] is True and found['waiting'] == 3 and {post['title']: post['state'] for post in found['posts'] if post['title'] == 'Later'} == {'Later': 'in_line'}


@pytest.mark.parametrize('wanted', ['', '2027-13', '2027-1', 'January', '1999-01'])
def test_only_a_month_is_taken(db, wanted):
    with pytest.raises(SocialError, match='INVALID_REQUEST'):
        month(db, wanted, now(db))


def test_reports_say_how_often_and_never_when(db):
    prices_table(db)
    assert watch(db)[0]['title'] == 'Next prices report'
    db.add(EconomicIndicator(indicator_type='inflation_rate_12m', indicator_date=datetime(2026, 11, 30), value=4)); db.commit()
    found = watch(db)
    assert [(r['title'], r['publisher'], r['every']) for r in found] == [
        ('Prices for December', 'Central Bank', 'Comes out every month'),
        ('Debt bulletin after September', 'National Treasury', 'Comes out every month'),
        ('Next county report', 'Controller of Budget', 'Every three months')]
    db.add(EconomicIndicator(indicator_type='inflation_rate_12m', indicator_date=datetime(2026, 12, 31), value=4)); db.commit()
    assert watch(db)[0]['title'] == 'Prices for January'


def went_out(db, post, platform, moment):
    """The place said yes."""
    target = next(t for t in stored(db, post)[1] if t.resolved_payload['platform'] == platform)
    target.state, target.primary_remote_id, target.confirmation_kind = 'published', str(uuid4()), 'fixture'
    target.published_at, target.visibility_state, target.submit_count = moment, 'public', 1
    db.commit()
    return target


def counted(db, target, platform, moment, **values):
    row = MetricCollection(id=uuid4(), account_id=target.account_id, target_id=target.id, platform=platform, remote_id='1', state='collected', created_at=moment)
    db.add(row); db.flush()
    for name, value in values.items():
        db.add(MetricObservation(id=uuid4(), collection_id=row.id, metric={'name': name, 'status': 'unavailable' if value is None else 'available', 'value': value}))
    db.commit()


def one(db, title='Out'):
    post = waiting_post(db, (account(db), account(db, 'instagram')), title)
    turn(db, post)
    return post


def test_nothing_is_posted_until_something_went_out(db):
    one(db)
    assert posted(db, 1, now(db)) == {'posts': [], 'on': True, 'page': 1, 'has_more': False}


def test_what_cannot_be_read_is_unknown_and_never_zero(db):
    post, moment = one(db), now(db)
    facebook = went_out(db, post, 'facebook', moment)
    instagram = went_out(db, post, 'instagram', moment)
    counted(db, facebook, 'facebook', moment - timedelta(hours=2), post_total_media_view_unique=10, post_clicks=7)
    counted(db, facebook, 'facebook', moment, post_total_media_view_unique=4210, post_clicks=312)
    counted(db, instagram, 'instagram', moment, reach=None, shares=0, views=99)
    places = {p['platform']: p for p in posted(db, 1, now(db))['posts'][0]['places']}
    assert (places['facebook']['saw'], places['facebook']['liked'], places['facebook']['came_over']) == (4210, None, None), 'a tap on the post is not a visit to the site'
    assert (places['instagram']['saw'], places['instagram']['shared'], places['instagram']['came_over']) == (None, 0, None), 'a 0 that was read is a 0'


def test_a_count_that_failed_keeps_the_one_before_it(db):
    post, moment = one(db), now(db)
    target = went_out(db, post, 'facebook', moment)
    counted(db, target, 'facebook', moment - timedelta(days=3), post_total_media_view_unique=50)
    counted(db, target, 'facebook', moment, post_total_media_view_unique=None)
    place = next(p for p in posted(db, 1, now(db))['posts'][0]['places'] if p['platform'] == 'facebook')
    assert place['saw'] == 50 and place['counted_at'] == iso(moment - timedelta(days=3))


@pytest.mark.parametrize('safe, paused, can, why_not', [
    (True, False, True, None), (False, False, False, 'It can’t be tried again. Copy it to a new post.'), (True, True, False, 'Turn posting on to try it again.')])
def test_one_place_failing_says_why_and_if_it_can_be_tried_again(db, safe, paused, can, why_not):
    post, moment = one(db), now(db)
    went_out(db, post, 'facebook', moment)
    target = next(t for t in stored(db, post)[1] if t.resolved_payload['platform'] == 'instagram')
    target.state, target.error_code, target.submit_count = 'failed', 'RATE_LIMITED', 1
    db.add(SocialPublishAttempt(id=uuid4(), target_id=target.id, sequence=1, operation_id=uuid4(), operation='publish', request_fingerprint='a' * 64, lease_epoch=1,
                                outcome='definite_failure', receipt={'retry_safe': safe}))
    if paused:
        from social.models import SocialControls
        db.get(SocialControls, 1).publishing_enabled = False
    db.commit()
    places = posted(db, 1, now(db))['posts'][0]['places']
    assert [(p['name'], p['state'], p['why'], p['can_retry'], p['why_not']) for p in places] == [
        ('Facebook', 'out', None, False, None), ('Instagram', 'not_out', 'Instagram was busy.', can, why_not)]


def test_a_send_we_are_unsure_of_is_not_called_a_failure(db):
    post = one(db)
    target = stored(db, post)[1][0]
    target.state = 'outcome_unknown'; db.commit()
    places = posted(db, 1, now(db))['posts'][0]['places']
    assert sorted(p['state'] for p in places) == ['on_its_way', 'unsure']


@pytest.mark.parametrize('path', ['/month?month=2027-01', '/reports-to-watch', '/posted'])
def test_only_an_admin_gets_in(path):
    found, touched = refusals(router, 'GET', '/api/v1/admin/social/studio' + path)
    assert [status for status, _ in found] in ([401, 401, 403], [403, 401, 403]) and touched == []


def test_an_admin_reads_them_over_http(db):
    prices_table(db)
    went_out(db, one(db), 'facebook', now(db)); db.rollback()
    with make_client(db.get_bind(), adapters=ADAPTERS) as client:
        client.app.include_router(router)
        for path in ('/month?month=2027-01', '/reports-to-watch', '/posted'):
            answer = client.get('/api/v1/admin/social/studio' + path)
            assert answer.status_code == 200, answer.text
        assert client.get('/api/v1/admin/social/studio/month?month=2027-99').status_code == 422
