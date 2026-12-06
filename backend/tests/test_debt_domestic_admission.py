"""The mixed-source register cannot retire or replace accepted CBK rows."""

from contextlib import nullcontext
from copy import deepcopy
from hashlib import sha256
from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from models import Country, Entity, EntityType, Extraction, Loan, SourceDocument
from seeding import freshness
from seeding.config import SeedingSettings
from seeding.domains import national_debt as domain
from seeding.domains.national_debt import cbk_bulletin
from seeding.domains.national_debt.domestic_admission import DomesticAdmissionError
from seeding.domains.national_debt.parser import parse_debt_payload
from seeding.domains.national_debt.writer import write_fixture_debt_records, write_verified_debt_records
from seeding.types import DomainRunContext
from services.receipt_store import LocalReceiptStore
from test_national_gdp_source_creation import pg


def _snapshot(db):
    return {table.name: deepcopy(db.execute(select(table).order_by(table.c.id)).mappings().all())
            for table in (Loan.__table__, SourceDocument.__table__, Extraction.__table__, Entity.__table__)}


def _world_bank_record(amount):
    return dict(entity_name='National Government', entity_type='national', lender='World Bank (test)',
                principal=amount, outstanding=amount, currency='KES', issue_date='2025-01-01',
                debt_category='external_multilateral', publisher='World Bank', source_title='IDS test series',
                source_url='https://api.worldbank.org/v2/country/KEN/indicator/DT.DOD.MIBR.CD')


@pytest.mark.parametrize('last_row', ['June 100.0 200.0 0.0 12.0 5.0', 'May 100.0 201.0 0.0 12.0 5.0 9.0 327.0'])
def test_partial_or_conflicting_latest_bulletin_month_refuses(last_row):
    table = '2025/2026\nMay 100.0 200.0 0.0 12.0 5.0 9.0 326.0\n' + last_row
    assert cbk_bulletin._parse_latest_month_row(table) is None


@pytest.fixture
def bulletin_edition(tmp_path, monkeypatch):
    store = LocalReceiptStore(tmp_path/'cbk')

    def edition(month, *, advances='5.0', version='normal', discover_legacy=False):
        settings = SeedingSettings()
        if discover_legacy:
            origin = 'https://www.centralbank.go.ke/uploads/statistical_bulletin/'
            url = f'{origin}Statistical Bulletin {month} 2026.pdf'
        else:
            url = f'https://centralbank.go.ke/wp-content/uploads/documents/test-{month.lower()}-{version}.pdf'
            settings = SeedingSettings(cbk_statistical_bulletin_url=url)
        body = f'%PDF-1.7\nsynthetic native parser fixture {month} {advances} {version}'.encode()
        response = httpx.Response(200, headers={'content-type':'application/pdf'}, content=body,
                                  request=httpx.Request('GET', url))
        fiscal_year = '2026/2027' if month == 'July' else '2025/2026'
        page = cbk_bulletin._located_text(
            f'Composition of Government Gross Domestic Debt\nShillings million\n{fiscal_year}\n'
            f'{month} 100.0 200.0 0.0 12.0 {advances} 9.0 {321 + float(advances):.1f}',
            57)
        monkeypatch.setattr(cbk_bulletin, '_extract_domestic_debt_page_text', lambda _: page)

        def get(request_url, **kwargs):
            if discover_legacy and request_url == settings.cbk_statistical_bulletin_page_url:
                return httpx.Response(200, text=f'<a href="{url}">Statistical Bulletin</a>',
                                      request=httpx.Request('GET', request_url))
            assert request_url == url.replace(' ', '%20')
            return response

        client = SimpleNamespace(get=get, receipt_store=store)
        records = cbk_bulletin.fetch_domestic_debt_from_cbk_bulletin(client, settings)
        return parse_debt_payload({'loans': records}), sha256(body).hexdigest()

    return edition


