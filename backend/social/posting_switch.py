"""The one switch for posting, and exactly what turning it on would send.

Turning it on queues only the posts the admin saw and ticked. Everything else
stays waiting. Turning it off stops the sender and takes back every post that
had not started, so none of them can go out by itself when it is turned on again.
"""
from collections import defaultdict
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from pydantic import Field, StrictBool, ValidationError
from sqlalchemy import select

from .account_publishing import account_publishing
from .api import Admin, Service, command
from .contracts import (ControlsCommand, Hash, PositiveVersion, PostDocument, RescheduleCommand, ScheduleEditCommand, ScheduleTime, StrictModel,
                        VersionCommand, canonical_hash)
from .http_boundary import IdempotencyKey, SocialRoute, social_admin
from .models import (SocialAccount, SocialAuditEvent, SocialControls, SocialPost, SocialPostRevision, SocialPostTarget,
                     SocialPublication, SocialPublishAttempt)
from .service import SocialError, iso, utc

#: A list nobody could read before agreeing to it is no safeguard.
LIMIT = 50
STARTED = frozenset({'claimed', 'dispatching', 'processing', 'retry_wait', 'reconciling', 'outcome_unknown'})
NAMES = {'facebook': 'Facebook', 'instagram': 'Instagram', 'threads': 'Threads', 'x': 'X', 'tiktok': 'TikTok'}


class QueueWaiting(ScheduleEditCommand):
    """What ``SocialService.queue_waiting`` takes."""
    right_away: StrictBool = False


class Warned(StrictModel):
    code: str
    text: str


class WaitingPost(StrictModel):
    post_id: UUID
    title: str
    platforms: tuple[str, ...]
    #: When it was approved to go out. None means as soon as posting is on.
    planned_for: datetime | None
    right_away: StrictBool
    #: Why it can't go out, in one sentence. Such a post can't be ticked.
    problem: str | None
    #: What its check warned about. Each has to be agreed to before it is sent.
    warnings: tuple[Warned, ...]


class StartedPost(StrictModel):
    post_id: UUID
    title: str
    platforms: tuple[str, ...]


class AccountSwitch(StrictModel):
    account_id: UUID
    platform: str
    name: str
    connected: StrictBool
    checked_at: datetime | None
    on: StrictBool
    can_turn_on: StrictBool
    reasons: tuple[str, ...]
    state_token: Hash
    access_ends_at: datetime | None


class Posting(StrictModel):
    on: StrictBool
    since: datetime | None
    controls_version: PositiveVersion
    sender: Literal['running', 'stopped', 'unknown']
    sender_seen_at: datetime | None
    accounts: tuple[AccountSwitch, ...]
    waiting: tuple[WaitingPost, ...]
    waiting_total: int
    #: Had started before posting was turned off, so they carry on by themselves.
    started: tuple[StartedPost, ...]
    #: Names this exact list. Turning posting on with an older one is refused.
    list_token: Hash


class Confirmed(StrictModel):
    post_id: UUID
    right_away: StrictBool
    #: The codes of the warnings that were shown with it, and agreed to
    agreed_warnings: Annotated[tuple[str, ...], Field(max_length=LIMIT)] = ()


class TurnOn(StrictModel):
    expected_controls_version: PositiveVersion
    list_token: Hash
    posts: Annotated[tuple[Confirmed, ...], Field(max_length=LIMIT)] = ()


class TurnOff(StrictModel):
    """Nothing to get wrong: stopping is never refused because something changed."""


class Move(VersionCommand):
    #: A date and a clock in Kenya, such as 2027-01-05T18:00:00
    local_time: Annotated[str, Field(pattern=r'^\d{4}-\d\d-\d\dT\d\d:\d\d:00$')]


class Moved(StrictModel):
    post_id: UUID
    at: datetime


class Turned(Posting):
    queued: tuple[UUID, ...] = ()
    held_back: tuple[UUID, ...] = ()


def _untouched(target, attempted):
    """The sender never took it. The same test ``edit_schedule`` makes before it moves one."""
    return (target.state in {'ready', 'queued'} and target.submit_count == 0 and target.id not in attempted
            and target.lease_token is None and target.lease_owner is None and target.lease_expires_at is None
            and target.checkpoint == {} and target.remote_refs == {} and target.primary_remote_id is None
            and target.remote_url is None and target.published_at is None and target.confirmation_kind is None
            and target.visibility_state == 'unknown')


