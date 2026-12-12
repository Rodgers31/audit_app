"""Annual WDI writes must keep the exact accepted observation and receipt."""

from datetime import datetime
from decimal import Decimal
import json
import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient
import httpx
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from models import Base, Country, EconomicIndicator, Extraction, SourceDocument
from seeding.config import SeedingSettings
from seeding.domains.economic_indicators import fetcher, parser, writer
from seeding.http_client import SeedingHttpClient
from seeding.types import DomainRunContext
from services.receipt_store import LocalReceiptStore
from tests.acceptance_owned_pg import owned_schema


FIXTURES = Path(__file__).parent / 'fixtures' / 'economic'
SERIES = {
    'inflation_rate': ('FP.CPI.TOTL.ZG', 'wdi-inflation-kenya-2025-2026-11-11.json', Decimal('4.1')),
    'cpi_index': ('FP.CPI.TOTL', 'wdi-cpi-kenya-2025-2026-11-11.json', Decimal('267.8')),
}


@pytest.fixture(params=['sqlite', 'postgres'])
def database(request, tmp_path):
    if request.param == 'postgres':
        if os.environ.get('REFRESH_FIXTURE_OWNED') != 'true':
            pytest.skip('requires the owned PostgreSQL fixture')
        with owned_schema() as (engine, _):
            yield engine
    else:
        engine = create_engine(f'sqlite:///{tmp_path}/annual.sqlite')
        try:
            yield engine
        finally:
            engine.dispose()


@pytest.fixture
def writer_env(database, tmp_path, monkeypatch):
    Base.metadata.create_all(database)
    with Session(database) as session, session.begin():
        session.add(Country(iso_code='KEN', name='Kenya', currency='KES', timezone='Africa/Nairobi',
                            default_locale='en_KE'))
    codes = {info[0] for info in SERIES.values()}
    monkeypatch.setattr(fetcher, '_WB_INDICATORS', {k: v for k, v in fetcher._WB_INDICATORS.items() if k in codes})
    return database, SeedingSettings(http_cache_enabled=False), LocalReceiptStore(tmp_path / 'custody')


def _record(env, kind, *, change=None):
    _, settings, store = env
    code, name, _ = SERIES[kind]
    body = (FIXTURES / name).read_bytes()
    if change:
        payload = json.loads(body)
        change(payload[0], payload[1][0])
        body = json.dumps(payload).encode()

    def deliver(request):
        if request.url.path.endswith('/' + code):
            return httpx.Response(200, headers={'content-type': 'application/json'}, content=body)
        return httpx.Response(404)

    with SeedingHttpClient(settings, client=httpx.Client(transport=httpx.MockTransport(deliver)),
                           receipt_store=store) as client:
        return parser.parse_economic_payload(fetcher._fetch_wb_indicators(client))[0]


def _write(env, *records):
    engine, settings, _ = env
    with Session(engine) as session, session.begin():
        return writer.persist_economic_records(session, records, settings, DomainRunContext(since=None, dry_run=False))


def _snapshot(env):
    with Session(env[0]) as session:
        return [session.execute(select(model.__table__).order_by(model.id)).mappings().all()
                for model in (EconomicIndicator, SourceDocument, Extraction)]


@pytest.mark.parametrize('kind', SERIES)
@pytest.mark.parametrize('case', ['same_edition_changed_cell', 'older_edition', 'missing_evidence'])
def test_unqualified_replay_preserves_annual_value_and_receipt(writer_env, kind, case):
    assert _write(writer_env, _record(writer_env, kind)).created == 1
    before = _snapshot(writer_env)

    def alter(meta, row):
        if case == 'older_edition':
            meta['lastupdated'] = '2026-07-13'
        row['value'] += 1

    candidate = _record(writer_env, kind, change=alter)
    if case == 'missing_evidence':
        candidate.metadata.pop('source_evidence')
    assert candidate.value != SERIES[kind][2]
    result = _write(writer_env, candidate)
    assert _snapshot(writer_env) == before
    assert (result.updated, result.created, result.skipped) == (0, 0, 1) and result.errors


@pytest.mark.parametrize('kind', SERIES)
def test_later_wdi_edition_is_admitted_and_replays_without_receipt_churn(writer_env, kind):
    # WDI Database Archives source 57, country KEN, YR2025, version 202607.
    # Reconstruct the older Indicators API envelope with those publisher cells.
    old_value = 4.06912878540729 if kind == 'inflation_rate' else 267.825434002955

    def older(meta, row):
        meta['lastupdated'] = '2026-07-13'
        row['value'] = old_value

    assert _write(writer_env, _record(writer_env, kind, change=older)).created == 1
    before = _snapshot(writer_env)
    assert _write(writer_env, _record(writer_env, kind)).updated == 1
    rows, sources, receipts = revised = _snapshot(writer_env)
    assert [len(table) for table in revised] == [1, 1, 2]
    assert rows[0]['id'] == before[0][0]['id'] and sources == before[1] and receipts[:1] == before[2]
    assert rows[0]['indicator_date'] == datetime(2025, 12, 31) and rows[0]['value'] == SERIES[kind][2]
    evidence = rows[0]['metadata']['source_evidence'][0]
    assert evidence['receipt']['extraction_id'] == receipts[-1]['id']
    assert Decimal(evidence['raw_value']) != Decimal(str(old_value))

    replay = _write(writer_env, _record(writer_env, kind))
    assert replay.updated == replay.created == replay.skipped == 0 and replay.errors == []
    assert _write(writer_env, _record(writer_env, kind, change=older)).errors
    assert _snapshot(writer_env) == revised


@pytest.mark.parametrize('kind', SERIES)
@pytest.mark.parametrize('case', ['monthly_frequency', 'month_end', 'different_basis', 'different_code',
                                 'wrong_base', 'wrong_publisher_date', 'same_display_changed_raw', 'lost_prior'])
