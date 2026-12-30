"""Admission order for a bounded multi-domain run; never execution authority.

Dropped observations and application startup bookkeeping do not advance this
queue. Only a durable, actually entered live claim counts as an opportunity.
Failures still advance the opportunity so one failing source cannot starve
others. Source opt-ins retain their existing precedence over legacy work.

One source goes to the front: the one unread for longest. In December 2026 the
national budget summary was last in line every night. Treasury's site was down
from the 24th; on the 30th it was back, and the night ran out of time during the
summary's turn. It is only ever one, so a source that keeps failing costs the
others no more than its own turn, wherever that turn comes.
"""
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select, text

from models import IngestionJob, SeedingDomainClaim

logger = logging.getLogger('seeding.fair_progress')

PRIORITY_SOURCES = frozenset({'cra', 'opendata', 'county_borrowing'})
_LOOK_BACK = timedelta(days=45)


def _bounded(session):
    if session.get_bind().dialect.name == 'postgresql':
        session.execute(text('SET TRANSACTION READ ONLY'))
        session.execute(text("SET LOCAL statement_timeout='2s';SET LOCAL lock_timeout='500ms'"))


def admission_order(factory, domains):
    domains = list(domains)
    if (not 1 <= len(domains) <= 64 or len(set(domains)) != len(domains)
            or any(type(name) is not str or not 1 <= len(name) <= 100 for name in domains)):
        raise ValueError('Bounded distinct domain names required')
    with factory() as session:
        _bounded(session)
        rows = session.execute(select(SeedingDomainClaim.domain,
                func.max(SeedingDomainClaim.entered_at))
            .join(IngestionJob, IngestionJob.id == SeedingDomainClaim.job_id)
            .where(SeedingDomainClaim.domain.in_(domains),
                SeedingDomainClaim.entered_at.is_not(None),
                IngestionJob.dry_run.is_(False),
                IngestionJob.domain == SeedingDomainClaim.domain,
                IngestionJob.meta['bootstrap'].as_boolean().is_not(True))
            .group_by(SeedingDomainClaim.domain)).all()
    latest = {}
    for name, at in rows:
        if name not in domains or not isinstance(at, datetime) or name in latest:
            raise ValueError('Admission history is incomplete or malformed')
        latest[name] = at.replace(tzinfo=timezone.utc) if at.tzinfo is None else at.astimezone(timezone.utc)
    never = datetime.min.replace(tzinfo=timezone.utc)
    priority = [name for name in domains if name in PRIORITY_SOURCES]
    legacy = [name for name in domains if name not in PRIORITY_SOURCES]
    order = sorted(legacy, key=lambda name: latest.get(name, never))
    first = longest_unread(factory, order)
    if first is not None:
        order.remove(first)
        order.insert(0, first)
    return priority + order


def longest_unread(factory, domains):
    """The one whose last full read is oldest, if its newest turn did not read it.

    Read means what ``nightly_checks/check_sources_read_this_week.py`` means by
    it. ``domains`` come in turn, and a tie goes to the earlier. Only the order
    depends on this, so an unreadable history leaves the rotation as it was.
    """
    from .freshness import is_curated_reference
    from .nightly_checks.check_sources_read_this_week import was_read
    from .publisher_outage import KEY

    meta = IngestionJob.meta
    try:
        since = datetime.now(timezone.utc).replace(tzinfo=None) - _LOOK_BACK
        with factory() as session:
            _bounded(session)
            jobs = session.execute(select(IngestionJob.domain, IngestionJob.started_at, IngestionJob.status,
                    meta['source_mode'], meta['source_fallback_reason'], meta['refresh_completion'],
                    meta[KEY], meta['bootstrap'])
                .where(IngestionJob.domain.in_(domains), IngestionJob.dry_run.is_(False),
                    IngestionJob.started_at >= since)
                .order_by(IngestionJob.started_at, IngestionJob.id)).all()
        seen, read = {}, {}
        for domain, started, status, mode, reason, completion, silent, bootstrap in jobs:
            if bootstrap or is_curated_reference(domain, mode, reason):
                continue  # Our own files: nobody was asked for anything.
            facts = {'source_mode': mode, 'refresh_completion': completion, **({KEY: silent} if silent else {})}
            seen[domain] = was_read(facts, getattr(status, 'value', status), domain)
            if seen[domain]:
                read[domain] = started
        waiting = [name for name in domains if seen.get(name) is False]
        return min(waiting, key=lambda name: read.get(name, datetime.min), default=None)
    except Exception:
        logger.warning('Reading history unavailable; the ordinary rotation stands', exc_info=True)
        return None
