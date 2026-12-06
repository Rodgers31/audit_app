"""Neutral availability for the reviewed KNBS Economic Survey, independent of workbook figures."""
from datetime import date, datetime
import re

import httpx
from sqlalchemy import select

from ...native_report_authority import _capture, lock_native_domain, persist_native_report, retained_body
from .source import PUBLISHER

DOMAIN = 'opendata'
VERSION = 'knbs-economic-survey-launch-v1'
TITLE = 'Economic Survey 2026'
ISBN = '978-9966-102-53-9'
PDF = 'https://www.knbs.or.ke/wp-content/uploads/2026/04/2026-Economic-Survey.pdf'
PDF_SHA = '8e26f32b6b7a43250b7c175f24193c00332a0c00244faf0ad050f64dfb14bafc'
PDF_BYTES = 34_865_123
LAUNCH = 'https://www.planning.go.ke/economic-survey-report-2026-official-launch'
LAUNCH_PUBLISHER = 'State Department for Economic Planning'
LAUNCH_BYTES = 256 * 1024
PUBLISHED = date(2026, 4, 29)
ENTITY = 'Kenya'
SCOPE = 'economic-survey'
PERIOD = '2025 reference year'
PERIOD_START, PERIOD_END = '2025-01-01', '2025-12-31'
LOCATOR = ('PDF pp. 2–3 (edition and ISBN) and 27 (scope); '
           'State Department for Economic Planning official launch notice')
LAUNCH_TEXT = re.compile(
    r'Wednesday, (\d{1,2})th April, (\d{4}) officially launched the Economic Survey Report 2026\b'
)


def _publication():
    return dict(kind=VERSION, report_title=TITLE, isbn=ISBN, launch_url=LAUNCH,
                published_on=PUBLISHED.isoformat(), document_url=PDF, document_checksum=PDF_SHA)


def capture_report(pdf_receipt, launch_receipt):
    from bs4 import BeautifulSoup

    # The digest fixes the original 565-page PDF, including the cover and its
    # PDF ISBN. It excludes the chapter workbook and versions with the same name.
    pdf = retained_body(pdf_receipt, DOMAIN, 'application/pdf', exact_url=PDF)
    if len(pdf) != PDF_BYTES or pdf_receipt['digest'] != PDF_SHA:
        raise ValueError('Unreviewed KNBS Economic Survey PDF edition')
    page = retained_body(launch_receipt, DOMAIN, 'text/html', exact_url=LAUNCH)
    if len(page) > LAUNCH_BYTES:
        raise ValueError('KNBS launch notice size refused')
    soup = BeautifulSoup(page, 'html.parser')
    headings = soup.select('article h1.post-title')
    if (len(headings) != 1 or ' '.join(headings[0].stripped_strings)
            != 'THE ECONOMIC SURVEY REPORT 2026 OFFICIAL LAUNCH'):
        raise ValueError('Exact 2026 Economic Survey launch notice required')
    content = headings[0].find_parent('article').select('.node__content .field--name-body')
    if len(content) != 1:
        raise ValueError('One official launch account required')
    narrative = ' '.join(' '.join(content[0].stripped_strings).split())
    dates = LAUNCH_TEXT.findall(narrative)
    if (len(dates) != 1 or date(int(dates[0][1]), 4, int(dates[0][0])) != PUBLISHED
            or 'focusing on developments made in 2025' not in narrative
            or PUBLISHER not in narrative):
        raise ValueError('Official survey launch day or reference year unavailable')
    return _capture(pdf_receipt, domain=DOMAIN, entity=ENTITY, scope_key=SCOPE,
                    period=PERIOD, start=PERIOD_START, end=PERIOD_END, published=PUBLISHED,
                    locator=LOCATOR, publication=_publication(), publisher_receipt=launch_receipt)


def _instant(value):
    parsed = datetime.fromisoformat(value)
    if parsed.utcoffset() is None:
        raise ValueError('Timestamp offset required')
    return parsed


