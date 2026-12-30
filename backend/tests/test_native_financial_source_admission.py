"""Literal, independent source-admission controls; no live resources."""
import pytest
from seeding.native_financial_admission import SOURCE_ADMISSION_FLAG, source_admission_enabled


@pytest.mark.parametrize('raw', [None, '', 'false', 'TRUE', ' true ', '1', 'yes',
                               True, False, 1, 0, [], {}, float('nan'), float('inf')])
def test_ambiguous_source_flags_never_grant_admission(raw):
    assert source_admission_enabled({SOURCE_ADMISSION_FLAG: raw}) is False


def test_source_admission_requires_its_own_literal_flag():
    assert source_admission_enabled({}) is False
    assert source_admission_enabled({'SOCIAL_NATIVE_FINANCIAL_GENERATION_ENABLED': 'true'}) is False
    assert source_admission_enabled({SOURCE_ADMISSION_FLAG: 'true',
                                     'SOCIAL_NATIVE_FINANCIAL_GENERATION_ENABLED': 'false'}) is True


@pytest.mark.parametrize('raw', ['', 'TRUE', ' true ', '1', 'yes'])
def test_process_environment_rejects_ambiguous_source_admission(monkeypatch, raw):
    monkeypatch.setenv(SOURCE_ADMISSION_FLAG, raw)
    assert source_admission_enabled() is False


@pytest.mark.parametrize('admit,generate', [('true', 'false'), ('false', 'true')])
def test_source_admission_reads_process_control_without_changing_generation(monkeypatch, admit, generate):
    monkeypatch.setenv(SOURCE_ADMISSION_FLAG, admit)
    monkeypatch.setenv('SOCIAL_NATIVE_FINANCIAL_GENERATION_ENABLED', generate)
    assert source_admission_enabled() is (admit == 'true')
    import os
    assert os.environ['SOCIAL_NATIVE_FINANCIAL_GENERATION_ENABLED'] == generate


@pytest.mark.parametrize('domain', ['national_budget', 'pending_bills'])
@pytest.mark.parametrize('admit,generate', [('true', 'false'), ('false', 'true')])
@pytest.mark.parametrize('scope', ['live', 'dry_run', 'no_job'])
def test_report_parse_cache_matches_each_writer_contract(monkeypatch, tmp_path, domain, admit, generate, scope):
    from types import SimpleNamespace
    from seeding.config import SeedingSettings
    from seeding.types import DomainRunContext
    import seeding.parse_cache as cache

    monkeypatch.setenv(SOURCE_ADMISSION_FLAG, admit)
    monkeypatch.setenv('SOCIAL_NATIVE_FINANCIAL_GENERATION_ENABLED', generate)
    monkeypatch.setenv('SEED_PENDING_BILLS_AGING_ENABLED', 'false')
    monkeypatch.setenv('SEED_PENDING_BILLS_ASSEMBLY_AGING_ENABLED', 'false')
    context = None if scope == 'no_job' else DomainRunContext(None, scope == 'dry_run', 23)
    settings = SeedingSettings(cache_path=tmp_path, live_pdf_fetch_enabled=True, parse_cache_enabled=True)
    calls = []
    class CacheBoundaryReached(Exception):
        pass
    def observe_cache(*args, **kwargs):
        calls.append(kwargs['enabled'])
        raise CacheBoundaryReached
    monkeypatch.setattr(cache, 'parse_with_cache', observe_cache)
    if domain == 'national_budget':
        from hashlib import sha256
        import seeding.pdf_download as download
        from seeding.domains.national_budget.fetcher import AnnualReport, _fetch_annual_sector_expenditure
        from services.receipt_store import LocalReceiptStore

        pdf = tmp_path / 'owned.pdf'
        body = b'%PDF-1.7\n%%EOF\n'
        pdf.write_bytes(body)
        store = LocalReceiptStore(tmp_path / 'receipts')
        client = SimpleNamespace(receipt_store=store)
        monkeypatch.setattr(download, 'get_or_download_pdf', lambda *a, **kw: pdf)
        run = lambda: _fetch_annual_sector_expenditure(client, settings,
            AnnualReport('https://cob.go.ke/owned.pdf', 'FY 2025/26', 2025), context=context)
    else:
        import httpx
        import seeding.cob_cbirr as download
        import seeding.pdf_parsers as parsers
        import seeding.domains.pending_bills.fetcher as pending
        from services.receipt_store import LocalReceiptStore
        from services.response_receipts import capture_response

        url = 'https://cob.go.ke/owned.pdf'
        body = b'%PDF-1.7\n%%EOF\n'
        pdf = tmp_path / 'owned.pdf'
        pdf.write_bytes(body)
        store = LocalReceiptStore(tmp_path / 'receipts')
        receipt = capture_response(
            httpx.Response(200, content=body, headers={'content-type': 'application/pdf'},
                           request=httpx.Request('GET', url)),
            store, source_kind='pdf',
        )
        monkeypatch.setattr(download, 'download_cbirr', lambda *a, **kw: SimpleNamespace(path=pdf))
        monkeypatch.setattr(parsers, 'CbirrYearEndPayablesParser', lambda *a: SimpleNamespace(parse=lambda: []))
        monkeypatch.setattr(pending, 'year_end_cbirr_links', lambda *a: [url])
        client = SimpleNamespace(get=lambda *a, **kw: SimpleNamespace(
            text='<title>Office of the Controller of Budget</title>Owned listing transport'),
                                 receipt_store=store, download_receipt=lambda _: receipt)
        run = lambda: pending.fetch_county_payables_payload(client, settings, context=context)
    if domain == 'pending_bills':
        with pytest.raises(pending.CountyPayablesUnavailable) as failure:
            run()
        assert isinstance(failure.value.__cause__, CacheBoundaryReached)
        # The stock writer validates PDF cells for live and dry-run calls,
        # regardless of whether separate financial review admission is on.
        assert calls == [scope == 'no_job']
    else:
        with pytest.raises(CacheBoundaryReached):
            run()
        assert store.read(sha256(body).hexdigest()) == body
        assert calls == [not (admit == 'true' and scope == 'live')]


