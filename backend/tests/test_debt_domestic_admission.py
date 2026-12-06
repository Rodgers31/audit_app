"""The mixed-source register cannot retire or replace accepted CBK rows."""

from contextlib import nullcontext
from copy import deepcopy
from datetime import date, timedelta
from decimal import Decimal
from hashlib import sha256
from types import SimpleNamespace
from urllib.parse import parse_qs

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from models import Base, Country, Entity, EntityType, Extraction, Loan, SourceDocument
from seeding import cbk_catalogue, freshness
from seeding.config import SeedingSettings
from seeding.domains import national_debt as domain
from seeding.domains.national_debt import cbk_bulletin
from seeding.domains.national_debt.domestic_admission import DomesticAdmissionError
from seeding.domains.national_debt.parser import parse_debt_payload
from seeding.domains.national_debt.writer import write_fixture_debt_records, write_verified_debt_records
from seeding.types import DomainRunContext
from services.receipt_store import LocalReceiptStore
from test_national_gdp_source_creation import pg
from tests.acceptance_owned_pg import owned_schema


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

    def edition(month, *, advances='5.0', version='normal', legacy_url=False, discover_migrated=False):
        if legacy_url:
            origin = 'https://www.centralbank.go.ke/uploads/statistical_bulletin/'
            url = f'{origin}Statistical Bulletin {month} 2026.pdf'
        elif discover_migrated:
            url = f'https://centralbank.go.ke/wp-content/uploads/documents/75890805_Statistical-Bulletin-{month}-2026.pdf'
            _catalogue_response(monkeypatch, 200, json={'success': True, 'data': {
                'rows': f'<tr><td><a href="{url}">Statistical Bulletin</a></td></tr>', 'pagination': '',
            }})
        else:
            url = f'https://centralbank.go.ke/wp-content/uploads/documents/test-{month.lower()}-{version}.pdf'
        settings = SeedingSettings(cbk_statistical_bulletin_url=None if discover_migrated else url)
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
            assert request_url == url.replace(' ', '%20')
            return response

        client = SimpleNamespace(get=get, receipt_store=store)
        records = cbk_bulletin.fetch_domestic_debt_from_cbk_bulletin(client, settings)
        return parse_debt_payload({'loans': records}), sha256(body).hexdigest()

    return edition


def _catalogue_response(monkeypatch, status, **kwargs):
    calls = []

    def receive(request):
        assert request.method == 'POST' and str(request.url) == cbk_catalogue.CBK_CATALOGUE_POST_URL
        form = parse_qs(request.content.decode())
        assert form.get('action') == ['get_filtered_documents'] and form.get('parent_id') == ['11498']
        calls.append(request)
        return httpx.Response(status, **kwargs)

    def client(**settings):
        return httpx.Client(transport=httpx.MockTransport(receive), **settings)

    monkeypatch.setattr(cbk_catalogue, 'httpx', SimpleNamespace(Client=client))
    return calls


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


@pytest.fixture
def cbk_transport_pg():
    with owned_schema() as (engine, _):
        Base.metadata.create_all(engine)
        yield engine


def test_read_committed_writer_accepts_a_proven_legacy_bulletin_receipt(cbk_transport_pg, bulletin_edition):
    _bootstrap_empty_register(cbk_transport_pg)
    records, digest = bulletin_edition('June', legacy_url=True)
    assert len(records) == 5
    with Session(cbk_transport_pg) as db, db.begin():
        assert write_verified_debt_records(db, records, 'national-debt', None) == (5, 0)

    with Session(cbk_transport_pg) as check:
        doc = check.scalar(select(SourceDocument))
        assert '/uploads/statistical_bulletin/' in doc.url
        assert '%20' in doc.url and ' ' not in doc.url
        rows = check.scalars(select(Loan)).all()
        assert len(rows) == 5
        assert {row.provenance[-1]['source_evidence'][0]['receipt']['digest'] for row in rows} == {digest}

    with Session(cbk_transport_pg) as check, check.begin():
        doc = check.scalar(select(SourceDocument))
        source_id = doc.id
        doc.url = doc.url.replace('%20', ' ')
    with Session(cbk_transport_pg) as check, check.begin():
        fixtures = parse_debt_payload({'loans': [_world_bank_record(10)]})
        with pytest.raises(DomesticAdmissionError, match='Fixture-only mode'):
            write_fixture_debt_records(check, fixtures, 'national-debt', None)
        assert write_verified_debt_records(check, records, 'national-debt', None) == (0, 5)
    with Session(cbk_transport_pg) as check:
        assert check.scalars(select(SourceDocument.id)).all() == [source_id]
        assert '%20' in check.get(SourceDocument, source_id).url