def _open(svc, lock=False):
    """Approved posts that have not finished: [(publication, post, targets, untouched)]."""
    query = (select(SocialPublication.id).join(SocialPost, SocialPost.id == SocialPublication.post_id)
             .where(SocialPublication.revoked_at.is_(None), SocialPublication.cancel_requested_at.is_(None),
                    SocialPost.editorial_state == 'approved', SocialPost.archived_at.is_(None),
                    select(SocialPostTarget.id).where(SocialPostTarget.publication_id == SocialPublication.id,
                                                      SocialPostTarget.state.in_({'ready', 'queued'} | STARTED)).exists()))
    ids = list(svc.db.scalars(query))

    def rows(model, *where):
        stmt = select(model).where(*where).order_by(model.id).execution_options(populate_existing=True)
        return list(svc.db.scalars(stmt.with_for_update() if lock else stmt)) if ids else []
    # The order the sender takes its locks in: controls (the caller has it), publications, targets, then posts.
    publications = rows(SocialPublication, SocialPublication.id.in_(ids))
    targets = defaultdict(list)
    for target in rows(SocialPostTarget, SocialPostTarget.publication_id.in_(ids)):
        targets[target.publication_id].append(target)
    posts = {post.id: post for post in rows(SocialPost, SocialPost.id.in_([p.post_id for p in publications]))}
    every = [target.id for group in targets.values() for target in group]
    attempted = set(svc.db.scalars(select(SocialPublishAttempt.target_id).where(SocialPublishAttempt.target_id.in_(every)))) if every else set()
    found = []
    for publication in publications:
        mine = targets[publication.id]
        if publication.cancel_requested_at is None and publication.revoked_at is None and any(t.state in {'ready', 'queued'} | STARTED for t in mine):
            found.append((publication, posts[publication.post_id], mine, all(_untouched(t, attempted) for t in mine)))
    return found


def _platforms(targets, accounts):
    return tuple(NAMES.get(name, name) for name in NAMES if name in {accounts[t.account_id].platform for t in targets})


WARNINGS = {
    'ALT_TEXT_MISSING': 'Its picture has no description for blind readers.',
    'FIGURE_NOT_FOUND': 'We can’t find its figure on the site now. Check it in the report first.',
}


def _warnings(codes):
    return tuple(dict(code=code, text=WARNINGS.get(code, 'Something about it needs a look. Open the post to read it.')) for code in codes)


def _figure_is_gone(svc, post, revision):
    """A post can wait for weeks, and a release can change its figure meanwhile.

    One the site wrote by itself is checked against its source by ``verify_generated_revision``.
    """
    from services import post_figures
    words = revision.document['master']['text'] or ''
    reports = [given['url'] for given in revision.evidence_snapshot.get('references') or []]
    return (post.origin_type != 'generated' and bool(reports) and not post_figures.needs_a_figure(words)
            and post_figures.find(svc.db, words, reports) is None)


def _check(svc, post, targets, accounts):
    """Why this one can't go out (or None), and what its writer was warned about."""
    from .generation.service import verify_generated_revision
    from .validation import validate_document
    off = [NAMES[name] for name in NAMES if any(a.platform == name and not a.publishing_enabled for a in (accounts[t.account_id] for t in targets))]
    if off:
        return f"{' and '.join(off)} {'is' if len(off) == 1 else 'are'} switched off.", ()
    revision = svc.db.get(SocialPostRevision, post.current_revision_id)
    try:
        verify_generated_revision(svc.db, post, revision, lock=False)
        result = validate_document(svc.db, PostDocument.model_validate(revision.document), revision.evidence_snapshot, svc.available_adapters)
    except SocialError:
        return 'Its figure changed after you approved it. Check the post again.', ()
    except (ValidationError, AttributeError, TypeError):
        return 'We can’t read this post. Open it and save it again.', ()
    codes = {e.code for e in (*result.errors, *(e for t in result.targets for e in t.errors))}
    frozen = {t.account_id: t.payload_hash for t in targets}
    found = {w.code for w in (*result.warnings, *(w for t in result.targets for w in t.warnings))}
    if _figure_is_gone(svc, post, revision):
        found.add('FIGURE_NOT_FOUND')
    warnings = tuple(sorted(found))
    if codes & {'ACCOUNT_UNAVAILABLE', 'ADAPTER_NOT_AVAILABLE', 'UNSUPPORTED_FORMAT'}:
        return 'An account it goes to isn’t ready. Use “Check it” on that account.', warnings
    if codes & {'MEDIA_NOT_READY'}:
        return 'Its picture can’t be sent.', warnings
    if codes:
        return 'It no longer passes the checks. Open the post to see why.', warnings
    if any(t.resolved_preview is None or frozen.get(t.account_id) != t.resolved_preview.content_hash for t in result.targets):
        return 'The account or the picture changed after you approved it. Check the post again.', warnings
    return None, warnings


