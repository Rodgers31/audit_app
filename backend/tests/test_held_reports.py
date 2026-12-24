"""Our reviewed volumes keep loading now the publisher's address is gone.

On 23 December 2026 the nightly asked www.oagkenya.go.ke for eleven volumes. It
answered 200 with a web page, every volume went FAILED, and the job went red.
"""
import hashlib
import importlib.util
import json
from contextlib import nullcontext
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

from models import (
    Audit, Country, DocumentStatus, DocumentType, Extraction, IngestionJob,
    IngestionStatus, SourceDocument,
)
from seeding import held_reports
from seeding.config import SeedingSettings
from seeding.domains import audits
from seeding.domains.audits.writer import PersistenceStats
from seeding.http_client import SeedingHttpClient
from seeding.oag_discovery import SiteReading, SiteReport
from seeding.pdf_download import _cache_paths, cached_pdf_meta
from seeding.types import DomainRunContext
from services import audit_report_links as links
from services.receipt_store import LocalReceiptStore

BODY = b"%PDF-1.7\nOne reviewed volume\n%%EOF\n"
SHA = hashlib.sha256(BODY).hexdigest()
OLD = "https://www.oagkenya.go.ke/wp-content/uploads/2026/05/AUDITOR-GENERALS-REPORT-ON-COUNTY-GOVERNMENTS-COUNTY-EXECUTIVES-2024-2025-9.pdf"
ONLINE = "/audit-reports/reviewed-volume/view"
SUMMARY = "https://www.oagkenya.go.ke/wp-content/uploads/2026/05/AUDITOR-GENERALS-SUMMARY-REPORT-ON-COUNTY-GOVERNMENTS-2024-2025.pdf"
WEB_PAGE = httpx.Response(200, text="<html>moved</html>", headers={"content-type": "text/html"})


@pytest.fixture
def world(tmp_path, monkeypatch, db_session):
    """One reviewed volume, a publisher that lost it, and a private store."""
    volume = links.AuditReport(sha256=SHA, title="Reviewed volume", year="2024/25", scope="county",
                               kind="executives", pages=3, size_bytes=len(BODY), old_url=OLD, site_path=None)
    monkeypatch.setattr(links, "reports", lambda: (volume,))
    settings = SeedingSettings(_env_file=None, cache_path=tmp_path / "cache", storage_path=tmp_path / "store",
                               http_cache_enabled=False, rate_limit="10000/sec",
                               pdf_download_timeout_seconds=5, pdf_download_max_bytes=65536)
    asked = []
    answers = {}

    def serve(request):
        asked.append(str(request.url))
        return answers.get(request.url.path, WEB_PAGE)

    store = LocalReceiptStore(tmp_path / "receipts", max_bytes=65536)
    client = SeedingHttpClient(settings, receipt_store=store,
                               client=httpx.Client(transport=httpx.MockTransport(serve)))
    country = Country(iso_code="KEN", name="Kenya", currency="KES", timezone="Africa/Nairobi",
                      default_locale="en-KE")
    db_session.add(country)
    db_session.flush()
    reading = SiteReading(host="https://oagkenya.go.ke")
    w = SimpleNamespace(volume=volume, settings=settings, client=client, store=store, asked=asked,
                        answers=answers, db=db_session, country=country, reading=reading,
                        site=SimpleNamespace(site_reading=reading), cache=settings.cache_path / "pdfs")
    with client:
        yield w


def put_online(w):
    w.reading.reports[ONLINE] = SiteReport(path=ONLINE, sha256=SHA)
    w.answers[ONLINE] = httpx.Response(200, content=BODY, headers={"content-type": "application/pdf"})
    object.__setattr__(w.volume, "site_path", ONLINE)


def ensure(w):
    return held_reports.ensure_checked_copy(w.client, w.settings, OLD, w.site)


def test_the_private_store_supplies_a_volume_the_publisher_took_down(world):
    world.store.put(BODY)
    assert ensure(world) == {"key": SHA[:12], "title": "Reviewed volume", "url": None, "from": "receipt_store"}
    pdf, _ = _cache_paths(world.cache, OLD)
    assert pdf.read_bytes() == BODY
    assert cached_pdf_meta(world.cache, OLD)["restored_from"] == "receipt_store"
    assert world.asked == []


def test_our_store_is_asked_before_the_slow_new_site(world):
    put_online(world)
    world.store.put(BODY)
    assert ensure(world)["from"] == "receipt_store" and world.asked == []


def test_the_new_site_supplies_a_volume_our_store_lacks(world):
    put_online(world)
    assert ensure(world)["from"] == "publisher_new_address"
    assert world.asked == ["https://oagkenya.go.ke" + ONLINE]


