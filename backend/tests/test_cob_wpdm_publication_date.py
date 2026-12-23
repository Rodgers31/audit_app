"""The exact county annual WPDM source can carry a separate publisher-post date."""
from copy import deepcopy
from datetime import date, datetime, timezone
from hashlib import sha256
from types import SimpleNamespace

import httpx
import pytest

from models import Extraction
from routers.data_freshness import _matches_publication_receipt
from seeding.cob_report_metadata import publisher_page_url
from seeding.domains.counties_budget import publication
from services.receipt_store import LocalReceiptStore
from services.response_receipts import capture_response, copy_receipt, seal_receipt
from test_cob_publication_producer import URL as DIRECT_PDF_URL, pdf_bytes
from test_freshness_accepted_editions import budget_line, document, source

URL = publication.WPDM_ANNUAL_URL
POST_URL, POST_ID = publisher_page_url(URL)
TITLE = 'COUNTY GOVERNMENTS BUDGET IMPLEMENTATION REVIEW REPORT FOR THE FINANCIAL YEAR 2025/26'
PUBLISHED_AT = '2026-09-25T09:44:44+00:00'
MODIFIED_AT = '2026-10-07T10:46:06+00:00'


@pytest.fixture
def reviewed_fixture(tmp_path, monkeypatch):
    # A controlled small PDF exercises the real annual cover parser without
    # distributing or fetching the 54 MB official artifact in the test suite.
    body = pdf_bytes(label=TITLE)
    path = tmp_path / 'annual.pdf'
    path.write_bytes(body)
    monkeypatch.setattr(publication, '_WPDM_ANNUAL_SHA', sha256(body).hexdigest())
    monkeypatch.setattr(publication, '_WPDM_ANNUAL_BYTES', len(body))
    html = f'''<meta property="og:type" content="article">
<meta property="og:title" content="{TITLE}"><meta property="og:url" content="{POST_URL}">
<meta property="article:published_time" content="{PUBLISHED_AT}">
<meta property="article:modified_time" content="{MODIFIED_AT}">
<article id="post-{POST_ID}" class="wpdmpro status-publish"><div class="post-materials">
<a title=" Publish Time : September 25, 2026 9:44 Updated Time : October 7, 2026 10:46" href="{POST_URL}">
<time datetime="{PUBLISHED_AT}">September 25, 2026</time></a></div>
<a class="wpdm-download-link" href="#" onclick="location.href='{URL}';return false;">Download</a></article>'''.encode()
    store = LocalReceiptStore(tmp_path / 'receipts')

    def acquire(content, url, mime, source_kind):
        response = httpx.Response(200, content=content, headers={'content-type': mime},
                                 request=httpx.Request('GET', url))
        return capture_response(response, store, source_kind=source_kind)

    pdf = acquire(body, URL, 'application/pdf', 'pdf')

    def acquire_post(markup=html):
        return acquire(markup, POST_URL, 'text/html', 'api')

    return path, pdf, html, acquire_post


@pytest.fixture()
def only_stored_receipts(monkeypatch):
    """The reviewed dates (#934) also know this report. Leave them out here."""
    from routers import data_freshness

    monkeypatch.setattr(data_freshness, "_reviewed_publication_date", lambda _db, _cfg: None)


def test_qualified_wpdm_proof_exposes_exact_edition_in_mounted_reader(
    only_stored_receipts, client, db_session, seed_country, seed_entity, seed_fiscal_period, reviewed_fixture,
):
    path, pdf, _, post = reviewed_fixture
    assert publication.capture_publication_date(path, pdf) == (None, 'publication_date_missing_or_ambiguous')
    evidence, reason = publication.capture_wpdm_publication(path, pdf, post)
    assert reason is None and evidence.value['publication_date'] == '2026-09-25'
    assert evidence.value['publication_authority']['modified_at'] == MODIFIED_AT
    edition = document(db_session, seed_country, url=URL, title=TITLE,
                       md5='a' * 32, http_status=200,
                       last_verified_at=datetime(2026, 11, 1, tzinfo=timezone.utc))
    stored, reason = publication.bind_publication_date(db_session, edition, evidence, digest=pdf['digest'])
    assert reason is None
    extraction = db_session.get(Extraction, stored['extraction_id'])
    assert extraction.extractor == publication.WPDM_EXTRACTOR and extraction.page_number is None
    edition.meta = {'sha256': pdf['digest'], 'publication_date': stored['publication_date'],
                    'publication_date_evidence': stored}
    db_session.add(budget_line(seed_entity, seed_fiscal_period, edition))
    db_session.commit()
    observed = source(client)
    assert observed['last_updated'] == '2026-09-25' and observed['last_checked'] == '2026-11-01'
    assert observed['latest_accepted_edition']['url'] == URL


