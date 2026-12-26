"""Release-bound WEO ratio history through the public national debt response."""
import json
from datetime import datetime
from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy import update

import main
from models import DebtCategory, Entity, EntityType, FiscalSummary, ImfWeoObservation, Loan

CURRENT_ACQUISITION = '2026-11-23T02:21:39.918793+00:00'
OCTOBER_EXPORT = Path(__file__).parent / 'fixtures/imf/accepted-2026-10-27.json'


@pytest.fixture
def register(db_session, seed_country, seed_source_doc, monkeypatch):
    monkeypatch.setattr(main, 'DATABASE_AVAILABLE', True)
    monkeypatch.setattr(main, 'redis_cache', None)
    entity = Entity(country_id=seed_country.id, type=EntityType.NATIONAL,
                    canonical_name='Synthetic Treasury', slug='weo-test-treasury')
    db_session.add(entity)
    db_session.flush()
    db_session.add(Loan(entity_id=entity.id, lender='Synthetic Treasury Bill',
                        debt_category=DebtCategory.DOMESTIC_BONDS,
                        principal=100, outstanding=100, currency='KES',
                        issue_date=datetime(2020, 1, 1),
                        source_document_id=seed_source_doc.id))
    db_session.commit()


def national(client):
    main._endpoint_memory_cache.clear()
    response = client.get('/api/v1/debt/national')
    assert response.status_code == 200
    assert response.json()['status'] == 'success'
    return response.json()['data']


def add_reviewed_snapshot(db, vintage=CURRENT_ACQUISITION):
    rows = json.loads(OCTOBER_EXPORT.read_text())['rows']
    db.add_all([
        ImfWeoObservation(**{
            **row,
            'vintage': datetime.fromisoformat(vintage),
            'value': Decimal(row['value']),
        })
        for row in rows if row['indicator'] == 'GGXWDG_NGDP'
    ])
    db.commit()


def test_current_snapshot_matches_publisher_cutoff_and_national_ratio(client, db_session, register):
    # The November broader response and October export matched on all 34
    # GGXWDG_NGDP values. GDP in USD is deliberately absent from this DB.
    add_reviewed_snapshot(db_session)
    body = national(client)
    history = body['debt_to_gdp_history']
    assert body['debt_to_gdp_ratio'] == 71.3
    assert body['debt_to_gdp_year'] == 2025
    assert history['acquired_at'] == body['debt_to_gdp_vintage']
    assert history['release']['dataset_id'] == 'IMF.RES:WEO(9.0.0)'
    assert history['release']['published_at'] == '2026-10-13T02:00:00Z'
    assert history['series'] == 'KEN.GGXWDG_NGDP.A'
    assert history['latest_actual_year'] == 2025
    assert history['reporting_period'] == 'calendar_year_average_of_fiscal_years'
    assert history['coverage'] == 'central_government'
    assert history['release']['locator']['actual_year_cell'] == 'P7698'
    assert history['release']['locator']['series_row'] == 7698
    assert history['points'][0] == {'year': 1998, 'value': 38.5}
    assert history['points'][-1] == {'year': 2025, 'value': 71.3}
    assert len(history['points']) == 28


@pytest.mark.parametrize('reviewed', [True, False])
def test_ratio_labels_describe_only_the_kenya_coverage_that_was_verified(
    client, db_session, register, monkeypatch, reviewed,
):
    monkeypatch.setattr(main, '_get_regional_peers', lambda **_: [])
    acquisition = CURRENT_ACQUISITION if reviewed else '2026-12-01T12:00:00+00:00'
    add_reviewed_snapshot(db_session, acquisition)
    db_session.add(FiscalSummary(fiscal_year='2025/26', page_ref='PDF p. 12'))
    db_session.commit()
    main.clear_all_caches()

    overview = national(client)
    sustainability = client.get('/api/v1/debt/sustainability').json()
    anchor = client.get('/api/v1/fiscal/summary').json()['debt_anchor']
    actual = sustainability['debt_to_gdp']
    assert overview['debt_to_gdp_ratio'] == actual['value'] == anchor['debt_to_gdp_pct'] == 71.3
    assert overview['debt_to_gdp_year'] == actual['year'] == anchor['debt_to_gdp_year'] == 2025
    assert sustainability['projections'][0]['projected_debt_to_gdp'] == 72.9
    assert sustainability['projections'][0]['year'] == 2026
    basis = 'Kenya Central Government Gross Debt' if reviewed else 'General Government Gross Debt'
    assert all(basis in text for text in [
        overview['debt_to_gdp_basis'], actual['basis'], anchor['debt_to_gdp_basis'],
    ])
    if reviewed:
        history = overview['debt_to_gdp_history']
        assert history['coverage'] == actual['coverage'] == 'central_government'
        assert history['release'] == actual['release']
    else:
        assert overview['debt_to_gdp_history'] is None
        assert 'coverage' not in actual