def test_other_bytes_at_the_new_address_are_refused(world):
    put_online(world)
    world.answers[ONLINE] = httpx.Response(200, content=BODY.replace(b"One", b"Two"))
    with pytest.raises(held_reports.NoCheckedCopy, match="not the one we reviewed"):
        ensure(world)
    assert not _cache_paths(world.cache, OLD)[0].exists()


def test_a_file_already_in_the_cache_is_checked_not_trusted(world):
    pdf, _ = _cache_paths(world.cache, OLD)
    pdf.parent.mkdir(parents=True)
    pdf.write_bytes(BODY)
    assert ensure(world)["from"] == "earlier_download"
    pdf.write_bytes(BODY.replace(b"One", b"Two"))
    with pytest.raises(held_reports.NoCheckedCopy):
        ensure(world)


def test_a_volume_not_on_the_list_is_left_to_the_ordinary_download(world):
    assert held_reports.ensure_checked_copy(world.client, world.settings, SUMMARY, world.site) is None


def failed_row(w, url=OLD, **changes):
    """The row as the 23 December run left it."""
    pdf, _ = _cache_paths(w.cache, url)
    row = SourceDocument(**{**dict(
        country_id=w.country.id, publisher="Office of the Auditor-General", title="Reviewed volume",
        url=url, file_path=str(pdf), fetch_date=datetime(2026, 5, 1), doc_type=DocumentType.AUDIT,
        md5=hashlib.md5(BODY).hexdigest(), status=DocumentStatus.FAILED, http_status=200,
        meta={"dataset_id": "oag_county_audits", "extracted_md5": hashlib.md5(BODY).hexdigest(),
              "fetch_error": "the server sent a web page"}), **changes})
    w.db.add(row)
    w.db.commit()
    return row


def nightly(w, monkeypatch, parsed=None, load=None):
    def parser(session, doc, settings):
        (parsed if parsed is not None else []).append(doc.url)
        row = Extraction(source_document_id=doc.id, page_number=1, extractor="oag_county_volume",
                         confidence=0.9, extracted_json={"schema": "test"})
        session.add(row)
        session.flush()
        doc.meta = {**doc.meta, "extracted_md5": doc.md5}
        return {"created": 1, "shape": "county_volume", "fresh_extraction_ids": [row.id]}

    def unchanged(session, doc, settings, context, *, fresh_extraction_ids=()):
        return PersistenceStats(processed=1, unchanged=1)

    monkeypatch.setattr(audits, "create_http_client", lambda _: nullcontext(w.client))
    monkeypatch.setattr(audits, "OfficialSiteClient", lambda _: w.site, raising=False)
    monkeypatch.setattr("seeding.extractors.get_parser", lambda _: parser)
    monkeypatch.setattr("seeding.domains.audits.loader.load_blue_book_extractions", load or unchanged)
    job = IngestionJob(domain="audits", status=IngestionStatus.RUNNING, dry_run=False,
                       started_at=datetime.now(timezone.utc), errors=[], meta={})
    w.db.add(job)
    w.db.commit()
    if w.db.get_bind().dialect.name != "postgresql":
        # The job lock needs PostgreSQL. Everything after it is the real path.
        monkeypatch.setattr("seeding.domains.audits.acquisition._job",
                            lambda session, context, lock=False: SimpleNamespace(id=context.job_id))
    return audits.run(w.db, w.settings, DomainRunContext(since=None, dry_run=False, job_id=job.id))


@pytest.mark.parametrize("last_answer", [
    {"http_status": 200, "content_type": "application/pdf"},
    {"http_status": 200, "content_type": None},
    {"http_status": 503, "content_type": "application/pdf"},
    {"http_status": None, "content_type": None}])
def test_a_taken_down_volume_with_a_checked_copy_does_not_fail_the_night(world, monkeypatch, last_answer):
    row = failed_row(world, **last_answer)
    world.store.put(BODY)
    parsed = []
    result = nightly(world, monkeypatch, parsed)
    assert result.errors == []
    assert parsed == [OLD]
    assert result.metadata["checked_copies"][0]["from"] == "receipt_store"
    world.db.refresh(row)
    assert row.status == DocumentStatus.AVAILABLE and "fetch_error" not in row.meta
    assert row.meta["recovered_from_failed_fetch"]["fetch_error"] == "the server sent a web page"
    assert OLD not in world.asked


def test_a_taken_down_volume_with_no_checked_copy_still_fails_loudly(world, monkeypatch):
    row = failed_row(world, status=DocumentStatus.AVAILABLE)
    result = nightly(world, monkeypatch)
    assert any("no checked copy of Reviewed volume" in e for e in result.errors)
    world.db.refresh(row)
    assert row.status == DocumentStatus.AVAILABLE  # the file didn't change; tonight's reading failed


def test_a_checked_copy_that_is_not_the_file_the_row_was_read_from_fails(world, monkeypatch):
    failed_row(world, md5="0" * 32)
    world.store.put(BODY)
    assert any("differs from the existing source binding" in e for e in nightly(world, monkeypatch).errors)


