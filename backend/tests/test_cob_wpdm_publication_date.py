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


def test_qualified_wpdm_proof_exposes_exact_edition_in_mounted_reader(
    client, db_session, seed_country, seed_entity, seed_fiscal_period, reviewed_fixture,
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
    assert result is None and reason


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