def test_offline_county_preview_never_reads_a_report(tmp_path):
    from seeding.config import SeedingSettings
    from seeding.domains.pending_bills.fetcher import fetch_county_payables_payload
    from seeding.types import DomainRunContext

    settings = SeedingSettings(cache_path=tmp_path, live_pdf_fetch_enabled=False)
    assert fetch_county_payables_payload(object(), settings, context=DomainRunContext(None, False, 23)) is None
    assert list(tmp_path.iterdir()) == []


def test_treasury_pending_bills_cannot_substitute_a_cached_response(tmp_path, monkeypatch):
    import httpx
    from seeding.config import SeedingSettings
    from seeding.domains.pending_bills import brop_parser
    from seeding.domains.pending_bills.fetcher import _fetch_from_treasury_brop
    from seeding.http_client import SeedingHttpClient
    from seeding.storage import SimpleHTTPCache
    from services.receipt_store import LocalReceiptStore

    url = "https://www.treasury.go.ke/sites/default/files/test-brop.pdf"
    cache = SimpleHTTPCache(tmp_path / "http")
    cache.set(httpx.Response(200, request=httpx.Request("GET", url), content=b"%PDF-1.7\n%%EOF"))
    assert cache.get("GET", url) is not None
    requests = []

    def response(request):
        requests.append(request)
        return httpx.Response(503)

    def reject_parse(*_args, **_kwargs):
        pytest.fail("Cached BROP bytes reached the native parser after the publisher became unavailable")

    monkeypatch.setattr(brop_parser, "parse_brop_pdf", reject_parse)
    settings = SeedingSettings(cache_path=tmp_path, max_retries=1)
    with SeedingHttpClient(settings, cache=cache, receipt_store=LocalReceiptStore(tmp_path / "receipts"),
                           client=httpx.Client(transport=httpx.MockTransport(response))) as client:
        with pytest.raises(httpx.HTTPStatusError) as error:
            _fetch_from_treasury_brop(client, url)
    assert error.value.response.status_code == 503
    assert [(request.method, str(request.url)) for request in requests] == [("GET", url)]
