"""Reviewed survey authority. Synthetic transport cases never certify a publisher asset."""
from copy import deepcopy
from hashlib import sha256

import httpx
import pytest

from seeding.config import SeedingSettings
from seeding.domains.opendata import source, survey_report
from seeding.native_report_authority import retained_body
from services.receipt_store import LocalReceiptStore
from services.response_receipts import capture_response

PDF = b'%PDF-1.7\nsynthetic transport fixture\n%%EOF\n'
NOTICE = b'''<article><h1 class="post-title">THE ECONOMIC SURVEY REPORT 2026 OFFICIAL LAUNCH</h1>
<div class="post-created">Tue, 06/16/2026 - 08:45</div><div class="node__content">
<div class="field--name-body"><p>On Wednesday, 29th April, 2026 officially launched the Economic Survey Report 2026.</p>
<p>The Kenya National Bureau of Statistics report focuses on developments, particularly focusing on developments made in 2025.</p>
</div></div></article>'''


@pytest.fixture
def receipts(tmp_path, monkeypatch):
    # Controlled test artifact; production's 2026 PDF digest is independently pinned.
    monkeypatch.setattr(survey_report, 'PDF_SHA', sha256(PDF).hexdigest())
    monkeypatch.setattr(survey_report, 'PDF_BYTES', len(PDF))
    store = LocalReceiptStore(tmp_path)

    def create(body, url, ctype):
        return capture_response(httpx.Response(200, content=body,
            headers={'content-type': ctype}, request=httpx.Request('GET', url)), store)

    return create


def test_survey_transport_requires_explicit_opt_in():
    assert SeedingSettings(_env_file=None).knbs_survey_report_evidence_enabled is False
    with pytest.raises(ValueError):
        SeedingSettings(_env_file=None, knbs_survey_report_evidence_enabled='1')


def test_reference_year_and_actual_launch_day_are_separate_from_receipt_and_post_dates(receipts):
    pdf = receipts(PDF, survey_report.PDF, 'application/pdf')
    launch = receipts(NOTICE, survey_report.LAUNCH, 'text/html')
    proof = survey_report.capture_report(pdf, launch)
    assert (proof.value['published_on'], proof.value['period_start'], proof.value['period_end']) == (
        '2026-04-29', '2025-01-01', '2025-12-31')
    assert proof.value['publication_authority']['isbn'] == '978-9966-102-53-9'
    survey_report.validate_stored_launch(proof.value, proof.receipt)
    altered = deepcopy(proof.value)
    altered['publication_authority']['receipt']['response_url'] = source.REPORT_URL
    with pytest.raises(ValueError):
        survey_report.validate_stored_launch(altered, proof.receipt)


@pytest.mark.parametrize(('pdf', 'pdf_url', 'notice'), (
    (PDF + b'changed', survey_report.PDF, NOTICE),
    (PDF, source.URL, NOTICE),
    (PDF, survey_report.PDF, NOTICE.replace(b'29th', b'22nd')),
    (PDF, survey_report.PDF, NOTICE.replace(b'29th April, 2026', b'April 2026')),
    (PDF, survey_report.PDF, NOTICE.replace(b'developments made in 2025', b'developments made in 2024')),
    (PDF, survey_report.PDF, NOTICE.replace(b'LAUNCH</h1>', b'LAUNCH</h1><h1 class="post-title">Other</h1>')),
    (PDF, survey_report.PDF, NOTICE.replace(b'Wednes', b'Tues')),
))
def test_unreviewed_artifact_or_launch_never_supplies_authority(receipts, pdf, pdf_url, notice):
    with pytest.raises(ValueError):
        survey_report.capture_report(receipts(pdf, pdf_url, 'application/pdf'),
                                     receipts(notice, survey_report.LAUNCH, 'text/html'))


def test_launch_host_is_not_an_authorized_pdf_host(receipts):
    with pytest.raises(ValueError):
        retained_body(receipts(PDF, survey_report.LAUNCH, 'application/pdf'), 'opendata', 'application/pdf')