@pytest.mark.parametrize('fault', ['missing', 'reissued', 'wrong_link', 'wrong_visible_day'])
def test_wpdm_never_qualifies_missing_or_changed_post(reviewed_fixture, fault):
    path, pdf, html, post = reviewed_fixture
    changes = {
        'reissued': html.replace(b'2026-09-25', b'2026-09-26').replace(b'September 25', b'September 26'),
        'wrong_link': html.replace(b'?wpdmdl=16482', b'?wpdmdl=16483'),
        'wrong_visible_day': html.replace(b'>September 25, 2026<', b'>October 7, 2026<'),
    }
    result, reason = publication.capture_wpdm_publication(
        path, pdf, lambda: None if fault == 'missing' else post(changes[fault]),
    )
    expected = publication.WPDM_POST_UNAVAILABLE if fault == 'missing' else 'publication_wpdm_post_unreviewed'
    assert result is None and reason == expected


def test_unreviewed_pdf_does_not_load_publisher_post(reviewed_fixture, monkeypatch):
    path, pdf, _, _ = reviewed_fixture
    monkeypatch.setattr(publication, '_WPDM_ANNUAL_SHA', '0' * 64)

    def unexpected_post():
        pytest.fail('An unreviewed PDF must not acquire a publication post')

    assert publication.capture_wpdm_publication(path, pdf, unexpected_post) == (
        None, 'publication_wpdm_artifact_unreviewed',
    )


@pytest.mark.parametrize('kind,error', [('post', FileNotFoundError), ('pdf', ValueError)])
def test_custody_loss_rolls_back_budget_extraction(
    db_session, seed_country, reviewed_fixture, kind, error,
):
    path, pdf, _, post = reviewed_fixture
    evidence, reason = publication.capture_wpdm_publication(path, pdf, post)
    assert reason is None
    edition = document(db_session, seed_country, url=URL)
    captured = evidence.publisher_receipt if kind == 'post' else evidence.receipt
    captured._store._path(captured['storage_key']).unlink()

    with pytest.raises(error), db_session.begin_nested():
        publication.bind_publication_date(db_session, edition, evidence, digest=pdf['digest'])

    assert db_session.query(Extraction).count() == 0
    assert edition.meta == {}


@pytest.mark.parametrize('fault', ['pdf_check_future', 'post_check_future', 'post_modified_after_capture', 'post_capture_too_old'])
def test_persisted_wpdm_chronology_refuses_conflicting_clocks(reviewed_fixture, fault):
    path, pdf, _, post = reviewed_fixture
    evidence, reason = publication.capture_wpdm_publication(path, pdf, post)
    assert reason is None
    value = deepcopy(evidence.value)
    receipt = deepcopy(dict(evidence.receipt))
    authority = value['publication_authority']
    inner = authority['receipt']
    if fault == 'pdf_check_future':
        receipt['byte_check']['checked_at'] = '2099-01-01T00:00:00+00:00'
    elif fault == 'post_check_future':
        inner['byte_check']['checked_at'] = '2099-01-01T00:00:00+00:00'
    elif fault == 'post_modified_after_capture':
        authority['modified_at'] = '2099-01-01T00:00:00+00:00'
        inner['observations'][0]['modified_at'] = authority['modified_at']
    else:
        inner['acquired_at'] = '2026-10-08T00:00:00+00:00'
    receipt['observations'] = [value]
    doc = SimpleNamespace(id=1, url=URL, country_iso='KEN')
    extraction = SimpleNamespace(source_document_id=1, page_number=None,
                                 extractor=publication.WPDM_EXTRACTOR, publication_receipt=receipt)
    assert not _matches_publication_receipt(doc, date(2026, 9, 25), value, extraction)


def test_budget_binding_accepts_legacy_pdf_and_refuses_unrelated_parser(
    db_session, seed_country, tmp_path,
):
    body = pdf_bytes()
    path = tmp_path / 'explicit-date.pdf'
    path.write_bytes(body)
    store = LocalReceiptStore(tmp_path / 'retained')
    pdf = capture_response(httpx.Response(200, content=body, headers={'content-type': 'application/pdf'},
                           request=httpx.Request('GET', DIRECT_PDF_URL)), store, source_kind='pdf')
    evidence, reason = publication.capture_publication_date(path, pdf)
    assert reason is None
    edition = document(db_session, seed_country, url=DIRECT_PDF_URL)
    decoy = deepcopy(evidence)
    decoy.receipt = seal_receipt(copy_receipt(pdf, parser_version='unrelated-pdf-parser'), [evidence.value])
    assert publication.bind_publication_date(db_session, edition, decoy, digest=pdf['digest']) == (
        None, 'publication_parser_authority_unavailable',
    )
    assert db_session.query(Extraction).count() == 0
    stored, reason = publication.bind_publication_date(db_session, edition, evidence, digest=pdf['digest'])
    assert reason is None and stored['publication_date'] == '2026-07-01'
    extraction = db_session.get(Extraction, stored['extraction_id'])
    assert extraction.extractor == publication.PDF_EXTRACTOR and extraction.page_number == 1