def test_a_retired_address_no_finding_comes_from_is_recorded_not_failed(world, monkeypatch):
    world.store.put(BODY)
    failed_row(world)
    failed_row(world, url=SUMMARY, md5=None, meta={"dataset_id": "oag_county_audits"})
    result = nightly(world, monkeypatch)
    assert result.metadata["retired_documents"] == [SUMMARY]
    assert not any(SUMMARY in e for e in result.errors) and SUMMARY not in world.asked


def test_a_retired_address_with_a_finding_still_fails(world):
    row = failed_row(world, url=SUMMARY)
    assert audits._rests_on_nothing(world.db, SUMMARY) is True
    from models import Entity, EntityType, FiscalPeriod, Severity
    entity = Entity(country_id=world.country.id, type=EntityType.COUNTY, canonical_name="X", slug="x")
    period = FiscalPeriod(country_id=world.country.id, label="FY2024/25", start_date=datetime(2024, 7, 1),
                          end_date=datetime(2025, 6, 30))
    world.db.add_all([entity, period])
    world.db.flush()
    world.db.add(Audit(entity_id=entity.id, period_id=period.id, finding_text="A finding", severity=Severity.INFO,
                       source_document_id=row.id))
    world.db.flush()
    assert audits._rests_on_nothing(world.db, SUMMARY) is False
    assert audits._rests_on_nothing(world.db, "https://oagkenya.go.ke/audit-reports/new/view") is False


LOST_BODY = b"%PDF-1.7\nThe report nobody has any more\n%%EOF\n"
LOST = ("https://www.oagkenya.go.ke/wp-content/uploads/2023/02/REPORT-OF-THE-AUDITOR-GENERAL-FOR-THE-COUNTY-"
        "GOVERNMENTS-FOR-THE-YEAR-2020-2021-_VOLUME-I-COUNTY-EXECUTIVES.pdf")


def lost_report(w, monkeypatch, *, declared=True, findings=2, read=2, loaded=2, file_sha=None, **meta):
    """A 2020/21 volume read long ago, beside one volume our store still has."""
    from models import Entity, EntityType, FiscalPeriod, Severity

    lost = links.AuditReport(
        sha256=hashlib.sha256(LOST_BODY).hexdigest(), title="Lost volume", year="2020/21", scope="county",
        kind="executives", pages=3, size_bytes=len(LOST_BODY), old_url=LOST, site_path=None, copy_lost=declared)
    held = links.reports()
    monkeypatch.setattr(links, "reports", lambda: (*held, lost))
    w.store.put(BODY)
    md5 = hashlib.md5(LOST_BODY).hexdigest()
    row = failed_row(w, url=LOST, md5=md5, meta={**{
        "dataset_id": "oag_county_audits", "extracted_md5": md5, "extraction_stats": {"findings": findings},
        "last_extraction_attempt": {"status": "complete"},
    }, **meta})
    row.meta = {"pdf_artifact_v1": {
        "md5": md5, "sha256": file_sha or lost.sha256, "publisher": row.publisher, "size_bytes": len(LOST_BODY),
        "source_url": LOST, "validation": "pdf_magic_and_final_eof", "report_title": row.title, "schema_version": 1,
        "verification_time": "2026-10-30T02:22:59.910558+00:00", "source_document_id": row.id,
        "verification_time_reason": None}, **row.meta}
    entity = Entity(country_id=w.country.id, type=EntityType.COUNTY, canonical_name="X", slug="x")
    period = FiscalPeriod(country_id=w.country.id, label="FY2020/21", start_date=datetime(2020, 7, 1),
                          end_date=datetime(2021, 6, 30))
    w.db.add_all([entity, period])
    w.db.flush()
    w.db.add_all(Extraction(source_document_id=row.id, page_number=n, extractor="oag_blue_book", confidence=0.9,
                            extracted_json={"n": n}) for n in range(read))
    w.db.add_all(Audit(entity_id=entity.id, period_id=period.id, finding_text=f"Finding {n}", severity=Severity.INFO,
                       source_document_id=row.id) for n in range(loaded))
    w.db.commit()
    return lost


def test_a_report_nobody_has_any_more_does_not_fail_the_night_once_every_finding_is_held(world, monkeypatch):
    """Both 2020/21 county volumes went with the old site before our store kept
    them. Their 1,498 findings are read and loaded; asking again can only fail."""
    lost = lost_report(world, monkeypatch)
    loaded = []

    def load(session, doc, settings, context, *, fresh_extraction_ids=()):
        loaded.append(doc.url)
        return PersistenceStats(processed=1, updated=1)

    result = nightly(world, monkeypatch, load=load)
    assert result.errors == []
    # Loaded again from what was read out of it, so a better rule reaches it too.
    assert loaded.count(LOST) == 1
    assert result.metadata["kept_without_copy"] == [
        {"key": lost.key, "title": "Lost volume", "findings": 2, "loaded": {"updated": 1, "unchanged": 0}}]
    assert [d["url"] for d in result.metadata["documents"]] == [OLD]  # never counted as read tonight
    assert result.metadata["refresh_completion"]["complete"] is True
    assert LOST not in world.asked