def _list(svc, found, on):
    """(waiting posts, how many there are, posts that had started), as the admin sees them."""
    now = svc.now()
    wanted = {t.account_id for _, _, targets, _ in found for t in targets}
    accounts = {a.id: a for a in svc.db.scalars(select(SocialAccount).where(SocialAccount.id.in_(wanted)))} if wanted else {}
    def due(row):
        return utc(row[0].scheduled_for) if row[0].scheduled_for else now
    waiting, started = [], []
    # While posting is off nothing is on its way, so a post still in the queue waits like the rest.
    calm = sorted((row for row in found if row[3] and row[0].authorization_kind == 'human'
                   and not (on and row[0].dispatch_requested_at)), key=lambda row: (due(row), str(row[1].id)))
    for publication, post, targets, _ in calm[:LIMIT]:
        planned = utc(publication.scheduled_for) if publication.scheduled_for else None
        problem, warnings = _check(svc, post, targets, accounts)
        waiting.append(dict(post_id=str(post.id), title=post.title, platforms=_platforms(targets, accounts), planned_for=iso(planned),
                            right_away=planned is None or planned <= now, problem=problem, warnings=_warnings(warnings)))
    for publication, post, targets, untouched in found:
        moving = [t for t in targets if t.state in STARTED or (not untouched and t.state == 'queued')]
        if moving or (publication.authorization_kind != 'human' and any(t.state == 'queued' for t in targets)):
            started.append(dict(post_id=str(post.id), title=post.title, platforms=_platforms(moving or targets, accounts)))
    return waiting, len(calm), started


def _token(found, waiting, started):
    versions = sorted((str(post.id), post.row_version, publication.version) for publication, post, _, _ in found)
    return canonical_hash({'versions': versions, 'waiting': waiting, 'started': started})


def _since(svc, on):
    """When it was last put the way it is now. None when the history doesn't say."""
    since = None
    for when, details in svc.db.execute(select(SocialAuditEvent.created_at, SocialAuditEvent.details)
                                        .where(SocialAuditEvent.action == 'controls.updated')
                                        .order_by(SocialAuditEvent.created_at.desc()).limit(100)):
        if (details or {}).get('publishing_enabled') is not on:
            break
        since = when
    return iso(since)


REASONS = {
    'ACCOUNT_DISCONNECTED': 'It isn’t connected.',
    'NATIVE_ADMISSION_UNAVAILABLE': 'We haven’t checked that it lets us post. Use “Check it” first.',
    'CREDENTIAL_UNAVAILABLE': 'Its permission to post has run out or was taken back. It has to be connected again.',
    'ACCOUNT_HELD': 'It was stopped for safety after something went wrong. That has to be sorted out first.',
    'DELIVERY_UNRESOLVED': 'We don’t know yet whether the last post went out. That has to be settled first.',
    'PRIVACY_GRANT_BLOCKED': 'Somebody asked for their data to be removed. That has to be settled first.',
    'PRIVACY_STATE_UNAVAILABLE': 'We can’t tell whether a request to remove data covers it. That has to be settled first.',
    'PLATFORM_CONTROLS_UNAVAILABLE': 'We can’t read its settings.',
}


def _accounts(svc):
    from .connections.models import SocialCredential
    found = []
    for account in svc.db.scalars(select(SocialAccount).order_by(SocialAccount.platform, SocialAccount.display_name, SocialAccount.id).limit(100)):
        status = account_publishing(svc, account.id)
        # The soonest of the page's own date and that of the person who connected it.
        page = svc.db.get(SocialCredential, account.credential_id) if account.credential_id and account.platform in ('facebook', 'instagram') else None
        parent = svc.db.get(SocialCredential, page.parent_credential_id) if page and page.parent_credential_id else None
        ends = [utc(c.data_access_expires_at) for c in (page, parent) if c and c.data_access_expires_at]
        # Not being connected explains the rest.
        codes = ['ACCOUNT_DISCONNECTED'] if 'ACCOUNT_DISCONNECTED' in status['enable_blockers'] else status['enable_blockers']
        found.append(dict(account_id=str(account.id), platform=account.platform, name=account.display_name,
                          connected=account.connection_state == 'connected', checked_at=iso(account.capabilities_checked_at),
                          on=bool(account.publishing_enabled), can_turn_on=status['enable_available'],
                          reasons=tuple(REASONS.get(code, 'Something about it isn’t ready.') for code in codes),
                          state_token=status['state_token'], access_ends_at=iso(min(ends)) if ends else None))
    return found