def test_migrated_catalogue_with_same_bulletin_preserves_legacy_receipts(cbk_transport_pg, bulletin_edition):
    _bootstrap_empty_register(cbk_transport_pg)
    legacy, digest = bulletin_edition('June', legacy_url=True)
    current, current_digest = bulletin_edition('June', discover_migrated=True)
    assert current_digest == digest and len(current) == 5
    with Session(cbk_transport_pg) as db, db.begin():
        assert write_verified_debt_records(db, legacy, 'national-debt', None) == (5, 0)
    with Session(cbk_transport_pg) as db, db.begin():
        assert write_verified_debt_records(db, current, 'national-debt', None) == (0, 5)
    with Session(cbk_transport_pg) as db:
        rows = db.scalars(select(Loan)).all()
        assert len(rows) == 5 and db.scalar(select(func.count(Extraction.id))) == 2
        for row in rows:
            earlier, latest = [item['source_evidence'][0]['receipt'] for item in row.provenance]
            assert earlier['digest'] == latest['digest'] == digest
            assert '/uploads/statistical_bulletin/' in db.get(SourceDocument, earlier['source_document_id']).url
            assert '/wp-content/uploads/documents/' in db.get(SourceDocument, row.source_document_id).url


def test_cbk_307_with_live_external_creditors_refuses_entire_register(db_session, debt_case, monkeypatch):
    before = _snapshot(db_session)
    catalogue_calls = _catalogue_response(monkeypatch, 307, text='Publisher listing moved')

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
        assert len(catalogue_calls) == 1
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


@pytest.fixture
def signed_auction(tmp_path, monkeypatch):
    from seeding.cbk_tbill_auction import AUCTION_PARSER, AuctionEdition, AuctionRate, auction_manifest
    from seeding.domains.national_debt import tbill_publication
    from seeding.domains.national_debt.cbk_web_tables import KeyRate, TBILL_91_LABEL
    from seeding.domains.national_debt.fetcher import _tbill_yield_terms
    from services.response_receipts import capture_response, copy_receipt, seal_receipt

    store = LocalReceiptStore(tmp_path / 'auctions')
    verified_bytes = {}
    monkeypatch.setattr(tbill_publication, 'parse_auction_rate', lambda _edition, body, _date: verified_bytes[body])

    def bind(bills, issue_number, issue_date, rate):
        url = ('https://centralbank.go.ke/wp-content/uploads/statistics/'
               f'123_RESULTS-{issue_number}-091-2-182-3-364-DATED-{issue_date:%d-%m-%Y}.pdf')
        body = f'%PDF-1.7\nSynthetic auction notice {issue_number}:{rate}'.encode()
        auction = AuctionRate(AuctionEdition(issue_date, issue_number, url), issue_date - timedelta(days=4),
                              Decimal(rate), Decimal(rate), sha256(body).hexdigest())
        verified_bytes[body] = auction
        response = httpx.Response(200, content=body, request=httpx.Request('GET', url),
                                  headers={'content-type': 'application/pdf'})
        captured = capture_response(response, store, source_kind='pdf')
        bills.auction_receipt = seal_receipt(copy_receipt(captured, parser_version=AUCTION_PARSER),
                                           auction_manifest(auction))
        bills.interest_terms = _tbill_yield_terms({'outstanding': bills.outstanding}, {
            'rate': KeyRate(TBILL_91_LABEL, float(rate), issue_date.strftime('%d/%m/%Y'), issue_date),
            'source_url': url, 'source_title': 'CBK — Treasury Bills Auction Results',
            'retrieved_at': issue_date.isoformat(), 'auction': auction,
        })

    return store, bind