def test_reviewed_annual_keeps_direct_cover_authority_without_loading_post(
    only_stored_receipts, reviewed_fixture, monkeypatch, client, db_session, seed_country, seed_entity, seed_fiscal_period,
):
    path, _, _, _ = reviewed_fixture
    body = pdf_bytes()
    path.write_bytes(body)
    monkeypatch.setattr(publication, '_WPDM_ANNUAL_SHA', sha256(body).hexdigest())
    monkeypatch.setattr(publication, '_WPDM_ANNUAL_BYTES', len(body))
    pdf = capture_response(httpx.Response(200, content=body, headers={'content-type': 'application/pdf'},
                           request=httpx.Request('GET', URL)), LocalReceiptStore(path.parent / 'direct'),
                           source_kind='pdf')

    def unexpected_post():
        pytest.fail('An explicit date on the reviewed original needs no post')

    evidence, reason = publication.capture_wpdm_publication(path, pdf, unexpected_post)
    assert reason is None and evidence.value['publication_date'] == '2026-07-01'
    assert evidence.receipt['parser_version'] == publication.PDF_EXTRACTOR
    edition = document(db_session, seed_country, url=URL, title=TITLE)
    stored, reason = publication.bind_publication_date(db_session, edition, evidence, digest=pdf['digest'])
    assert reason is None
    edition.meta = {'sha256': pdf['digest'], 'publication_date': stored['publication_date'],
                    'publication_date_evidence': stored}
    db_session.add(budget_line(seed_entity, seed_fiscal_period, edition))
    db_session.commit()
    observed = source(client)
    assert observed['last_updated'] == '2026-07-01'
    assert observed['latest_accepted_edition'] is None  # Only the reviewed post receipt grants the WPDM link.


@pytest.fixture
def exact_county_cohort(db_session, seed_country, reviewed_fixture):
    from models import Entity, EntityType
    from seeding.config import SeedingSettings
    from seeding.domains.counties_budget.fetcher import convert_county_pdf_records
    from seeding.domains.counties_budget.parser import parse_budget_payload
    from seeding.domains.counties_budget.writer import persist_budget_records
    from seeding.pdf_parsers import KENYAN_COUNTIES
    from seeding.types import DomainRunContext
    from seeding.utils import slugify_entity
    from test_cbirr_report_period import _execution_rows

    path, original, _, post = reviewed_fixture
    digest = original["digest"]
    for county in KENYAN_COUNTIES:
        db_session.add(Entity(country_id=seed_country.id, canonical_name=f"{county} County",
                              slug=slugify_entity(county), type=EntityType.COUNTY))
    db_session.commit()

    def persist(job, *, mode='accepted', rows=None, digest_override=None):
        acquired = capture_response(
            httpx.Response(200, content=path.read_bytes(), headers={'content-type': 'application/pdf'},
                           request=httpx.Request('GET', URL)), original._store, source_kind='pdf',
        )
        if mode == 'accepted':
            evidence, refusal = publication.capture_wpdm_publication(path, acquired, post)
        elif mode == 'outage':
            evidence, refusal = publication.capture_wpdm_publication(path, acquired, lambda: None)
            assert refusal == publication.WPDM_POST_UNAVAILABLE
        else:
            evidence, refusal = None, mode
        payload = convert_county_pdf_records(
            rows if rows is not None else _execution_rows("10", "5", sub=None),
            URL, digest_override or digest, receipt=acquired,
            publication_evidence=evidence, publication_refusal=refusal,
        )
        for row in payload:
            row["cob_execution_cohort"] = True
        settings = SeedingSettings(cob_verified_qualification_enabled=True)
        return persist_budget_records(db_session, parse_budget_payload(payload), settings, DomainRunContext(None, False, job))

    first = persist(1)
    assert not first.errors and first.qualification["qualified"] == 47, first
    db_session.commit()
    return persist