def posting(svc):
    """Everything the Posting page shows. Reads only."""
    status = svc.status()
    found = _open(svc)
    waiting, total, started = _list(svc, found, status['publishing_enabled'])
    # A heartbeat we can't make sense of is not a sender we know has stopped.
    sender = {'active': 'running', 'idle': 'running', 'stopped': 'stopped', 'stale': 'stopped'}.get(status['worker']['state'])
    if sender is None:
        sender = 'stopped' if status['worker']['heartbeat_at'] is None else 'unknown'
    return dict(on=status['publishing_enabled'], since=_since(svc, status['publishing_enabled']), controls_version=status['controls_version'],
                sender=sender, sender_seen_at=status['worker']['heartbeat_at'], accounts=_accounts(svc),
                waiting=waiting, waiting_total=total, started=started, list_token=_token(found, waiting, started))


def _lock_controls(svc):
    return svc.db.scalar(select(SocialControls).where(SocialControls.id == 1).with_for_update().execution_options(populate_existing=True))


def _hold_back(svc, found):
    """Every queued post the sender never took goes back to waiting, with its time kept."""
    held = []
    for publication, post, targets, untouched in found:
        if not untouched or publication.dispatch_requested_at is None or publication.authorization_kind != 'human':
            continue
        now = svc.now()
        publication.dispatch_requested_at = publication.start_deadline = publication.retry_deadline = None
        publication.version += 1
        publication.updated_at = now
        for target in targets:
            target.state, target.next_action, target.next_action_at, target.updated_at = 'ready', None, None, now
        svc._touch(post)
        svc.audit('post.held_back', post=post, previous='queued', new='ready', reason='Posting was turned off',
                  details={'publication_id': str(publication.id), 'scheduled_for': iso(publication.scheduled_for)})
        held.append(str(post.id))
    svc.db.flush()
    return held


def turn_off(svc):
    controls = _lock_controls(svc)
    if controls is None or controls.publishing_enabled:
        svc.controls(ControlsCommand(expected_version=controls.version if controls else 1, publishing_enabled=False, reason='Posting was turned off'))
    held = _hold_back(svc, _open(svc, lock=True))
    return {**posting(svc), 'held_back': held}


def _queue(svc, body, on):
    """Queue the posts on the list that were ticked; turn posting on first unless it already is."""
    controls = _lock_controls(svc)
    if (controls.version if controls else 1) != body.expected_controls_version:
        raise SocialError('VERSION_CONFLICT', 'The posting settings changed after you opened this page. Look again first.')
    if bool(controls and controls.publishing_enabled) is not on:
        raise SocialError('PUBLISHING_PAUSED', 'Posting is off.') if on else SocialError('INVALID_STATE', 'Posting is already on.')
    found = _open(svc, lock=True)
    waiting, _, started = _list(svc, found, on)
    if _token(found, waiting, started) != body.list_token:
        raise SocialError('LIST_CHANGED', 'The posts that would go out changed after you opened this page. Look again first.')
    shown = {UUID(post['post_id']): post for post in waiting}
    chosen = {post.post_id: post for post in body.posts}
    if len(chosen) != len(body.posts) or not chosen.keys() <= shown.keys():
        raise SocialError('INVALID_REQUEST', 'Choose posts from the list, once each.', 422)
    for identifier, post in chosen.items():
        row = shown[identifier]
        if row['problem']:
            raise SocialError('POST_NOT_READY', f"“{row['title']}” can’t go out. {row['problem']}", 422)
        if row['right_away'] and not post.right_away:
            raise SocialError('RIGHT_AWAY_NOT_CONFIRMED', f"“{row['title']}” would go out right away. Agree to that first.", 422)
        if not {warning['code'] for warning in row['warnings']} <= set(post.agreed_warnings):
            raise SocialError('WARNINGS_NOT_ACKNOWLEDGED', f"Read what we found in “{row['title']}” and agree to it first.", 422)
    if chosen and not hasattr(svc, 'queue_waiting'):
        raise SocialError('WAITING_POSTS_UNAVAILABLE', 'Approved posts can’t be sent from here yet. Nothing was changed.', 503)
    if not on:
        # Left over from before this switch took posts back: none may ride along.
        _hold_back(svc, found)
        svc.controls(ControlsCommand(expected_version=body.expected_controls_version, publishing_enabled=True, reason='Posting was turned on'))
    for identifier, agreed in chosen.items():
        row = svc._post(identifier)
        publication = svc._publication(row)
        svc.queue_waiting(identifier, QueueWaiting(expected_version=row.row_version, publication_id=publication.id,
                                                   expected_publication_version=publication.version, reason='Sent from the posting switch',
                                                   acknowledged_warning_codes=agreed.agreed_warnings, right_away=shown[identifier]['right_away']))
    return {**posting(svc), 'queued': [str(identifier) for identifier in chosen]}