def test_stock_only_replay_keeps_an_auction_committed_after_loading_the_loan(pg, bulletin_edition, signed_auction):
    _bootstrap_empty_register(pg)
    store, bind = signed_auction

    def publish(db, issue=None, issued=None, rate=None):
        records, _ = bulletin_edition('June')
        if issue is not None:
            bill = next(record for record in records if record.debt_category == 'domestic_bills')
            bind(bill, issue, issued, rate)
        return write_verified_debt_records(db, records, 'national-debt', None, auction_store=store)

    stmt = select(Loan).where(Loan.lender.contains('Treasury Bills'))
    with Session(pg) as db, db.begin():
        publish(db, '2710', date(2026, 11, 30), '8.7472')
    with Session(pg, autoflush=False) as stale:
        initial = stale.scalar(stmt)
        assert initial.provenance[-1]['interest_terms']['rate_pct'] == 8.7472
        with Session(pg) as peer, peer.begin():
            publish(peer, '2711', date(2026, 12, 7), '8.7493')
        with Session(pg) as reader:
            peer_row = reader.scalar(stmt)
            accepted = deepcopy(peer_row.provenance)
            stock = peer_row.outstanding
            receipt_id = accepted[-1]['auction_receipt_id']
        assert accepted[-1]['interest_terms']['rate_pct'] == 8.7493
        publish(stale)
        stale.commit()

    with Session(pg) as reader:
        current = reader.scalar(stmt)
        assert current.outstanding == stock
        assert current.provenance[:len(accepted)] == accepted
        last = current.provenance[-1]
        assert last['auction_receipt_id'] == receipt_id
        assert last['interest_terms']['rate_pct'] == 8.7493
        assert last['interest_terms']['annual_cost_kes'] is None


def test_mounted_debt_register_retains_last_verified_tbill_rate(client, db_session, debt_case, signed_auction):
    import main

    store, bind = signed_auction

    def write_and_read(issue_number, issue_date, rate, *, variant="complete"):
        records, _ = debt_case('June')
        bills = next(record for record in records if record.debt_category == 'domestic_bills')
        if rate is not None:
            bind(bills, issue_number, issue_date, rate)
            if variant == "foreign_source":
                bills.interest_terms['rate_source']['url'] = 'https://example.invalid/other.pdf'
        records += parse_debt_payload({'loans': [_world_bank_record(20)]})
        write_verified_debt_records(db_session, records, dataset_id='national-debt', job_id=None, auction_store=store)
        db_session.commit()
        main.clear_all_caches()
        response = client.get('/api/v1/debt/loans')
        assert response.status_code == 200
        return next(row for row in response.json()['loans'] if row['lender'] == bills.lender)

    first = write_and_read('1', date(2026, 11, 16), '8.7448')
    assert first['interest_rate_pct'] == 8.7448 and first['annual_service_basis'] == 'modelled'
    checks = [
        ('1', date(2026, 11, 16), None, {}),
        ('2', date(2026, 11, 23), '9.9999', {'variant': 'foreign_source'}),
        ('1', date(2026, 11, 16), '8.7000', {}),
        ('3', date(2026, 11, 9), '9.0000', {}),
    ]
    for issue, day, rate, options in checks:
        retained = write_and_read(issue, day, rate, **options)
        assert retained['interest_rate_pct'] == 8.7448
        assert retained['interest_rate_source'] == {**first['interest_rate_source'], 'as_of': '2026-11-12'}
        assert retained['interest_rate_label'].startswith('Last verified CBK 91-day accepted-bid')
        assert retained['annual_service_cost'] is None
        assert retained['principal'] == first['principal'] and retained['outstanding'] == first['outstanding']

    newer = write_and_read('4', date(2026, 11, 23), '8.7422')
    assert newer['id'] == first['id'] and newer['outstanding'] == first['outstanding']
    assert newer['interest_rate_pct'] == 8.7422 and newer['annual_service_basis'] == 'modelled'
    assert newer['interest_rate_source']['publisher_date'] == '2026-11-19'
    assert newer['interest_rate_source']['issue_date'] == '2026-11-23'
    assert newer['interest_rate_source']['as_of'] is None

    loan = db_session.get(Loan, newer['id'])
    for field in ('rate', 'digest'):
        previous_entries = deepcopy(loan.provenance)
        modified = deepcopy(loan.provenance)
        for entry in modified:
            terms = entry['interest_terms']
            if field == 'rate' and terms['rate_source'] is not None:
                terms['rate_pct'] = 9.9999
                terms['rate_source']['accepted_bid_rate_pct'] = '9.9999'
            elif field == 'digest' and terms['rate_source'] is not None:
                terms['rate_source']['document_sha256'] = 'a' * 64
        loan.provenance = modified
        db_session.commit()
        absent = write_and_read('4', date(2026, 11, 23), None)
        assert absent['interest_rate_pct'] is None and absent['annual_service_cost'] is None
        assert absent['outstanding'] == first['outstanding']
        loan.provenance = previous_entries
        db_session.commit()