def validate_stored_launch(value, pdf_receipt, *, started=None, finished=None):
    """Check the exact paired receipts without re-fetching from a draft reader."""
    expected = _publication()
    fields = dict(entity=ENTITY, scope_key=SCOPE, period=PERIOD, period_start=PERIOD_START,
                  period_end=PERIOD_END, published_on=PUBLISHED.isoformat(), locator=LOCATOR,
                  document_url=PDF, document_checksum=PDF_SHA)
    if any(value.get(key) != field for key, field in fields.items()):
        raise ValueError('Exact KNBS survey edition and period required')
    context = value['publication_authority']
    receipt = context['receipt']
    if (context != {**expected, 'receipt': receipt}
            or (pdf_receipt['request_url'], pdf_receipt['response_url']) != (PDF, PDF)
            or pdf_receipt['content_type'].split(';')[0].strip().lower() != 'application/pdf'
            or pdf_receipt['digest'] != PDF_SHA or pdf_receipt['byte_size'] != PDF_BYTES
            or 'retained_pdf_validation' in pdf_receipt
            or receipt['observations'] != [expected] or receipt['parser_version'] != VERSION
            or type(receipt['status']) is not int or receipt['status'] != 200
            or receipt['request'] != {'method': 'GET', 'url': LAUNCH}
            or receipt['request_url'] != LAUNCH or receipt['response_url'] != LAUNCH
            or receipt['content_type'].split(';')[0].strip().lower() != 'text/html'
            or not re.fullmatch('[a-f0-9]{64}', receipt['digest'])
            or receipt['storage_key'] != receipt['digest']
            or receipt['byte_check']['status'] != 'matched'
            or receipt['byte_check']['sha256'] != receipt['digest']
            or type(receipt['byte_size']) is not int or not 0 < receipt['byte_size'] <= LAUNCH_BYTES):
        raise ValueError('Stored KNBS survey launch receipt differs')
    acquired = _instant(receipt['acquired_at'])
    checked = _instant(receipt['byte_check']['checked_at'])
    pdf_acquired = _instant(pdf_receipt['acquired_at'])
    pdf_checked = _instant(pdf_receipt['byte_check']['checked_at'])
    if (PUBLISHED > acquired.date() or acquired > checked or pdf_acquired > pdf_checked
            or abs((acquired - pdf_acquired).total_seconds()) > 120
            or started is not None and not (started <= min(acquired, pdf_acquired)
                                            <= max(checked, pdf_checked) <= finished)):
        raise ValueError('Stored KNBS survey launch chronology differs')


def record(session, settings, context):
    from ...http_client import create_http_client

    # Query on the native transaction after workbook validation. A source
    # refusal stays independent of the successfully extracted workbook.
    try:
        with create_http_client(settings.model_copy(update={'max_retries': 1})) as client:
            launch = client.get(LAUNCH, max_bytes=LAUNCH_BYTES, max_seconds=15,
                                allowed_hosts={'www.planning.go.ke'})
            pdf = client.get(PDF, max_bytes=PDF_BYTES, max_seconds=60,
                             allowed_hosts={'www.knbs.or.ke'})
        authority = capture_report(pdf.extensions.get('response_receipt'), launch.extensions.get('response_receipt'))
    except (httpx.HTTPError, OSError, ValueError):
        return {'status': 'unavailable', 'reason': 'survey_pdf_or_launch_authority_unavailable'}

    try:
        with session.begin_nested():
            record_id = _persist(session, context, authority)
    except ValueError:
        return {'status': 'unavailable', 'reason': 'survey_document_binding_refused'}
    return {'status': 'verified', 'record_id': record_id}


def _persist(session, context, authority):
    if __package__.startswith('backend.'):
        from backend.models import Country, DocumentStatus, DocumentType, SourceDocument
    else:
        from models import Country, DocumentStatus, DocumentType, SourceDocument

    lock_native_domain(session, DOMAIN)
    country_id = session.execute(select(Country.id).where(Country.iso_code == 'KEN')).scalar_one()
    documents = session.scalars(select(SourceDocument).where(SourceDocument.url == PDF)
                               .limit(2).with_for_update().execution_options(populate_existing=True)).all()
    evidence = authority.value
    identity = dict(country_id=country_id, publisher=PUBLISHER, title=TITLE, url=PDF,
                    md5=evidence['document_md5'], doc_type=DocumentType.REPORT,
                    status=DocumentStatus.AVAILABLE, content_type='application/pdf', http_status=200)
    if not documents:
        acquired = _instant(authority.receipt['acquired_at'])
        checked = _instant(authority.receipt['byte_check']['checked_at'])
        source = SourceDocument(**identity, fetch_date=acquired, last_verified_at=checked,
                                last_seen_at=checked)
        session.add(source)
    elif len(documents) == 1 and all(getattr(documents[0], k) == v for k, v in identity.items()):
        source = documents[0]
    else:
        raise ValueError('Existing KNBS report document identity differs')
    return persist_native_report(session, source, authority, context=context, domain=DOMAIN)