def turn_on(svc, body):
    return _queue(svc, body, on=False)


def send_waiting(svc, body):
    """Posting is on already, and some approved posts were left out when it was turned on."""
    return _queue(svc, body, on=True)


def move(svc, post_id, body):
    """Give an approved post another time. It changes nothing else, and it queues nothing that was waiting."""
    from .validation import resolve_schedule
    controls = _lock_controls(svc)
    on = bool(controls and controls.publishing_enabled)
    post, _, publication = svc._locked(post_id, body.expected_version)
    row = next((found for found in _open(svc, lock=True) if found[1].id == post_id), None)
    if row is None or publication.authorization_kind != 'human' or not row[3]:
        raise SocialError('INVALID_STATE', 'It already went out, or is on its way.')
    schedule = ScheduleTime(local_time=body.local_time, timezone='Africa/Nairobi', utc_offset='+03:00')
    try:
        due = resolve_schedule(schedule, svc.now())
    except ValueError:
        raise SocialError('INVALID_SCHEDULE_TIME', 'Pick a time that hasn’t passed.', 422) from None
    if publication.content_valid_until and due >= utc(publication.content_valid_until):
        raise SocialError('AUTHORIZATION_EXPIRED', 'Its figure is too old to post by then. Check the post again.')
    if not on:
        _hold_back(svc, [row])
    if publication.dispatch_requested_at is not None:
        accounts = {a.id: a for a in svc.db.scalars(select(SocialAccount).where(SocialAccount.id.in_([t.account_id for t in row[2]])))}
        problem, warnings = _check(svc, post, row[2], accounts)
        if problem:
            raise SocialError('POST_NOT_READY', f'It can’t be moved. {problem}', 422)
        svc.edit_schedule(post_id, RescheduleCommand(expected_version=post.row_version, publication_id=publication.id,
                                                     expected_publication_version=publication.version, reason='Moved in Scheduled',
                                                     acknowledged_warning_codes=warnings, schedule=schedule), scheduled=True)
        return {'post_id': str(post_id), 'at': iso(due)}
    before, now = iso(publication.scheduled_for), svc.now()
    publication.scheduled_for, publication.schedule_timezone, publication.requested_local_time = due, schedule.timezone, schedule.local_time
    publication.version += 1
    publication.updated_at = now
    svc._touch(post)
    svc.audit('post.waiting_moved', post=post, previous=before, new=iso(due), reason='Moved in Scheduled', details={'publication_id': str(publication.id)})
    svc.db.flush()
    return {'post_id': str(post_id), 'at': iso(due)}


#: Served under /api/v1/admin/social by automation/api.py.
router = APIRouter(prefix='/posting', dependencies=[Depends(social_admin)], route_class=SocialRoute)


@router.get('', response_model=Posting)
def get_posting(svc: Service):
    return posting(svc)


@router.post('/on', response_model=Turned)
def post_on(request: Request, body: TurnOn, svc: Service, admin: Admin, key: IdempotencyKey):
    return command(request, svc, admin, key, body, lambda: turn_on(svc, body))


@router.post('/send', response_model=Turned)
def post_send(request: Request, body: TurnOn, svc: Service, admin: Admin, key: IdempotencyKey):
    return command(request, svc, admin, key, body, lambda: send_waiting(svc, body))


@router.post('/off', response_model=Turned)
def post_off(request: Request, body: TurnOff, svc: Service, admin: Admin, key: IdempotencyKey):
    return command(request, svc, admin, key, body, lambda: turn_off(svc))


@router.post('/posts/{post_id}/move', response_model=Moved)
def post_move(post_id: UUID, request: Request, body: Move, svc: Service, admin: Admin, key: IdempotencyKey):
    return command(request, svc, admin, key, body, lambda: move(svc, post_id, body))
