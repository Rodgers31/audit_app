"""What goes out and when, what went out, and which reports to watch for. Reads only what is stored."""
from calendar import month_name
from datetime import date, datetime, timedelta, timezone
from importlib.util import find_spec
import re

from sqlalchemy import func, literal, select

from ..models import SocialAccount, SocialControls, SocialPost, SocialPostRevision, SocialPostTarget, SocialPublication, SocialPublishAttempt
from ..service import SocialError, iso, utc
from .models import MetricCollection, MetricObservation

#: Kenya keeps one clock all year.
KENYA = timezone(timedelta(hours=3))
NAMES = {'facebook': 'Facebook', 'instagram': 'Instagram', 'threads': 'Threads', 'x': 'X', 'tiktok': 'TikTok'}
MOST = 200
PER_PAGE = 20
ENDED = ('published', 'failed', 'blocked', 'outcome_unknown', 'reconciling')


def _bounds(month):
    if not re.fullmatch(r'20\d\d-(0[1-9]|1[0-2])', month or ''):
        raise SocialError('INVALID_REQUEST', 'Choose a month, such as 2027-01.', 422)
    year, number = map(int, month.split('-'))
    start = datetime(year, number, 1, tzinfo=KENYA)
    end = datetime(year + number // 12, number % 12 + 1, 1, tzinfo=KENYA)
    return start.astimezone(timezone.utc), end.astimezone(timezone.utc)


def _pictures(db, publications):
    """{publication id: (saved picture, figure)}. The figure is found from the words, as "To check" does."""
    revisions = {r.id: r for r in db.scalars(select(SocialPostRevision).where(SocialPostRevision.id.in_({p.revision_id for p in publications})))} if publications else {}
    find = None
    if find_spec('services.post_figures') is not None:
        from services.post_figures import find
    found = {}
    for publication in publications:
        revision = revisions.get(publication.revision_id)
        master = (revision.document or {}).get('master') or {} if revision else {}
        media = master.get('media') or []
        sources = [r.get('url') for r in (revision.evidence_snapshot or {}).get('references') or []] if revision else []
        figure = find(db, master.get('text') or '', [url for url in sources if url]) if find and not media else None
        found[publication.id] = (media[0].get('asset_id') if media else None, figure)
    return found


def _targets(db, publications):
    """{publication id: [(target, platform)]}, in the order the places are always shown."""
    found = {p.id: [] for p in publications}
    if publications:
        for target, platform in db.execute(select(SocialPostTarget, SocialAccount.platform).join(SocialAccount, SocialAccount.id == SocialPostTarget.account_id)
                                           .where(SocialPostTarget.publication_id.in_(list(found)))):
            found[target.publication_id].append((target, platform))
    order = list(NAMES)
    for group in found.values():
        group.sort(key=lambda row: (order.index(row[1]) if row[1] in order else len(order), str(row[0].id)))
    return found


def _state(publication, targets, on):
    states = {target.state for target, _ in targets}
    if 'published' in states:
        return 'out'
    # While posting is off nothing is on its way, so a post still in the queue waits like the rest.
    if publication.dispatch_requested_at is None or (not on and states <= {'ready', 'queued'}):
        return 'waiting'
    return 'not_out' if states and states <= {'failed', 'blocked', 'cancelled'} else 'in_line'


def month(db, wanted, now):
    """One month in Kenya time, and the waiting posts that have no day on it: no time was chosen, or it has passed."""
    start, end = _bounds(wanted)
    controls = db.get(SocialControls, 1)
    on = bool(controls and controls.publishing_enabled)
    live = (SocialPublication.revoked_at.is_(None), SocialPublication.cancel_requested_at.is_(None),
            SocialPost.editorial_state == 'approved', SocialPost.archived_at.is_(None))
    base = select(SocialPublication, SocialPost.title, SocialPost.row_version).join(SocialPost, SocialPost.id == SocialPublication.post_id)
    dated = db.execute(base.where(*live, SocialPublication.scheduled_for >= start, SocialPublication.scheduled_for < end)
                       .order_by(SocialPublication.scheduled_for, SocialPublication.id).limit(MOST + 1)).all()
    waits = (*live, SocialPublication.authorization_kind == 'human', SocialPublication.dispatch_requested_at.is_(None) | literal(not on),
             select(SocialPostTarget.id).where(SocialPostTarget.publication_id == SocialPublication.id, SocialPostTarget.state.in_(('ready', 'queued'))).exists())
    waiting = db.scalar(select(func.count()).select_from(SocialPublication).join(SocialPost, SocialPost.id == SocialPublication.post_id).where(*waits))
    undated = db.execute(base.where(*waits, SocialPublication.scheduled_for.is_(None) | (SocialPublication.scheduled_for <= now))
                         .order_by(SocialPublication.approved_at, SocialPublication.id).limit(MOST)).all()
    late = {publication.id for publication, *_ in undated}
    rows = [row for row in dated[:MOST] if row[0].id not in late]
    everything = [publication for publication, *_ in (*rows, *undated)]
    targets, pictures = _targets(db, everything), _pictures(db, everything)

    def dto(publication, title, version):
        asset, figure = pictures[publication.id]
        return {'post_id': str(publication.post_id), 'version': version, 'title': title, 'at': iso(publication.scheduled_for), 'state': _state(publication, targets[publication.id], on),
                'platforms': [NAMES.get(platform, platform) for _, platform in targets[publication.id]], 'asset_id': asset, 'figure': figure}
    return {'month': wanted, 'on': on, 'waiting': waiting, 'posts': [dto(*row) for row in rows],
            'more': len(dated) > MOST, 'right_away': [dto(*row) for row in undated]}


_EVERY = {'monthly': 'Comes out every month', 'quarterly': 'Every three months', 'annual': 'Once a year'}


def _after(held):
    """The month after the one a report was for."""
    return month_name[held.month % 12 + 1]


def watch(db):
    """The reports worth a post on the day they come out. It says how often each one comes, and never when."""
    from models import EconomicIndicator
    from seeding.source_registry import PUBLICATION_SCHEDULE
    from services.treasury_national_debt import AS_OF
    prices = db.scalar(select(func.max(EconomicIndicator.indicator_date)).where(EconomicIndicator.indicator_type == 'inflation_rate_12m', EconomicIndicator.entity_id.is_(None)))
    rows = (
        ('knbs_cpi', f'Prices for {_after(prices)}' if prices else 'Next prices report', 'Central Bank'),
        ('cbk_debt_bulletin', f'Debt bulletin after {month_name[date.fromisoformat(AS_OF).month]}', 'National Treasury'),
        ('cob_qbirr', 'Next county report', 'Controller of Budget'),
    )
    return [{'key': key, 'title': title, 'publisher': publisher, 'every': _EVERY[PUBLICATION_SCHEDULE[key]['frequency']]} for key, title, publisher in rows]


#: What each number on the page is called where it comes from. Nothing stored says who liked a post or came to the site.
SAW = {'facebook': 'post_total_media_view_unique', 'instagram': 'reach'}
SHARED = {'instagram': 'shares'}


def _counts(db, target_ids):
    """{target id: (when, {name: number})} from the newest count that holds a number. No number is ever made up."""
    found = {}
    if not target_ids:
        return found
    rows = db.execute(select(MetricCollection.target_id, MetricCollection.created_at, MetricCollection.id, MetricObservation.metric)
                      .join(MetricObservation, MetricObservation.collection_id == MetricCollection.id)
                      .where(MetricCollection.target_id.in_(target_ids), MetricCollection.state == 'collected')
                      .order_by(MetricCollection.created_at.desc(), MetricCollection.id))
    kept = {}
    for target_id, when, collection, metric in rows:
        value = metric.get('value') if isinstance(metric, dict) and metric.get('status') == 'available' else None
        if type(value) is not int or kept.setdefault(target_id, collection) != collection:
            continue
        found.setdefault(target_id, (when, {}))[1][metric.get('name')] = value
    return found


def _why(code, name):
    """One sentence on why it didn't go out."""
    code = code or ''
    if 'RATE_LIMIT' in code or 'QUOTA' in code:
        return f'{name} was busy.'
    if code == 'START_DEADLINE_EXCEEDED':
        return 'It was more than an hour late, so it was not sent.'
    if code == 'RETRY_DEADLINE_EXCEEDED':
        return f'{name} didn’t take it within a day, so we stopped trying.'
    if code in {'ACCOUNT_UNAVAILABLE', 'ACCOUNT_INELIGIBLE', 'PERMISSION_DENIED', 'CAPABILITY_CHANGED', 'CAPABILITY_VERSION_CHANGED', 'CAPABILITY_UNAVAILABLE'}:
        return f'The {name} account wasn’t ready.'
    if 'MEDIA' in code or 'CONTAINER' in code:
        return f'{name} couldn’t use the picture or video.'
    return f'{name} didn’t accept it.'


def _retry(target, publication, latest, on, now):
    """(may be tried again, why not). The server checks all of it once more when it is asked to."""
    receipt = latest.receipt if latest is not None and isinstance(latest.receipt, dict) else {}
    safe = (target.state == 'failed' and not target.primary_remote_id and target.submit_count < 5 and publication.authorization_kind == 'human'
            and latest is not None and latest.outcome == 'definite_failure' and receipt.get('retry_safe') is True
            and not any(end and now >= utc(end) for end in (publication.retry_deadline, publication.content_valid_until)))
    if not safe:
        return False, 'It can’t be tried again. Copy it to a new post.'
    return (True, None) if on else (False, 'Turn posting on to try it again.')


def posted(db, page, now):
    """Posts that went out or failed to, newest first, each with what its places told us."""
    if type(page) is not int or not 1 <= page <= 10_000:
        raise SocialError('INVALID_REQUEST', 'Choose a page from the list.', 422)
    when = (select(func.min(SocialPostTarget.published_at)).where(SocialPostTarget.publication_id == SocialPublication.id).scalar_subquery())
    at = func.coalesce(when, SocialPublication.scheduled_for, SocialPublication.updated_at)
    rows = db.execute(select(SocialPublication, SocialPost.title, at).join(SocialPost, SocialPost.id == SocialPublication.post_id)
                      .where(SocialPublication.dispatch_requested_at.is_not(None),
                             select(SocialPostTarget.id).where(SocialPostTarget.publication_id == SocialPublication.id, SocialPostTarget.state.in_(ENDED)).exists())
                      .order_by(at.desc(), SocialPublication.id).offset((page - 1) * PER_PAGE).limit(PER_PAGE + 1)).all()
    shown = rows[:PER_PAGE]
    publications = [publication for publication, _, _ in shown]
    targets, pictures = _targets(db, publications), _pictures(db, publications)
    ids = [target.id for group in targets.values() for target, _ in group]
    counts = _counts(db, ids)
    latest = {}
    for attempt in db.scalars(select(SocialPublishAttempt).where(SocialPublishAttempt.target_id.in_(ids)).order_by(SocialPublishAttempt.sequence)) if ids else ():
        latest[attempt.target_id] = attempt
    controls = db.get(SocialControls, 1)
    on = bool(controls and controls.publishing_enabled)

    def place(publication, target, platform):
        name = NAMES.get(platform, platform)
        state = {'published': 'out', 'failed': 'not_out', 'blocked': 'not_out', 'outcome_unknown': 'unsure', 'reconciling': 'unsure', 'cancelled': 'stopped'}.get(target.state, 'on_its_way')
        counted, numbers = counts.get(target.id, (None, {})) if state == 'out' else (None, {})
        may, why_not = _retry(target, publication, latest.get(target.id), on, now) if state == 'not_out' else (False, None)
        return {'target_id': str(target.id), 'platform': platform, 'name': name, 'state': state, 'url': target.remote_url,
                'saw': numbers.get(SAW.get(platform)), 'shared': numbers.get(SHARED.get(platform)), 'liked': None, 'came_over': None,
                'counted_at': iso(counted), 'why': _why(target.error_code, name) if state == 'not_out' else None, 'can_retry': may, 'why_not': why_not}
    return {'posts': [{'post_id': str(publication.post_id), 'title': title, 'at': iso(moment), 'asset_id': pictures[publication.id][0], 'figure': pictures[publication.id][1],
                       'places': [place(publication, target, platform) for target, platform in targets[publication.id]]} for publication, title, moment in shown],
            'on': on, 'page': page, 'has_more': len(rows) > PER_PAGE}
