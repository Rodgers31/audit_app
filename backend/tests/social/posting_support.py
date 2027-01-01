"""Waiting posts for the posting tests. Uses the real ``queue_waiting`` once it is there."""
from datetime import timedelta
from uuid import UUID, uuid4

from sqlalchemy import select

from social.contracts import ApproveCommand, RescheduleCommand, ScheduleEditCommand, ScheduleTime
from social.models import SocialPostTarget, SocialPublication
from social.service import SocialError, SocialService, utc
from test_domain_support import call, draft_body

REAL = hasattr(SocialService, 'queue_waiting')


def queue_waiting(self, post_id, body):
    """Contract D, as its words say it: one waiting post goes into the queue, through today's checks."""
    _, _, publication = self._locked(post_id, body.expected_version)
    if publication is None or publication.dispatch_requested_at is not None or publication.cancel_requested_at:
        raise SocialError('INVALID_STATE', 'This post is not waiting for posting to be turned on.')
    given = body.model_dump(exclude={'right_away'})
    if publication.scheduled_for and utc(publication.scheduled_for) > self.now():
        when = ScheduleTime(local_time=publication.requested_local_time, timezone=publication.schedule_timezone, utc_offset='+03:00')
        return self.edit_schedule(post_id, RescheduleCommand(**given, schedule=when), scheduled=True)
    if not body.right_away:
        raise SocialError('RIGHT_AWAY_NOT_CONFIRMED', 'This post would go out right away.', 422)
    return self.edit_schedule(post_id, ScheduleEditCommand(**given))


if not REAL:
    SocialService.queue_waiting = queue_waiting


def waiting_post(db, accounts, title='Nairobi’s unpaid bills', hours=None, picture=None, words=None, report=None):
    """Approved while posting is off. ``hours`` from now is its planned time; None is right away."""
    body = draft_body(accounts, title=title)
    if words is not None:
        document = body.document.model_dump(mode='json')
        document['master']['text'] = words
        body = draft_body(accounts, title=title, document=document, references=[{'url': report}] if report else [])
    if picture is not None:
        document = body.document.model_dump(mode='json')
        document['master']['media'] = [{'asset_id': str(picture), 'alt_text': None}]
        for target in document['targets']:
            target['format'] = 'image'
        body = draft_body(accounts, title=title, document=document)
    post = call(db, body, lambda s: s.create(body), route='create', status=201)[1]
    yes = ApproveCommand(expected_version=post['version'], revision_id=post['revision_id'])
    call(db, yes, lambda s: s.approve(UUID(post['id']), yes), route='approve/' + str(uuid4()), adapters=('facebook', 'instagram'))
    if hours is not None:
        db.rollback()
        with db.begin():
            publication = db.scalar(select(SocialPublication).where(SocialPublication.post_id == UUID(post['id'])))
            due = (SocialService(db).now() + timedelta(hours=hours)).replace(microsecond=0)
            publication.scheduled_for, publication.schedule_timezone = due, 'Africa/Nairobi'
            publication.requested_local_time = (due + timedelta(hours=3)).replace(tzinfo=None).isoformat()
    return UUID(post['id'])


def stored(db, post_id):
    db.rollback(); db.expire_all()
    publication = db.scalar(select(SocialPublication).where(SocialPublication.post_id == post_id, SocialPublication.revoked_at.is_(None)))
    return publication, list(db.scalars(select(SocialPostTarget).where(SocialPostTarget.publication_id == publication.id).order_by(SocialPostTarget.id)))


def states(db, *posts):
    return [sorted(t.state for t in stored(db, post)[1]) for post in posts]
