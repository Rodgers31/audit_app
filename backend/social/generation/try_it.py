"""What a source would write today, and whether the nightly load writes drafts at all. Both only read."""
from importlib import import_module
import re
import time

from sqlalchemy import select

if __package__.startswith('backend.'):
    from backend.models import IngestionJob, IngestionStatus
    from backend.seeding.generation_capabilities import CAPABILITIES, capability
    from backend.services.generation_outcome import safe_generation_outcome
else:
    from models import IngestionJob, IngestionStatus
    from seeding.generation_capabilities import CAPABILITIES, capability
    from services.generation_outcome import safe_generation_outcome
from ..service import SocialError, iso, utc
from .contracts import SourceObservation
from .service import evidence_items, render
from .source_selection import source_records

#: What each publisher's switch covers, the kind most worth a post first.
DOMAINS = {'cob': ('pending_bills', 'counties_budget', 'national_budget'), 'kra': ('revenue_by_source',), 'oag': ('audits',), 'knbs': ('opendata',)}
RECORDS = 3
SECONDS = 20


def _loads(db, domain, limit=10):
    """The newest loads that really ran, newest first."""
    rows = db.scalars(select(IngestionJob).where(IngestionJob.domain == domain, IngestionJob.status == IngestionStatus.COMPLETED, IngestionJob.dry_run.is_(False))
                      .order_by(IngestionJob.finished_at.desc(), IngestionJob.id.desc()).limit(limit))
    return [row for row in rows if isinstance(row.meta, dict) and row.meta.get('source_mode') == 'live' and not row.errors]


def nightly(db):
    """On, off, or not known, from what the newest load wrote down about itself. The choice is made where the load runs."""
    found = {}
    for name, key, reports in (('reports', 'post_commit_report_generation', True), ('figures', 'post_commit_generation', False)):
        seen = []
        for domain in (d for d, c in CAPABILITIES.items() if (c.reports if reports else c.financial)):
            for load in _loads(db, domain, 1):
                outcome = safe_generation_outcome(load.meta.get(key)) if load.meta.get(key) else None
                if outcome and load.finished_at:
                    seen.append((utc(load.finished_at), outcome))
        state = 'unknown'
        if seen:
            outcome = max(seen, key=lambda row: row[0])[1]
            if outcome.get('reason') in {'environment_disabled', 'report_environment_disabled', 'financial_environment_disabled'}:
                state = 'off'
            elif outcome.get('state') in {'completed', 'failed'} or outcome.get('reason') == 'runtime_source_disabled':
                state = 'on'
        found[name] = state
    return found


def _page(locator):
    match = re.search(r'\bp(?:age|\.)?\s*(\d{1,4})\b', locator or '', re.I)
    return int(match[1]) if match else None


def try_it(factory, source):
    """The first draft the newest load of this source could give. Nothing is saved, and nobody is told."""
    if source not in DOMAINS:
        raise SocialError('SOURCE_NOT_ELIGIBLE', 'Drafts can’t be written from this source yet.', 422)
    adapter = import_module('backend.seeding.source_observations' if __package__.startswith('backend.') else 'seeding.source_observations')
    deadline, loaded = time.monotonic() + SECONDS, False
    for reports in (False, True):
        for domain in DOMAINS[source]:
            selected = capability(domain)
            if not (selected.reports if reports else selected.financial):
                continue
            with factory() as db:
                load = next(iter(_loads(db, domain)), None)
                job = load.id if load else None
            if job is None:
                continue
            loaded = True
            try:
                ids = source_records(factory, domain=domain, ingestion_id=job, reports=reports, page=1)['record_ids'][:RECORDS]
            except SocialError as error:
                if error.status >= 500:
                    raise
                continue
            read = getattr(adapter, selected.report_reader if reports else selected.financial_reader)
            for record in ids:
                if time.monotonic() > deadline:
                    raise SocialError('TRY_IT_TOO_SLOW', 'Reading this source took too long. Nothing was saved.', 503)
                try:
                    value = SourceObservation.model_validate(read(factory, record_id=record, ingestion_id=job))
                    if not value.committed or value.fixture or value.quarantined or not value.publishable:
                        continue
                    words = render(value)
                except adapter.SourceObservationUnavailable as error:
                    if getattr(error, 'operational', False):
                        raise SocialError('SOURCE_SELECTION_UNAVAILABLE', 'We can’t read this source right now.', 503) from None
                    continue
                except (SocialError, ValueError):
                    continue
                proof = evidence_items(value)[0]
                return {'source': source, 'found': True, 'why': None, 'words': words, 'figure': _figure(factory, words, proof.document_url),
                        'proof': {'label': proof.publisher, 'page': _page(proof.locator), 'url': proof.document_url}}
    return {'source': source, 'found': False, 'words': None, 'figure': None, 'proof': None,
            'why': 'Nothing in its last load has all the proof a draft needs.' if loaded else 'It hasn’t loaded yet, so there is nothing to write from.'}


def _figure(factory, words, url):
    from importlib.util import find_spec
    if find_spec('services.post_figures') is None:
        return None
    from services.post_figures import find
    with factory() as db:
        return find(db, words, [url])