@pytest.mark.parametrize('control', ['outage', 'manual_hold', 'bad_proof', 'returned_conflict', 'changed_digest', 'changed_value', 'wrong_period'])
def test_only_exact_accepted_county_rows_retain_publication_during_post_outage(
    db_session, exact_county_cohort, control,
):
    from models import BudgetLine, SourceDocument
    from test_cbirr_report_period import _execution_rows

    before_source = db_session.query(SourceDocument).one()
    saved_proof = deepcopy(before_source.meta['publication_date_evidence'])
    proof_count = db_session.query(Extraction).filter_by(extractor=publication.WPDM_EXTRACTOR).count()
    first = db_session.query(BudgetLine).order_by(BudgetLine.id).first()
    kwargs = {}
    if control == 'manual_hold':
        first.publishable = False
        first.quarantine_reason = 'manual_hold'
    elif control == 'bad_proof':
        before_source.meta = {**before_source.meta, 'publication_date_evidence': {**saved_proof, 'digest': '0' * 64}}
    elif control == 'returned_conflict':
        kwargs['mode'] = 'publication_wpdm_post_unreviewed'
    elif control == 'changed_digest':
        kwargs['digest_override'] = '0' * 64
    elif control == 'changed_value':
        kwargs['rows'] = _execution_rows("11", "7", sub=None)
    elif control == 'wrong_period':
        kwargs['rows'] = _execution_rows("10", "5", fy="2026/27", sub=None)
    elif control != 'outage':
        pytest.fail(control)
    db_session.flush()
    kwargs.setdefault('mode', 'outage')

    result = exact_county_cohort(2, **kwargs)
    current = db_session.query(BudgetLine).filter_by(publishable=True).count()
    if control in {'outage', 'returned_conflict'}:
        assert not result.errors and result.qualification['retained'] == current == 47
        assert result.qualification['qualified'] == result.qualification['withheld'] == 0
        expected = publication.WPDM_POST_UNAVAILABLE if control == 'outage' else publication.WPDM_POST_UNREVIEWED
        assert result.qualification['retention_reasons'] == {expected: 47}
    elif control == 'manual_hold':
        assert not result.errors and result.qualification['retained'] == current == 46
        assert result.qualification['reasons'] == {'existing_publication_hold': 1}
        assert first.quarantine_reason == 'manual_hold'
    elif control in {'bad_proof', 'changed_value'}:
        assert not result.errors and result.qualification.get('retained', 0) == current == 0
    else:
        # A conflicting cohort's existing native staging rolls back.
        assert result.errors and current == 47
    if control != 'bad_proof':
        assert db_session.query(SourceDocument).one().meta['publication_date_evidence'] == saved_proof
    assert db_session.query(Extraction).filter_by(extractor=publication.WPDM_EXTRACTOR).count() == proof_count


def test_independent_later_county_edition_uses_its_own_direct_page_date(
    db_session, exact_county_cohort, tmp_path,
):
    from models import BudgetLine, FiscalPeriod, SourceDocument
    from seeding.config import SeedingSettings
    from seeding.domains.counties_budget.fetcher import convert_county_pdf_records
    from seeding.domains.counties_budget.parser import parse_budget_payload
    from seeding.domains.counties_budget.writer import persist_budget_records
    from seeding.types import DomainRunContext
    from test_cbirr_report_period import _execution_rows

    body = pdf_bytes(label='Publication date: 2026-10-15')
    path = tmp_path / 'new-report.pdf'
    path.write_bytes(body)
    store = LocalReceiptStore(tmp_path / 'new-edition-custody')
    receipt = capture_response(httpx.Response(200, content=body, headers={'content-type': 'application/pdf'},
                               request=httpx.Request('GET', DIRECT_PDF_URL)), store, source_kind='pdf')
    evidence, reason = publication.capture_publication_date(path, receipt)
    assert reason is None
    payload = convert_county_pdf_records(
        _execution_rows('11', '7', fy='2026/27', sub='Q1'), DIRECT_PDF_URL, receipt['digest'],
        receipt=receipt, publication_evidence=evidence,
    )
    for row in payload:
        row['cob_execution_cohort'] = True
    stats = persist_budget_records(db_session, parse_budget_payload(payload),
                                   SeedingSettings(cob_verified_qualification_enabled=True),
                                   DomainRunContext(None, False, 2))
    assert not stats.errors and stats.qualification['qualified'] == 47
    assert 'retained' not in stats.qualification
    dates = {doc.url: doc.meta['publication_date'] for doc in db_session.query(SourceDocument)}
    assert dates == {URL: '2026-09-25', DIRECT_PDF_URL: '2026-10-15'}
    accepted_periods = db_session.query(FiscalPeriod.label).join(BudgetLine).filter(BudgetLine.publishable).all()
    assert len(accepted_periods) == 94
    assert {label for label, in accepted_periods} == {'FY2025/26', 'FY2026/27 Q1'}