@pytest.fixture
def debt_case(db_session, seed_country, bulletin_edition):
    db_session.add(Entity(country_id=seed_country.id, canonical_name='National Government',
                          type=EntityType.NATIONAL, slug='national-government'))
    db_session.commit()
    june, _ = bulletin_edition('June')
    write_verified_debt_records(db_session, june + parse_debt_payload({'loans': [_world_bank_record(20)]}),
                                dataset_id='national-debt', job_id=None)
    db_session.commit()
    return bulletin_edition


def _bootstrap_empty_register(engine):
    with Session(engine) as db, db.begin():
        kenya = Country(iso_code='KEN', name='Kenya', currency='KES', timezone='Africa/Nairobi', default_locale='en_KE')
        db.add(kenya)
        db.flush()
        db.add(Entity(country_id=kenya.id, canonical_name='National Government',
                      type=EntityType.NATIONAL, slug='national-government'))


@pytest.mark.parametrize(('mode', 'isolation'), [
    ('fixture', 'REPEATABLE READ'), ('fixture', 'SERIALIZABLE'), ('verified', 'REPEATABLE READ'),
])
def test_native_writer_refuses_snapshot_opened_before_register_initialization(pg, bulletin_edition, mode, isolation):
    _bootstrap_empty_register(pg)
    if mode == 'fixture':
        write = write_fixture_debt_records
        first = parse_debt_payload({'loans': [_world_bank_record(20)]})
        stale_records = parse_debt_payload({'loans': [{**_world_bank_record(10), 'issue_date': '2024-01-01'}]})
    else:
        write = write_verified_debt_records
        first, _ = bulletin_edition('July')
        stale_records, _ = bulletin_edition('June')

    with pg.connect().execution_options(isolation_level=isolation) as connection, Session(connection) as stale:
        assert stale.scalar(select(func.count(Loan.id))) == 0
        with Session(pg) as fresh, fresh.begin():
            assert write(fresh, first, 'national-debt', None) == (len(first), 0)
            fresh.flush()
            after_first = _snapshot(fresh)
        assert stale.scalar(select(func.count(Loan.id))) == 0
        with pytest.raises(DomesticAdmissionError, match='READ COMMITTED'):
            write(stale, stale_records, 'national-debt', None)
        stale.commit()

    with Session(pg) as check:
        assert _snapshot(check) == after_first


def test_read_committed_initializer_observes_the_already_committed_register(pg):
    _bootstrap_empty_register(pg)
    first = parse_debt_payload({'loans': [_world_bank_record(20)]})
    second = parse_debt_payload({'loans': [{**_world_bank_record(10), 'issue_date': '2024-01-01'}]})
    with Session(pg) as earlier:
        assert earlier.scalar(select(func.count(Loan.id))) == 0
        with Session(pg) as later, later.begin():
            assert write_fixture_debt_records(later, first, 'national-debt', None) == (1, 0)
        assert write_fixture_debt_records(earlier, second, 'national-debt', None) == (0, 1)
        earlier.commit()
    with Session(pg) as check:
        rows = check.scalars(select(Loan)).all()
        assert len(rows) == 1 and rows[0].outstanding == 10


@pytest.mark.parametrize('pending_provenance', [False, True])
def test_read_committed_stock_replay_preserves_peer_history_and_caller_edit(pg, bulletin_edition, pending_provenance):
    _bootstrap_empty_register(pg)
    june, _ = bulletin_edition('June')
    with Session(pg) as db, db.begin():
        write_verified_debt_records(db, june, 'national-debt', None)
    stmt = select(Loan).where(Loan.lender.contains('Treasury Bills'))
    with Session(pg, autoflush=False) as stale:
        held = stale.scalar(stmt)
        assert held.provenance[-1]['measurement_period'] == '2026-06'
        july, _ = bulletin_edition('July')
        with Session(pg) as peer, peer.begin():
            write_verified_debt_records(peer, july, 'national-debt', None)
        with Session(pg) as reader:
            accepted = deepcopy(reader.scalar(stmt).provenance)

        if pending_provenance:
            caller_draft = [*held.provenance, {'caller_note': 'annotation under review'}]
            held.provenance = caller_draft
            with pytest.raises(DomesticAdmissionError, match='pending loan provenance conflicts'):
                write_verified_debt_records(stale, july, 'national-debt', None)
            assert held.provenance == caller_draft and held in stale.dirty
        else:
            held.page_ref = 'Caller review reference'
            write_verified_debt_records(stale, july, 'national-debt', None)
            stale.commit()

    with Session(pg) as reader:
        row = reader.scalar(stmt)
        assert row.provenance[:len(accepted)] == accepted
        assert len(row.provenance) == len(accepted) + (not pending_provenance)
        assert row.page_ref == (None if pending_provenance else 'Caller review reference')