def test_refuses_wrong_annual_identity_and_missing_custody(writer_env, kind, case):
    assert _write(writer_env, _record(writer_env, kind)).created == 1
    before = _snapshot(writer_env)

    def alter(meta, row):
        row['value'] += 0.00001
        if case == 'wrong_base':
            row['indicator']['value'] = 'Consumer price index (2019 = 100)'
        if case == 'wrong_publisher_date':
            meta['lastupdated'] = '20251231'

    candidate = _record(writer_env, kind, change=alter)
    if case == 'monthly_frequency':
        candidate.metadata['frequency'] = 'monthly'
    elif case == 'month_end':
        candidate.indicator_date = datetime(2025, 11, 30)
    elif case == 'different_basis':
        candidate.metadata['observation_basis'] = 'official_estimate'
    elif case == 'different_code':
        candidate.metadata['source_evidence'] = _record(
            writer_env, next(k for k in SERIES if k != kind)).metadata['source_evidence']
    elif case == 'lost_prior':
        prior_digest = before[2][0]['extracted_json']['response_receipt']['digest']
        writer_env[2]._path(prior_digest).unlink()
    assert candidate.value == SERIES[kind][2]
    assert _write(writer_env, candidate).errors
    assert _snapshot(writer_env) == before


@pytest.mark.parametrize('kind', SERIES)
def test_late_custody_loss_keeps_the_old_receipt(writer_env, monkeypatch, kind):
    assert _write(writer_env, _record(writer_env, kind, change=lambda meta, _: meta.update(lastupdated='2026-07-13'))).created == 1
    before = _snapshot(writer_env)
    candidate = _record(writer_env, kind)
    digest = candidate.metadata['source_evidence'][0]['receipt']['digest']
    store = writer_env[2]
    read = store.read
    reads = []

    def lose_during_persistence(key):
        if key == digest:
            reads.append(key)
            if len(reads) == 2:
                store._path(digest).unlink()
        return read(key)

    monkeypatch.setattr(store, 'read', lose_during_persistence)
    result = _write(writer_env, candidate)
    assert 'stored WDI cell failed qualification' in result.errors[0]
    assert len(reads) == 2 and _snapshot(writer_env) == before


def test_writer_reads_the_current_receipt_after_a_competing_revision(writer_env):
    kind = 'cpi_index'
    assert _write(writer_env, _record(writer_env, kind, change=lambda meta, _: meta.update(lastupdated='2026-07-13'))).created == 1
    engine, settings, _ = writer_env
    with Session(engine) as stale:
        prior = stale.scalar(select(EconomicIndicator))
        prior_receipt = prior.meta['source_evidence'][0]['receipt']['extraction_id']
        assert _write(writer_env, _record(writer_env, kind)).updated == 1
        approved = _snapshot(writer_env)
        assert prior_receipt != approved[0][0]['metadata']['source_evidence'][0]['receipt']['extraction_id']
        conflicting = _record(writer_env, kind, change=lambda _, row: row.update(value=row['value'] + 1))
        result = writer.persist_economic_records(stale, [conflicting], settings, DomainRunContext(since=None, dry_run=False))
        stale.commit()
    assert result.errors and _snapshot(writer_env) == approved


def test_revision_preserves_a_legacy_timezone_shifted_annual_row(writer_env):
    kind = 'inflation_rate'
    old = _record(writer_env, kind, change=lambda meta, _: meta.update(lastupdated='2026-07-13'))
    assert _write(writer_env, old).created == 1
    shifted = datetime(2025, 12, 30, 18)
    with Session(writer_env[0]) as db, db.begin():
        row = db.scalar(select(EconomicIndicator))
        stored_id = row.id
        row.indicator_date = shifted
    result = _write(writer_env, _record(writer_env, kind))
    assert result.updated == 1 and result.created == 0
    row, = _snapshot(writer_env)[0]
    assert row['id'] == stored_id and row['indicator_date'] == shifted


def test_mounted_annual_series_keep_public_period_and_receipts(writer_env, monkeypatch):
    from routers import economic

    monkeypatch.setattr(economic, 'DATABASE_AVAILABLE', True)
    engine = writer_env[0]
    def older(meta, row):
        meta['lastupdated'] = '2026-07-13'
        row['value'] += 1

    assert _write(writer_env, *[_record(writer_env, kind, change=older) for kind in SERIES]).created == 2
    assert _write(writer_env, *[_record(writer_env, kind) for kind in SERIES]).updated == 2
    ids = {row['indicator_type']: row['metadata']['source_evidence'][0]['receipt']['extraction_id']
           for row in _snapshot(writer_env)[0]}
    app = FastAPI()
    app.include_router(economic.router)

    def db():
        with Session(engine) as session:
            yield session

    app.dependency_overrides[economic.get_db] = db
    with TestClient(app) as client:
        summary = client.get('/api/v1/economic/summary')
        assert summary.status_code == 200
        assert summary.json()['inflation_rate'] == 4.1
        rate = summary.json()['qualifications']['inflation_rate']['inflation_rate']
        assert rate['status'] == 'verified' and rate['identity']['period'] == '2025'
        assert rate['receipt_id'] == ids['inflation_rate']
        for kind, (code, _, value) in SERIES.items():
            response = client.get('/api/v1/economic/indicators', params={'indicator_type': kind})
            assert response.status_code == 200
            row, = response.json()
            proof = row['qualifications'][kind]
            assert row['value'] == float(value) and row['indicator_date'].startswith('2025-12-31')
            assert proof['status'] == 'verified' and proof['identity']['period'] == '2025'
            assert proof['source_url'].endswith('/' + code) and proof['receipt_id'] == ids[kind]
