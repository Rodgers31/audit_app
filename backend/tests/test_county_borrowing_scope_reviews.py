"""A dated editorial review cannot admit stock or a retained source record."""

from dataclasses import replace
from datetime import date

import pytest

from models import Entity, EntityType
from services.county_borrowing_scope_reviews import COUNTY_SCOPE_REVIEWS
from services.financial_publication import county_debt_summary
from test_county_borrowing_review import citation, debt_row


COUNTIES = (
    ('001', 'Mombasa', ((18, 19), (568, 580))),
    ('043', 'Homa Bay', ((185,), (142,))),
    ('012', 'Meru', ((524,), (57,))),
    ('022', 'Kiambu', ((86, 87), (280,))),
)


@pytest.mark.parametrize('path', ['', '/debt', '/comprehensive'])
def test_passive_review_matches_each_county_at_the_actual_route(client, db_session, seed_country, path):
    import main
    from seeding.config import SeedingSettings

    assert not SeedingSettings().county_borrowing_ingestion_enabled
    for code, name, _ in COUNTIES:
        db_session.add(Entity(country_id=seed_country.id, type=EntityType.COUNTY,
                              canonical_name=f'{name} County', slug=f'historical-{code}'))
    db_session.add(Entity(country_id=seed_country.id, type=EntityType.COUNTY,
                          canonical_name='Baringo County', slug='baringo-county'))
    db_session.commit()
    main.clear_all_caches()
    listed = client.get('/api/v1/counties?limit=50')
    assert listed.status_code == 200, listed.text
    by_name = {item['name']: item for item in listed.json()}
    for code, name, pages in COUNTIES:
        response = client.get(f'/api/v1/counties/code:{code}{path}')
        assert response.status_code == 200, response.text
        public = response.json()
        body = public['debt'] if path == '/comprehensive' else public
        assert body['total_debt'] is None and body['debt_as_at'] is None
        assert body['total_debt_absent_reason'] == 'no_eligible_instruments'
        coverage = body['debt_source_coverage']
        assert coverage == by_name[name]['debt_source_coverage']
        assert coverage['sources'] == [] and coverage['complete_liability_coverage'] is False
        review = coverage['reviewed_scope']
        assert review['scope_reviewed_on'] == '2026-12-05'
        assert set(review['limitation']) == {'en', 'sw', 'plain'}
        assert tuple(tuple(source['pdf_pages']) for source in review['sources']) == pages
        for source in review['sources']:
            assert source['url'].endswith(f'#page={source["pdf_pages"][0]}')
            assert 'source_document_id' not in source and 'extraction_id' not in source
    assert 'reviewed_scope' not in by_name['Baringo']['debt_source_coverage']


@pytest.mark.parametrize(('balance', 'status'), [(0, 'dated_explicit_zero'), (20, 'selected_instrument_stock')])
def test_review_preserves_the_independently_selected_instrument_and_citation(balance, status):
    reviewed = COUNTY_SCOPE_REVIEWS['mombasa-county']
    coverage = {'status': 'not_reported_in_checked_source', 'sources': [citation()],
                'complete_liability_coverage': False, 'reviewed_scope': reviewed}
    result = county_debt_summary([debt_row(balance)], source_coverage=coverage)
    assert result['total_debt'] == balance and result['debt_as_at'] == '2025-06-30'
    assert result['debt_source_coverage']['status'] == status
    assert result['debt_source_coverage']['sources'] == coverage['sources']
    assert result['debt_source_coverage']['reviewed_scope']['scope_reviewed_on'] == '2026-12-05'


def test_future_review_does_not_change_public_coverage():
    review = replace(COUNTY_SCOPE_REVIEWS['kiambu-county'], scope_reviewed_on=date(9999, 12, 31))
    summary = county_debt_summary([], source_coverage={'status': 'not_integrated', 'sources': [],
        'complete_liability_coverage': False, 'reviewed_scope': review})
    assert summary['total_debt'] is None
    assert summary['debt_source_coverage'] == {
        'status': 'not_integrated', 'sources': [], 'complete_liability_coverage': False,
    }
