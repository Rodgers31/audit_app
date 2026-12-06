"""Replay the retained Nandi source alongside the existing CoB and Treasury cohorts."""

from datetime import date
import os
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy.orm import Session

from models import Extraction, Loan, SourceDocument
from scripts.register_nandi_pending_bills_history import register
from seeding.config import SeedingSettings
from seeding.domains.pending_bills.nandi_history import acquire, parse_reviewed_pages
from seeding.http_client import SeedingHttpClient
from services.nandi_pending_bills_history import DIGEST, URL, NandiHistoryRefused, county_treasury_observation, read_receipt
from services.receipt_store import LocalReceiptStore
from test_pending_bills_aging_postgres import pg_engine  # noqa: F401
from test_pending_bills_stock_publication_postgres import (
    BROP_LISTING, LISTING_URL, _older_catalogues, _routes, native_payables,  # noqa: F401
)


@pytest.fixture(scope="module")
def original_pdf():
    location = os.environ.get("PENDING_BILLS_848_ARTIFACT_DIR")
    if not location:
        pytest.skip("Set PENDING_BILLS_848_ARTIFACT_DIR to the exact retained publisher editions")
    return Path(location) / "nandi-q2-2026.pdf"


def _receipt(directory, body):
    requests = []

    def publisher(request):
        requests.append((request.method, str(request.url)))
        assert requests == [("GET", URL)]
        return httpx.Response(200, content=body, headers={"content-type": "application/pdf"})

    store = LocalReceiptStore(directory / "receipts")
    with SeedingHttpClient(SeedingSettings(max_retries=1), receipt_store=store,
                           client=httpx.Client(transport=httpx.MockTransport(publisher))) as client:
        result = acquire(client, directory)
    assert requests == [("GET", URL)]
    return result, store


@pytest.mark.parametrize(("county", "day"), [
    ("Nandi", None), ("Nandi", date(2025, 7, 1)), ("Nandi", date(2026, 6, 30)),
    ("Mombasa", date(2025, 12, 31)),
])
def test_county_treasury_reader_is_off_for_other_requests_without_accessing_db(county, day):
    assert county_treasury_observation(None, SimpleNamespace(canonical_name=county), day) is None


def test_original_county_pdf_and_changed_bytes(original_pdf, tmp_path):
    body = original_pdf.read_bytes()
    receipt, store = _receipt(tmp_path, body)
    assert store.read(DIGEST) == body
    row = read_receipt(receipt)
    assert row["as_at"] == "2025-12-31"
    assert row["total_pending"] == row["executive_pending"] == 561_805_456
    assert row["assembly_pending"] == 0
    assert row["assembly_basis"] == "explicit_nil_in_narrative"
    assert row["component_difference_kes"] == 1
    assert row["aging_buckets"] is None
    changed = body[:-1] + bytes((body[-1] ^ 1,))
    with pytest.raises(NandiHistoryRefused, match="bytes, origin or custody"):
        _receipt(tmp_path, changed)


@pytest.mark.parametrize("change", ["assembly_dashes", "ageing_mismatch", "stale_reporting_date"])
def test_page_requires_exact_nil_stock_and_period(original_pdf, change):
    from pypdfium2 import PdfDocument

    with PdfDocument(original_pdf) as pdf:
        cover, page, aging = [pdf[index].get_textpage().get_text_bounded() for index in (0, 6, 7)]
    if change == "assembly_dashes":
        page = page.replace("nil for the County Assembly", "not reported for the County Assembly")
    elif change == "ageing_mismatch":
        aging = aging.replace("993,223,846", "561,805,456")
    else:
        page = page.replace("31 December 2025", "30 June 2026")
    with pytest.raises(NandiHistoryRefused):
        parse_reviewed_pages(cover, page, aging)


