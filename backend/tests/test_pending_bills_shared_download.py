"""A pending-bills attempt must preserve CBIRR bytes banked by another domain."""
from types import SimpleNamespace

import pytest
from seeding import cob_cbirr, pdf_download
from seeding.domains.pending_bills import fetcher
from seeding.http_client import PdfDownloadError
from seeding.types import DomainRunContext
from tests.test_cbirr_download import settings, EDITION_URL
from tests.test_pdf_resume import WHOLE, _FakeClient, _FakeStream, _client_wrapper


def prepare(monkeypatch, settings, fake):
    client = _client_wrapper(fake)
    monkeypatch.setattr(client, "get", lambda *a, **kw: SimpleNamespace(
        text="<title>Office of the Controller of Budget</title>listing"))
    monkeypatch.setattr(fetcher, "year_end_cbirr_links", lambda text: [EDITION_URL])
    monkeypatch.setattr(pdf_download, "probe_fingerprint", lambda *a, **kw: "Final 5")
    cob_cbirr._FINGERPRINTS.clear()
    # Stop at the parser boundary: assert the actual cached bytes presented to it.
    from seeding import pdf_parsers

    seen = []

    class Parser:
        def __init__(self, path):
            seen.append(path.read_bytes())

        def parse(self):
            return []

    monkeypatch.setattr(pdf_parsers, "CbirrYearEndPayablesParser", Parser)
    monkeypatch.setattr(fetcher, "check_county_payables_entries", lambda *a: None)
    monkeypatch.setattr(
        fetcher, "county_payables_payload", lambda *a, **kw: {"tested": True}
    )
    settings.live_pdf_fetch_enabled = True
    settings.parse_cache_enabled = False
    return client, seen


def test_pending_bills_resumes_other_domains_interrupted_download(
    settings, monkeypatch, caplog
):
    interrupted = _FakeClient(lambda rng: _FakeStream(WHOLE, fail_after=200))
    client, _ = prepare(monkeypatch, settings, interrupted)
    with pytest.raises(PdfDownloadError):
        cob_cbirr.download_cbirr(client, EDITION_URL, settings)
    part = pdf_download._part_path(settings.cache_path / "pdfs", EDITION_URL)
    banked = part.stat().st_size
    assert banked > 0

    def resume(rng):
        if rng:
            return _FakeStream(
                WHOLE[banked:], status=206,
                headers={"Content-Range": f"bytes {banked}-{len(WHOLE) - 1}/{len(WHOLE)}"},
            )
        return _FakeStream(WHOLE)

    downloader = _FakeClient(resume)
    client, seen = prepare(monkeypatch, settings, downloader)
    with caplog.at_level('INFO', logger=fetcher.logger.name):
        payload = fetcher.fetch_county_payables_payload(client, settings)
    assert payload["tested"] is True
    assert payload["_native_report_authority"] is None
    assert payload["native_report_authority_reason"] == "native_report_date_or_scope_unavailable"
    assert 'native_report_date_or_scope_unavailable' in caplog.text
    assert downloader.ranges == [f"bytes={banked}-"]
    assert seen == [WHOLE]


def test_pending_bills_reissue_uses_new_bytes(settings, monkeypatch):
    client, _ = prepare(
        monkeypatch, settings, _FakeClient(lambda rng: _FakeStream(WHOLE))
    )
    cob_cbirr.download_cbirr(client, EDITION_URL, settings)
    replacement = WHOLE.replace(b"x", b"y")
    downloader = _FakeClient(lambda rng: _FakeStream(replacement))
    client, seen = prepare(monkeypatch, settings, downloader)
    monkeypatch.setattr(pdf_download, "probe_fingerprint", lambda *a, **kw: "Final 6")
    fetcher.fetch_county_payables_payload(client, settings)
    assert downloader.ranges == [None]
    assert seen == [replacement]


@pytest.mark.parametrize("warm,status", [(True, 200), (True, 206), (False, 206)])
def test_native_stock_gets_at_most_one_body_from_current_publisher(
    settings, monkeypatch, warm, status,
):
    headers = {"Content-Type": "application/pdf"}
    if warm:
        old = _FakeClient(lambda rng: _FakeStream(WHOLE, headers=headers))
        peer, _ = prepare(monkeypatch, settings, old)
        cob_cbirr.download_cbirr(peer, EDITION_URL, settings)

    transport = _FakeClient(lambda rng: _FakeStream(WHOLE, status=status, headers=headers))
    client, parsed = prepare(monkeypatch, settings, transport)
    monkeypatch.setattr(
        fetcher, "county_payables_payload",
        lambda *args, receipt: {"acquired_at": receipt.get("acquired_at")},
    )
    context = DomainRunContext(None, False, 1)
    if status == 200:
        result = fetcher.fetch_county_payables_payload(client, settings, context=context)
        assert result["acquired_at"] == client.download_receipt(EDITION_URL)["acquired_at"]
        assert parsed == [WHOLE]
    else:
        with pytest.raises(fetcher.CountyPayablesUnavailable, match="dated official PDF acquisition"):
            fetcher.fetch_county_payables_payload(client, settings, context=context)
        assert parsed == []
    assert transport.ranges == [None]