def test_fixture_cannot_use_a_cached_publisher_identity_to_bypass_the_stock_gate(pg, bulletin_edition):
    _bootstrap_empty_register(pg)
    records, _ = bulletin_edition('June')
    with Session(pg) as peer, peer.begin():
        write_verified_debt_records(peer, records, 'national-debt', None)
    with Session(pg) as peer, peer.begin():
        source = peer.scalar(select(SourceDocument))
        source_id, publisher = source.id, source.publisher
        source.publisher = 'Unreviewed publisher'

    with Session(pg) as stale:
        held = stale.get(SourceDocument, source_id)
        assert held.publisher == 'Unreviewed publisher'
        with Session(pg) as peer, peer.begin():
            peer.get(SourceDocument, source_id).publisher = publisher
        with Session(pg) as peer:
            accepted = _snapshot(peer)
        fixture = parse_debt_payload({'loans': [_world_bank_record(10)]})
        with pytest.raises(DomesticAdmissionError, match='Fixture-only mode'):
            write_fixture_debt_records(stale, fixture, 'national-debt', None)
        assert held.publisher == 'Unreviewed publisher'

    with Session(pg) as peer:
        assert _snapshot(peer) == accepted


def test_read_committed_writer_accepts_a_proven_bulletin_from_legacy_discovery(pg, bulletin_edition):
    _bootstrap_empty_register(pg)
    records, digest = bulletin_edition('June', discover_legacy=True)
    assert len(records) == 5
    with Session(pg) as db, db.begin():
        assert write_verified_debt_records(db, records, 'national-debt', None) == (5, 0)

    with Session(pg) as check:
        doc = check.scalar(select(SourceDocument))
        assert '/uploads/statistical_bulletin/' in doc.url
        assert '%20' in doc.url and ' ' not in doc.url
        rows = check.scalars(select(Loan)).all()
        assert len(rows) == 5
        assert {row.provenance[-1]['source_evidence'][0]['receipt']['digest'] for row in rows} == {digest}

    with Session(pg) as check, check.begin():
        doc = check.scalar(select(SourceDocument))
        source_id = doc.id
        doc.url = doc.url.replace('%20', ' ')
    with Session(pg) as check, check.begin():
        fixtures = parse_debt_payload({'loans': [_world_bank_record(10)]})
        with pytest.raises(DomesticAdmissionError, match='Fixture-only mode'):
            write_fixture_debt_records(check, fixtures, 'national-debt', None)
        assert write_verified_debt_records(check, records, 'national-debt', None) == (0, 5)
    with Session(pg) as check:
        assert check.scalars(select(SourceDocument.id)).all() == [source_id]
        assert '%20' in check.get(SourceDocument, source_id).url


def test_cbk_307_with_live_external_creditors_refuses_entire_register(db_session, debt_case, monkeypatch):
    before = _snapshot(db_session)

    def moved(url, **kwargs):
        response = httpx.Response(307, text='Publisher listing moved', request=httpx.Request('GET', url))
        return response.raise_for_status()

    monkeypatch.setattr(domain, 'create_http_client', lambda _: nullcontext(SimpleNamespace(get=moved)))
    monkeypatch.setattr(domain.fetcher, 'fetch_external_debt_from_wb_ids', lambda *a: [])
    monkeypatch.setattr(domain.fetcher, 'fetch_external_creditors', lambda *a, **k: {
        'loans': [_world_bank_record(10)], 'year': 2025, 'creditors': ['fixture'], 'coverage': {},
    })
    try:
        result = domain.run(db_session, SeedingSettings(), DomainRunContext(since=None, dry_run=False))
        db_session.commit()
        assert (result.items_processed, result.items_created, result.items_updated) == (0, 0, 0)
        assert result.errors and freshness.get('national_debt')['mode'] == 'refused'
        assert _snapshot(db_session) == before
    finally:
        freshness.reset('national_debt')