def test_genuine_nandi_history_keeps_current_and_historical_cob_stock(
    pg_engine, native_payables, original_pdf, monkeypatch, tmp_path,
):
    bodies, execute, snapshot = native_payables
    current = {url: bodies[url] for url in (BROP_LISTING, LISTING_URL)}
    bodies.update(_older_catalogues(bodies))
    assert execute("older-cob-brop").errors == []
    bodies.update(current)
    assert execute("current-cob-brop").errors == []
    accepted = snapshot()
    body = original_pdf.read_bytes()
    receipt, _ = _receipt(tmp_path, body)
    destination = _RecordingStore(tmp_path / "registered")
    historical_url = "/api/v1/pending-bills/counties/nandi?as_at=2025-12-31"
    county_url = "/api/v1/pending-bills/counties/nandi"
    summary_url = "/api/v1/pending-bills/summary"
    routes = [county_url, county_url + "?as_at=2025-07-01", county_url + "?as_at=2025-06-30",
              county_url + "?as_at=2026-06-30", summary_url]
    import main

    main.clear_all_caches()
    with _routes(monkeypatch, pg_engine) as api:
        historical_base = api.get(historical_url).json()
        previous = {route: api.get(route).json() for route in routes}
        assert "county_treasury_observation" not in historical_base
        assert historical_base["total_pending"] is None
        assert previous[routes[1]]["total_pending"] is None
        assert previous[routes[2]]["total_pending"] is not None
        assert previous[county_url]["total_pending"] is None
        assert previous[summary_url]["coverage"]["county_count"] == 46
        assert previous[summary_url]["coverage"]["missing_counties"] == ["Nandi"]
        assert previous[summary_url]["reported_county_sum"] == 172_526_690_000
        assert previous[summary_url]["total_pending_amount"] is None

        with Session(pg_engine) as session, session.begin():
            with pytest.raises(NandiHistoryRefused, match="sealed acquisition"):
                register(session, dict(receipt), apply=True, custody=lambda: destination)
            assert register(session, receipt)["disposition"] == "would_insert"
            assert session.query(SourceDocument).filter_by(url=URL).count() == 0
            assert destination.puts == []
            added = register(session, receipt, apply=True, custody=lambda: destination)
            assert added["disposition"] == "inserted"
            assert destination.puts == [DIGEST] and destination.read(DIGEST) == body
        main.clear_all_caches()
        historical = api.get(historical_url).json()
        observed = historical.pop("county_treasury_observation")
        assert historical == historical_base
        assert observed["total_pending"] == 561_805_456
        assert observed["assembly_pending"] == 0
        assert observed["aging_buckets"] is None
        assert observed["source"] == {
            "publisher": "Nandi County Treasury", "title": "Quarter Two Nandi County Budget Implementation Review Report, FY 2025/26",
            "url": URL, "page": 7, "table": "Table 1.2", "sha256": DIGEST,
            "source_document_id": added["source_document_id"], "extraction_id": added["extraction_id"],
        }
        for route, before in previous.items():
            assert api.get(route).json() == before
        assert "county_treasury_observation" not in api.get(
            "/api/v1/pending-bills/counties/mombasa?as_at=2025-12-31"
        ).json()

        again, _ = _receipt(tmp_path, body)
        with Session(pg_engine) as session, session.begin():
            assert register(session, again, apply=True, custody=lambda: destination) == {**added, "disposition": "unchanged"}
            original = session.get(Extraction, added["extraction_id"])
            session.add(Extraction(source_document_id=original.source_document_id, extractor=original.extractor,
                                   page_number=original.page_number, extracted_json=original.extracted_json))
        assert snapshot() == accepted
        assert destination.puts == [DIGEST]
        with Session(pg_engine) as session, session.begin():
            with pytest.raises(NandiHistoryRefused, match="Ambiguous"):
                register(session, again, apply=True, custody=lambda: destination)
            assert session.query(Loan).count() == len(accepted)
        main.clear_all_caches()
        assert api.get(historical_url).json() == historical_base