def test_unknown_identical_acquisition_cannot_borrow_reviewed_release(client, db_session, register):
    add_reviewed_snapshot(db_session)
    add_reviewed_snapshot(db_session, '2026-12-01T12:00:00.000001+00:00')
    body = national(client)
    assert body['debt_to_gdp_ratio'] == 71.3
    assert body['debt_to_gdp_history']['acquired_at'] == body['debt_to_gdp_vintage']
    assert datetime.fromisoformat(body['debt_to_gdp_vintage']).replace(tzinfo=None) == (
        datetime.fromisoformat(CURRENT_ACQUISITION).replace(tzinfo=None)
    )


def test_sustainability_projects_only_after_cutoff_from_the_headline_release(
    client, db_session, register, monkeypatch,
):
    monkeypatch.setattr(main, '_get_regional_peers', lambda **_: [])
    add_reviewed_snapshot(db_session)
    db_session.execute(update(ImfWeoObservation).where(ImfWeoObservation.year == 2025)
                       .values(is_projection=True))
    db_session.execute(update(ImfWeoObservation).where(ImfWeoObservation.year == 2026)
                       .values(is_projection=False))
    db_session.add(ImfWeoObservation(
        country_code='KEN', indicator='GGXWDG_NGDP', year=2026, value=Decimal('88.0'),
        is_projection=True, vintage=datetime.fromisoformat('2026-12-01T12:00:00+00:00'),
        source='imf_datamapper',
    ))
    db_session.commit()

    main.clear_all_caches()
    response = client.get('/api/v1/debt/sustainability')
    assert response.status_code == 200
    body = response.json()
    assert body['debt_to_gdp']['value'] == 71.3
    assert body['debt_to_gdp']['release']['published_at'] == '2026-10-13T02:00:00Z'
    assert body['debt_to_gdp']['latest_actual_year'] == 2025
    assert [
        (point['year'], point['projected_debt_to_gdp'])
        for point in body['projections']
    ] == [(2026, 72.9), (2027, 73.8), (2028, 74.4), (2029, 74.4), (2030, 74.3), (2031, 74.0)]


@pytest.mark.parametrize('field', [
    {'value': Decimal('38.5001')},
    {'source': 'imf_weo_workbook'},
    {'value': None},
])
def test_exact_approved_acquisition_cannot_qualify_a_changed_point(client, db_session, register, field):
    add_reviewed_snapshot(db_session)
    db_session.execute(update(ImfWeoObservation).where(ImfWeoObservation.year == 1998).values(**field))
    db_session.commit()
    body = national(client)
    assert body['debt_to_gdp_ratio'] == (None if 'source' in field else 71.3)
    assert body['debt_to_gdp_history'] is None


def test_cutoff_precedes_acquisition_boundary_without_filling_a_gap(client, db_session, register, monkeypatch):
    from dataclasses import replace
    from services import weo_debt_history

    acquired = datetime.fromisoformat('2027-02-02T12:00:00+00:00')
    ratios = {2023: Decimal('73.4000'), 2025: Decimal('71.3000'), 2026: Decimal('72.9000')}
    digest = weo_debt_history.ratio_digest(ratios)
    release = replace(weo_debt_history.REVIEWED_RELEASE,
                      datamapper_snapshots={acquired: digest})
    monkeypatch.setattr(weo_debt_history, 'REVIEWED_RELEASE', release)
    db_session.add_all([
        ImfWeoObservation(country_code='KEN', indicator='GGXWDG_NGDP',
                          year=year, value=ratio, is_projection=year == 2026,
                          vintage=acquired, source='imf_datamapper')
        for year, ratio in ratios.items()
    ])
    db_session.commit()

    assert national(client)['debt_to_gdp_history']['points'] == [
        {'year': 2023, 'value': 73.4}, {'year': 2024, 'value': None},
        {'year': 2025, 'value': 71.3},
    ]
    monkeypatch.setattr(weo_debt_history, 'REVIEWED_RELEASE', replace(release, actual_year=None))
    body = national(client)
    assert body['debt_to_gdp_ratio'] == 71.3
    assert body['debt_to_gdp_history'] is None

    # The publisher cutoff controls all public ratio fields, even if a
    # legacy acquisition flag inaccurately calls the 2026 estimate actual.
    monkeypatch.setattr(weo_debt_history, 'REVIEWED_RELEASE', release)
    db_session.execute(update(ImfWeoObservation).where(ImfWeoObservation.year == 2026)
                       .values(is_projection=False))
    db_session.commit()
    body = national(client)
    assert body['debt_to_gdp_ratio'] == 71.3
    assert body['debt_to_gdp_year'] == 2025
    assert body['debt_to_gdp_history']['points'][-1] == {'year': 2025, 'value': 71.3}