def test_fixture_only_mode_cannot_replace_accepted_rows(db_session, debt_case):
    before = _snapshot(db_session)
    settings = SeedingSettings(live_pdf_fetch_enabled=False)
    try:
        result = domain.run(db_session, settings, DomainRunContext(since=None, dry_run=False))
        db_session.commit()
        assert result.items_processed == 0 and 'Fixture-only mode' in result.errors[0]
        assert _snapshot(db_session) == before
    finally:
        freshness.reset('national_debt')


def test_a_dropped_live_row_refuses_before_external_reconciliation(db_session, debt_case, monkeypatch):
    before = _snapshot(db_session)
    malformed = _world_bank_record(10)
    del malformed['issue_date']
    monkeypatch.setattr(domain.fetcher, 'fetch_debt_payload', lambda *args: {'loans': [malformed]})
    try:
        result = domain.run(db_session, SeedingSettings(), DomainRunContext(since=None, dry_run=False))
        db_session.commit()
        assert result.items_processed == 0 and 'lost a row during parsing' in result.errors[0]
        assert _snapshot(db_session) == before
    finally:
        freshness.reset('national_debt')


@pytest.mark.parametrize(('variant','message'), [
    ('older', 'older than stored'), ('partial', 'complete register'), ('unqualified', 'qualified bulletin'),
    ('conflicting_amount', 'conflicts with a stored'), ('conflicting_editions', 'conflicting bulletin vintages'),
    ('lost_retention', 'does not match the admitted'),
])
def test_failed_domestic_admission_preserves_rows_and_provenance(db_session, debt_case, monkeypatch, variant, message):
    before = _snapshot(db_session)
    records, _ = debt_case('May' if variant == 'older' else 'June', advances='3.0', version=variant)
    if variant == 'partial':
        records.pop()
    elif variant == 'unqualified':
        records[0].source_evidence = None
    elif variant == 'conflicting_editions':
        different, _ = debt_case('June', advances='3.0', version='different')
        records[-1] = different[-1]
    elif variant == 'lost_retention':
        # The later edition clears chronology, then loses bytes during persistence.
        records, _ = debt_case('July', advances='3.0', version=variant)
        store = records[0].source_evidence[0]['_response_receipt']._store
        monkeypatch.setattr(store, 'read', lambda _: None)
    records += parse_debt_payload({'loans': [_world_bank_record(10)]})
    with pytest.raises(DomesticAdmissionError, match=message):
        write_verified_debt_records(db_session, records, dataset_id='national-debt', job_id=None)
    db_session.commit()
    assert _snapshot(db_session) == before


def test_later_qualified_decrease_updates_existing_rows(db_session, debt_case):
    identities = select(Loan.id, Loan.lender).order_by(Loan.id)
    prior = db_session.execute(identities).all()
    records, digest = debt_case('July', advances='0.0')
    records += parse_debt_payload({'loans': [_world_bank_record(10)]})
    created, updated = write_verified_debt_records(db_session, records, dataset_id='national-debt', job_id=None)
    db_session.commit()
    assert created == 0 and updated == 6
    assert db_session.execute(identities).all() == prior
    row = db_session.scalar(select(Loan).where(Loan.lender == 'Advances from Commercial Banks'))
    assert row.outstanding == 0
    assert row.provenance[-1]['measurement_period'] == '2026-07'
    assert row.provenance[-1]['source_evidence'][0]['receipt']['digest'] == digest
    assert row.provenance[-2]['measurement_period'] == '2026-06'
