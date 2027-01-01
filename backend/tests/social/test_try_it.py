"""Try it writes nothing, and says nothing it can't show proof for."""
from datetime import datetime, timedelta
import sys
from types import ModuleType

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import sessionmaker

from admin_gate import refusals
from models import IngestionJob, IngestionStatus
from services.generation_outcome import COUNTERS
from social.generation.api import router
from social.generation.models import SourceCursor, SourceEvent
from social.generation.try_it import _page, nightly, try_it
from social.models import SocialAuditEvent, SocialCommandReceipt, SocialPost
from social.service import SocialError
from test_api_admin import make_client
from test_domain_support import db
from test_generation import observation

ZERO = dict.fromkeys(COUNTERS, 0)


@pytest.fixture
def jobs(db):
    IngestionJob.__table__.create(db.get_bind(), checkfirst=True)
    def add(domain, hours=1, mode='live', status=IngestionStatus.COMPLETED, dry=False, errors=(), **meta):
        row = IngestionJob(domain=domain, status=status, dry_run=dry, errors=list(errors), meta={'source_mode': mode, **meta},
                           started_at=datetime(2026, 12, 31), finished_at=datetime(2027, 1, 1) - timedelta(hours=hours))
        db.add(row); db.commit()
        return row.id
    return add


@pytest.fixture
def reader(monkeypatch):
    module = ModuleType('seeding.source_observations')
    class Unavailable(Exception):
        def __init__(self, message='', operational=False):
            self.operational = operational
            super().__init__(message)
    module.SourceObservationUnavailable = Unavailable
    module.read_native_financial_record_ids = lambda factory, **_: ()
    module.read_county_budget_record_ids = lambda factory, **_: (2, 1)
    module.read_county_budget_observation = lambda factory, *, record_id, ingestion_id: observation(ingestion_id, source_key=f'county:{record_id}').model_dump(mode='json')
    monkeypatch.setitem(sys.modules, module.__name__, module)
    return module


def factory(db):
    db.rollback()
    return sessionmaker(bind=db.get_bind(), expire_on_commit=False)


def test_it_shows_the_words_and_their_proof_and_saves_nothing(db, jobs, reader):
    jobs('counties_budget')
    found = try_it(factory(db), 'cob')
    assert found['found'] is True and 'County fixture' in found['words'] and '123' in found['words'], found['words']
    assert found['proof']['url'].startswith('https://') and found['proof']['label']
    for model in (SocialPost, SourceCursor, SourceEvent, SocialCommandReceipt, SocialAuditEvent):
        assert db.scalar(select(func.count()).select_from(model)) == 0


def test_a_record_without_its_proof_is_passed_over(db, jobs, reader):
    jobs('counties_budget')
    read = reader.read_county_budget_observation
    def only_one(factory, *, record_id, ingestion_id):
        if record_id == 2:
            raise reader.SourceObservationUnavailable('no proof')
        return read(factory, record_id=record_id, ingestion_id=ingestion_id)
    reader.read_county_budget_observation = only_one
    assert try_it(factory(db), 'cob')['found'] is True
    reader.read_county_budget_observation = lambda factory, **_: (_ for _ in ()).throw(reader.SourceObservationUnavailable('no proof'))
    reader.read_county_report_observation = reader.read_county_budget_observation
    assert try_it(factory(db), 'cob') == {'source': 'cob', 'found': False, 'why': 'Nothing in its last load has all the proof a draft needs.', 'words': None, 'figure': None, 'proof': None}


@pytest.mark.parametrize('load', [dict(mode='fixture'), dict(dry=True), dict(status=IngestionStatus.FAILED), dict(errors=['x'])])
def test_only_a_load_that_really_ran_counts(db, jobs, reader, load):
    jobs('counties_budget', **load)
    assert try_it(factory(db), 'cob')['why'] == 'It hasn’t loaded yet, so there is nothing to write from.'


def test_a_server_that_cannot_read_is_not_an_empty_source(db, jobs, reader):
    jobs('counties_budget')
    reader.read_county_budget_observation = lambda factory, **_: (_ for _ in ()).throw(reader.SourceObservationUnavailable('down', operational=True))
    with pytest.raises(SocialError, match='SOURCE_SELECTION_UNAVAILABLE'):
        try_it(factory(db), 'cob')


@pytest.mark.parametrize('source', ['treasury', 'cra', 'nobody'])
def test_a_source_that_cannot_give_drafts_is_refused(db, reader, source):
    with pytest.raises(SocialError, match='SOURCE_NOT_ELIGIBLE'):
        try_it(factory(db), source)


@pytest.mark.parametrize('outcome, state', [
    ({'state': 'disabled', 'reason': 'environment_disabled', **ZERO}, 'off'), ({'state': 'completed', 'reason': 'committed_evidence_consumed', **ZERO}, 'on'),
    ({'state': 'disabled', 'reason': 'runtime_source_disabled', **ZERO}, 'on'), ({'state': 'unavailable', 'reason': 'hook_not_executed', 'execution_unverified': True, **dict.fromkeys(COUNTERS)}, 'unknown'),
    ('nonsense', 'unknown'), (None, 'unknown')])
def test_the_nightly_choice_comes_from_what_the_load_wrote_down(db, jobs, outcome, state):
    jobs('pending_bills', 1, post_commit_generation=outcome)
    jobs('pending_bills', 90, post_commit_generation={'state': 'completed', **ZERO})
    assert nightly(db) == {'reports': 'unknown', 'figures': state}


@pytest.mark.parametrize('locator, page', [('PDF page 52; Table 3', 52), ('p. 7', 7), ('Table 2026', None), ('', None), (None, None)])
def test_the_page_is_read_from_the_proof(locator, page):
    assert _page(locator) == page


@pytest.mark.parametrize('path', ['/nightly', '/try?source=cob'])
def test_only_an_admin_gets_in(path):
    found, touched = refusals(router, 'GET', '/api/v1/admin/social/generation' + path)
    assert [status for status, _ in found] in ([401, 401, 403], [403, 401, 403]) and touched == []


def test_an_admin_reads_them_over_http(db, jobs, reader):
    jobs('counties_budget'); db.rollback()
    client = make_client(db.get_bind())
    assert client.get('/api/v1/admin/social/generation/nightly').json() == {'reports': 'unknown', 'figures': 'unknown'}
    answer = client.get('/api/v1/admin/social/generation/try?source=cob')
    assert answer.status_code == 200 and answer.json()['found'] is True, answer.text
    assert client.get('/api/v1/admin/social/generation/try?source=treasury').status_code == 422