@pytest.mark.parametrize("gap", [
    {"declared": False}, {"read": 1}, {"loaded": 1}, {"findings": 3}, {"findings": 0, "read": 0, "loaded": 0},
    {"extracted_md5": "0" * 32}, {"file_sha": "0" * 64}, {"pdf_artifact_v1": None},
    {"last_extraction_attempt": {"status": "failed"}}])
def test_a_lost_report_still_fails_the_night_unless_all_of_it_is_held(world, monkeypatch, gap):
    lost_report(world, monkeypatch, **gap)
    result = nightly(world, monkeypatch)
    assert any("no checked copy of Lost volume" in e for e in result.errors)
    assert result.metadata["kept_without_copy"] == []


@pytest.mark.parametrize("wrong", [{"created": 1}, {"skipped": 1}, {"errors": ["extraction 7: missing fiscal_year"]}])
def test_loading_a_lost_report_again_may_never_add_or_drop_a_finding(world, monkeypatch, wrong):
    lost_report(world, monkeypatch)
    result = nightly(world, monkeypatch, load=lambda session, doc, *a, **k: PersistenceStats(
        processed=1, **(wrong if doc.url == LOST else {"unchanged": 1})))
    assert any(LOST in e and "again" in e for e in result.errors)
    assert result.metadata["kept_without_copy"] == []


def test_a_lost_report_that_turns_up_again_is_read(world, monkeypatch):
    lost_report(world, monkeypatch)
    world.store.put(LOST_BODY)
    parsed = []
    result = nightly(world, monkeypatch, parsed)
    assert LOST in parsed and result.metadata["kept_without_copy"] == []


def test_only_the_two_2020_21_county_volumes_are_declared_lost():
    lost = [r for r in links.reports() if r.copy_lost]
    assert [(r.year, r.kind, r.site_path) for r in lost] == [
        ("2020/21", "executives", None), ("2020/21", "assemblies", None)]


def test_a_new_database_gets_the_volumes_we_hold_and_an_old_row_keeps_its_facts(world, monkeypatch):
    """GREEN-BOOK names don't say "county", so nothing else would queue them."""
    world.store.put(BODY)
    parsed = []
    result = nightly(world, monkeypatch, parsed)
    assert (parsed, result.errors) == ([OLD], [])
    row = world.db.query(SourceDocument).filter_by(url=OLD).one()
    assert row.meta["oag_discovery"]["fiscal_year"] == "2024/2025" and row.md5 == hashlib.md5(BODY).hexdigest()
    row.meta = {**row.meta, "oag_discovery": {**row.meta["oag_discovery"], "note": "its own"}}
    world.db.commit()
    nightly(world, monkeypatch)
    world.db.refresh(row)
    assert row.meta["oag_discovery"]["note"] == "its own"


def test_a_report_registered_from_the_new_site_is_remembered(db_session, world):
    """Its address ends in /view, and the list of known reports wanted .pdf."""
    from seeding.source_registry import SOURCE_REGISTRY
    from seeding.domains.audits.candidates import split_national_audit_candidates
    url = "https://oagkenya.go.ke/audit-reports/popular-report-on-national-government/view"
    failed_row(world, url=url)
    national = SOURCE_REGISTRY["oag_national_audits"]
    assert audits._known_document_urls(world.db, national) == [url]
    assert split_national_audit_candidates([url]) == ([], [(url, "popular_report")])


def drop_script():
    path = Path(__file__).resolve().parents[2] / ".github/scripts/drop_private_pdf_copies.py"
    spec = importlib.util.spec_from_file_location("drop_private_pdf_copies", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_private_copies_never_reach_the_shared_cache(tmp_path):
    script = drop_script()
    assert script.PUBLIC_ORIGINS - {None} == held_reports.CHECKED_COPY_ORIGINS - held_reports.PRIVATE_ORIGINS
    marks = {"a": "receipt_store", "b": "county_archive", "c": "publisher_new_address",
             "d": "earlier_download", "e": None, "f": "something_new"}
    for name, origin in marks.items():
        (tmp_path / f"{name}.pdf").write_bytes(b"%PDF")
        (tmp_path / f"{name}.json").write_text(json.dumps({"restored_from": origin} if origin else {}))
    assert script.drop(tmp_path) == 3
    assert sorted(p.name for p in tmp_path.glob("*.pdf")) == ["c.pdf", "d.pdf", "e.pdf"]
