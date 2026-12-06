"""Bounded read-side coverage from existing source/extraction records.

A checked national guarantee register is only that scope. An audit narrative
without a dated contract balance does not become an instrument or a zero.
"""
from datetime import date, datetime, timezone

from sqlalchemy import select
from models import Country, Entity, EntityType, SourceDocument, Extraction, DocumentStatus
from seeding import county_borrowing_contract as parser, county_borrowing_contract as source
from services.county_borrowing_scope_reviews import COUNTY_SCOPE_REVIEWS

MAX_COUNTIES = 47
MAX_SOURCE_ACCOUNTS = 8


def scope_reviewed_on(spec):
    """A human checked-scope date, independent of acquisition/publication.

    Older or synthetic editions without a review annotation remain explicitly
    unknown. An annotation cannot be repaired from a report end or fetch time.
    This display metadata does not change the retained v1 extraction identity.
    """
    if 'scope_reviewed_on' not in spec:
        return None
    value = spec['scope_reviewed_on']
    try:
        if type(value) is not str:
            raise ValueError
        day = date.fromisoformat(value)
        if day.isoformat() != value or day > datetime.now(timezone.utc).date():
            raise ValueError
    except ValueError:
        raise RuntimeError('County borrowing scope review date is invalid; withhold the projection') from None
    return value


def county_borrowing_coverage(db, entity_ids):
    ids = tuple(entity_ids)
    if (not 1 <= len(ids) <= MAX_COUNTIES or len(set(ids)) != len(ids)
            or any(type(i) is not int or i <= 0 for i in ids)):
        raise ValueError('County borrowing coverage requires 1..47 distinct county IDs')
    entities = db.execute(select(Entity.id, Entity.canonical_name, Entity.country_id).join(Country).where(
        Entity.id.in_(ids), Entity.type == EntityType.COUNTY, Country.iso_code == 'KEN')).all()
    if len(entities) != len(ids):
        raise ValueError('County borrowing coverage requires existing Kenyan counties')
    scopes = {row.id: source.county_scope_key(row.canonical_name) for row in entities}
    if None in scopes.values() or len(set(scopes.values())) != len(ids):
        raise ValueError('County borrowing coverage requires distinct official county identities')
    # One source/extraction cohort for all counties; never one query per county.
    rows = db.execute(select(SourceDocument, Extraction).join(Extraction).where(
        SourceDocument.meta['dataset'].astext == parser.DATASET,
        Extraction.extractor == parser.EXTRACTOR).order_by(Extraction.id.desc())
        .limit(MAX_SOURCE_ACCOUNTS + 1)).all()
    if len(rows) > MAX_SOURCE_ACCOUNTS:
        raise RuntimeError('County borrowing coverage source bound exceeded; reconcile accounts')
    result = {i: {'status': 'not_integrated', 'complete_liability_coverage': False, 'sources': []}
              for i in ids}
    for entity_id, scope in scopes.items():
        review = COUNTY_SCOPE_REVIEWS.get(scope)
        if review is not None:
            result[entity_id]['reviewed_scope'] = review
    seen = set()
    for doc, extraction in rows:
        meta = doc.meta if type(doc.meta) is dict else {}
        key = meta.get('edition')
        spec = source.edition(key)
        if (doc.country_id not in {row.country_id for row in entities}
                or key in seen or not parser.document_matches(doc, key, doc.country_id)
                or extraction.page_number != min(map(int, spec['pages'])) or extraction.confidence is not None
                or parser.canonical(extraction.extracted_json) != parser.canonical(parser.expected_extraction(key))):
            raise RuntimeError('County borrowing coverage provenance differs; withhold the projection')
        seen.add(key)
        for i, _, _ in entities:
            if spec['county_slugs'] and scopes[i] not in spec['county_slugs']:
                continue
            account = {'status': spec['status'], 'scope': spec['scope'], 'reason': spec['reason'],
                'reporting_period_end': spec['reporting_period_end'], 'source_document_id': doc.id,
                'scope_reviewed_on': scope_reviewed_on(spec),
                'extraction_id': extraction.id, 'url': doc.url,
                'pdf_pages': [int(p) for p in spec['pages']], 'artifact_sha256': spec['sha256']}
            result[i]['sources'].append(account)
            if result[i]['status'] != 'withheld_or_conflicting':
                result[i]['status'] = spec['status']
    return result