@pytest.mark.parametrize("lost", ["scratch_before_promotion", "destination_before_persistence"])
def test_late_custody_failure_leaves_no_nandi_registration(
    pg_engine, original_pdf, tmp_path, monkeypatch, lost,
):
    from test_pending_bills_aging_persistence import populate_counties
    from models import Country

    receipt, store = _receipt(tmp_path, original_pdf.read_bytes())
    destination = _RecordingStore(tmp_path / "registered")
    with Session(pg_engine) as session, session.begin():
        populate_counties(session, session.query(Country).one().id)

    def missing(digest):
        raise FileNotFoundError(digest)

    if lost == "scratch_before_promotion":
        monkeypatch.setattr(store, "read", missing)
    else:
        retained = destination.read
        reads = []
        def read_once(digest):
            reads.append(digest)
            return retained(digest) if len(reads) == 1 else missing(digest)

        monkeypatch.setattr(destination, "read", read_once)
    with Session(pg_engine) as session, session.begin():
        with pytest.raises(NandiHistoryRefused, match="custody promotion|Stored Nandi evidence"):
            register(session, receipt, apply=True, custody=lambda: destination)
        assert destination.puts == ([] if lost == "scratch_before_promotion" else [DIGEST])
        assert session.query(SourceDocument).count() == 0
        assert session.query(Extraction).count() == 0
        assert session.query(Loan).count() == 0


@pytest.mark.parametrize(("mode", "changed"), [([], False), (["--preflight"], False), (["--apply"], True)])
def test_operator_preflight_and_invalid_apply_do_not_put_to_destination(
    original_pdf, tmp_path, monkeypatch, mode, changed,
):
    from contextlib import contextmanager
    from types import SimpleNamespace

    import database
    from scripts import register_nandi_pending_bills_history as operator

    body = original_pdf.read_bytes()
    if changed:
        body = body[:-1] + bytes((body[-1] ^ 1,))
    destination = _RecordingStore(tmp_path / "destination")
    connections = []
    destination_requests = []

    def configured(settings):
        destination_requests.append(settings)
        return destination

    monkeypatch.setattr(operator, "configured_receipt_store", configured)

    def publisher(request):
        assert str(request.url) == URL
        return httpx.Response(200, content=body, headers={"content-type": "application/pdf"})

    def client(settings, *, receipt_store):
        return SeedingHttpClient(settings, receipt_store=receipt_store,
                                 client=httpx.Client(transport=httpx.MockTransport(publisher)))

    @contextmanager
    def begin():
        connections.append("connected")
        yield SimpleNamespace(execute=lambda sql: connections.append(str(sql)))

    monkeypatch.setattr(operator, "SeedingHttpClient", client)
    monkeypatch.setattr(database, "SessionLocal", SimpleNamespace(begin=begin))
    monkeypatch.setattr(operator, "register", lambda *args, **kwargs: {"disposition": "would_insert"})
    if changed:
        with pytest.raises(NandiHistoryRefused):
            operator.main(["--configured-receipt-store", *mode])
    else:
        operator.main(["--configured-receipt-store", *mode])
    assert destination.puts == destination_requests == []
    assert connections == (["connected", "SET TRANSACTION READ ONLY"] if mode == ["--preflight"] else [])


class _RecordingStore(LocalReceiptStore):
    def __init__(self, directory):
        super().__init__(directory)
        self.puts = []

    def put(self, body):
        key = super().put(body)
        self.puts.append(key)
        return key


def test_apply_without_custody_refuses_before_settings(monkeypatch):
    from scripts import register_nandi_pending_bills_history as operator

    def fail_settings():
        pytest.fail("invalid apply cannot resolve settings or acquire a source")

    monkeypatch.setattr(operator, "get_settings", fail_settings)
    with pytest.raises(SystemExit) as failure:
        operator.main(["--apply"])
    assert failure.value.code == 2
