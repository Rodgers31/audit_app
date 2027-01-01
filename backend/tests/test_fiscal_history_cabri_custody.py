"""Qualification of the single reviewed CABRI delivery path and its custody."""
from copy import deepcopy
from dataclasses import replace
from hashlib import sha256
import json
import os
from pathlib import Path

from fastapi.testclient import TestClient
import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

import database
from models import Base, Country, Extraction, FiscalSummary, SourceDocument
from scripts import register_fiscal_history as command
from seeding.config import SeedingSettings
from seeding.domains.fiscal_summary import history_measures as history
from seeding.http_client import PdfDownloadIncomplete, SeedingHttpClient
from services.fiscal_qualification import VERSION, measure_evidence, qualify_measure
from services.receipt_store import LocalReceiptStore
from tests.acceptance_owned_pg import owned_schema

FIRST = history.BUDGETS["FY 2022/23"]
CABRI = history.CABRI_REVIEWED_COPY
BASIS = history.SERVICE_BASIS
PRELIMINARY_KES = 1_201_033_000_000
PRELIMINARY_SOURCE = {
    "url": "https://cob.go.ke/previous-review",
    "sha256": "9" * 64,
    "title": "Earlier reviewed preliminary debt service",
    "page": "PDF p. 30",
}


def _conforming_receipt():
    return {
        "request": {"method": "GET", "url": CABRI}, "request_url": CABRI, "response_url": CABRI,
        "status": 200, "source_kind": "pdf", "content_type": "application/pdf", "digest_scope": "decoded_stream_body",
        "acquired_at": "2026-12-12T19:00:00+00:00", "digest": FIRST.sha256, "byte_size": FIRST.size,
        "storage_key": FIRST.sha256, "byte_check": {"status": "matched", "sha256": FIRST.sha256},
    }


@pytest.mark.parametrize(("field", "value"), [
    ("request", None), ("request_url", None), ("response_url", None), ("status", 206),
    ("byte_size", FIRST.size - 1), ("digest", "0" * 64), ("content_type", "text/html"),
    ("digest_scope", "response.content"), ("acquired_at", "2026-12-12T19:00:00"),
    ("storage_key", None), ("byte_check", {"status": "missing", "sha256": FIRST.sha256}),
    ("acquisition_kind", "local_cached_bytes"),
])
def test_copy_guard_requires_the_whole_actual_acquisition(field, value):
    assert history.acquisition_matches(FIRST, _conforming_receipt())
    assert not history.acquisition_matches(FIRST, {**_conforming_receipt(), field: value})


@pytest.mark.parametrize("changed", [CABRI + "?mirror=1", CABRI.replace("www.cabri-sbo.org", "cabri-sbo.org"),
                                    CABRI.replace("ac4ddb.pdf", "another-edition.pdf")])
def test_only_the_exact_cabri_url_and_the_one_enrolled_edition_qualify(changed):
    receipt = _conforming_receipt()
    receipt.update(request={"method": "GET", "url": changed}, request_url=changed, response_url=changed)
    assert not history.acquisition_matches(FIRST, receipt)
    other = history.BUDGETS["FY 2023/24"]
    receipt = _conforming_receipt()
    receipt.update(digest=other.sha256, byte_size=other.size, storage_key=other.sha256,
                   byte_check={"status": "matched", "sha256": other.sha256})
    assert not history.acquisition_matches(other, receipt)


@pytest.mark.parametrize("copy", history.REVIEWED_COB_COPIES, ids=lambda copy: copy.number)
def test_each_retained_cob_parser_and_custody_cannot_authorize_any_other_edition(copy):
    for edition in history.EDITIONS:
        receipt = {
            "acquisition_kind": "local_cached_bytes",
            "parser_version": copy.parser_version,
            "request": {"method": "GET", "url": edition.url},
            "request_url": edition.url, "response_url": edition.url,
            "status": None, "acquired_at": None, "content_type": None,
            "source_kind": "pdf", "digest_scope": "response.content",
            "digest": edition.sha256, "byte_size": edition.size, "storage_key": edition.sha256,
            "byte_check": {"status": "matched", "sha256": edition.sha256},
        }
        assert history.acquisition_matches(edition, receipt) is (edition == copy.edition)
        assert not history.acquisition_matches(edition, {**receipt, "parser_version": history.PARSER})


class StoreSpy(LocalReceiptStore):
    def __init__(self, root):
        super().__init__(root)
        self.puts = []
        self.reads = []
        self.fail_on_second_read = None

    def put(self, body):
        digest = sha256(body).hexdigest()
        self.puts.append(digest)
        return super().put(body)

    def read(self, digest):
        self.reads.append(digest)
        if digest == self.fail_on_second_read and self.reads.count(digest) > 1:
            raise ValueError("Owned store became unavailable before the SQL receipt")
        return super().read(digest)


@pytest.fixture
def transport(monkeypatch, tmp_path):
    directory = os.environ.get("FISCAL_HISTORY_CABRI_FIXTURE_DIR")
    if not directory:
        pytest.skip("Set FISCAL_HISTORY_CABRI_FIXTURE_DIR to the five exact reviewed originals")
    source_dir = Path(directory)
    names = ("15802", "15997", "16252", "16327", "apdmr")
    bodies = {edition.url: (source_dir / f"{name}.pdf").read_bytes()
              for name, edition in zip(names, history.EDITIONS, strict=True)}
    bodies[CABRI] = bodies[FIRST.url]
    assert all(sha256(bodies[edition.url]).hexdigest() == edition.sha256 for edition in history.EDITIONS)
    state = {"allow_canonical_first": False, "bad_copy": False, "block_second": False, "blocked_new": set()}
    seen = []
    target = StoreSpy(tmp_path / "configured")
    settings = SeedingSettings(_env_file=None, max_retries=1)

    def serve(request):
        url = str(request.url)
        seen.append(url)
        if url == FIRST.url and not state["allow_canonical_first"]:
            raise httpx.ConnectTimeout("Owned fixture emulates failed official connection", request=request)
        if url == history.BUDGETS["FY 2023/24"].url and state["block_second"]:
            raise httpx.ConnectTimeout("Owned fixture emulates failed CoB 15997 connection", request=request)
        if url in state["blocked_new"]:
            raise httpx.ConnectTimeout("Owned fixture emulates CoB canonical outage", request=request)
        body = bodies[url]
        if url == CABRI and state["bad_copy"]:
            body = body[:100] + bytes([body[100] ^ 1]) + body[101:]
        return httpx.Response(200, content=body, headers={"content-type": "application/pdf"})

    def client(settings, *, receipt_store):
        transport = httpx.MockTransport(serve)
        return SeedingHttpClient(settings, client=httpx.Client(transport=transport), receipt_store=receipt_store)

    monkeypatch.setattr(command, "SeedingHttpClient", client)
    monkeypatch.setattr(command, "get_settings", lambda: settings)
    monkeypatch.setattr(command, "configured_receipt_store", lambda _: target)
    return state, seen, target


@pytest.fixture
def pg(monkeypatch):
    with owned_schema() as (engine, _):
        Base.metadata.create_all(engine)
        monkeypatch.setattr(database, "SessionLocal", sessionmaker(bind=engine))
        with Session(engine) as db, db.begin():
            db.add(Country(iso_code="KEN", name="Kenya", currency="KES", timezone="Africa/Nairobi", default_locale="en"))
            for period in history.BUDGETS:
                row = FiscalSummary(fiscal_year=period, unit="KES", page_ref="PDF p. 30", meta={})
                if period == "FY 2022/23":
                    row.debt_service_cost = PRELIMINARY_KES
                    row.meta = {"fiscal_measure_contract": {
                        "version": VERSION, "measures": {"debt_service_cost": measure_evidence(
                            PRELIMINARY_KES, period, BASIS, "Preliminary", 1_000_000, PRELIMINARY_SOURCE,
                        )},
                    }}
                db.add(row)
        yield engine


def _snapshot(engine):
    with Session(engine) as db:
        return tuple(db.execute(select(model.__table__).order_by(model.id)).mappings().all()
                     for model in (FiscalSummary, SourceDocument, Extraction))


def _invoke(capsys, *, copy=True, apply=True, retained=None, additional=None):
    args = ["--configured-receipt-store"]
    if copy:
        args.append("--reviewed-cabri-copy")
    if retained is not None:
        args.extend(("--reviewed-retained-cob-15997", *(str(path) for path in retained)))
    for number, files in (additional or {}).items():
        args.extend((f"--reviewed-retained-cob-{number}", *(str(path) for path in files)))
    if apply:
        args.append("--apply")
    command.main(args)
    return json.loads(capsys.readouterr().out)


def test_changed_staged_mirror_bytes_never_reach_configured_custody(transport, capsys):
    state, seen, target = transport
    state["bad_copy"] = True
    with pytest.raises(ValueError, match="Reviewed source acquisition refused"):
        _invoke(capsys)
    assert seen == [CABRI] and target.puts == target.reads == []


@pytest.mark.parametrize("mirror_first", [True, False])
def test_exact_five_originals_keep_source_identity_seven_figures_and_replay(
    transport, pg, monkeypatch, capsys, mirror_first,
):
    state, seen, target = transport
    before = _snapshot(pg)
    if mirror_first:
        with pytest.raises(PdfDownloadIncomplete):
            _invoke(capsys, copy=False, apply=False)
        assert seen == [FIRST.url]
        seen.clear()
    else:
        state["allow_canonical_first"] = True

    preview = _invoke(capsys, copy=mirror_first, apply=False)
    assert len(preview["sources"]) == 5 and sum(len(entry["observations"]) for entry in preview["sources"]) == 7
    assert preview["sources"][0]["url"] == FIRST.url
    assert preview["sources"][0]["acquisition_url"] == (CABRI if mirror_first else FIRST.url)
    assert seen == [CABRI if mirror_first else FIRST.url, *(entry.url for entry in history.EDITIONS[1:])]
    assert target.puts == target.reads == [] and _snapshot(pg) == before

    first = _invoke(capsys, copy=mirror_first)
    expected = {
        ("FY 2022/23", "appropriated_budget"): 3_691_070_000_000,
        ("FY 2023/24", "appropriated_budget"): 4_336_230_000_000,
        ("FY 2024/25", "appropriated_budget"): 4_491_250_000_000,
        ("FY 2025/26", "appropriated_budget"): 4_690_569_079_605,
        ("FY 2023/24", "debt_service_cost"): 1_580_766_000_000,
        ("FY 2024/25", "debt_service_cost"): 1_722_104_000_000,
        ("FY 2025/26", "debt_service_cost"): 1_872_138_000_000,
    }
    assert {(entry["period"], entry["field"]): entry["candidate_kes"]
            for entry in first["registration"]} == expected
    assert len(first["registration"]) == 7 and len(set(target.puts)) == 5
    after = _snapshot(pg)
    assert len(after[1]) == len(after[2]) == 5 and after[0][0]["id"] == before[0][0]["id"]
    document = next(row for row in after[1] if row["url"] == FIRST.url)
    receipt = next(row for row in after[2] if row["source_document_id"] == document["id"])
    raw = receipt["extracted_json"]["response_receipt"]
    assert document["publisher"] == history.COB and receipt["page_number"] == FIRST.page == 36
    assert raw["request_url"] == raw["response_url"] == (CABRI if mirror_first else FIRST.url)
    assert document["http_status"] == (None if mirror_first else 200)
    assert document["metadata"].get("custody_acquisition_url") == (CABRI if mirror_first else None)
    assert sha256(target.read(raw["storage_key"])).hexdigest() == FIRST.sha256

    with Session(pg) as db:
        rows = {row.fiscal_year: row for row in db.scalars(select(FiscalSummary))}
        for (year, field), amount in expected.items():
            assert qualify_measure(rows[year], field)[0] == amount
        amount, preliminary, reason = qualify_measure(rows["FY 2022/23"], "debt_service_cost")
        assert amount == PRELIMINARY_KES and reason is None and preliminary["vintage"] == "Preliminary"
        assert preliminary["source"] == PRELIMINARY_SOURCE

    state["allow_canonical_first"] = True
    for mode in (mirror_first, not mirror_first):
        replay = _invoke(capsys, copy=mode)
        assert all(row["outcome"] == "already_qualified" for row in replay["registration"])
        assert _snapshot(pg) == after

    import main

    def owned_db():
        with Session(pg) as session:
            yield session

    monkeypatch.setitem(main.app.dependency_overrides, main.get_db, owned_db)
    client = TestClient(main.app)
    try:
        response = client.get("/api/v1/fiscal/summary")
        assert response.status_code == 200, response.text
        rows = response.json()["history"]
        row = next(row for row in rows if row["fiscal_year"] == "FY 2022/23")
        assert row["appropriated_budget"] == expected[("FY 2022/23", "appropriated_budget")]
        source = row["measure_qualifications"]["appropriated_budget"]["source"]
        assert source["url"] == FIRST.url and source["sha256"] == FIRST.sha256
        assert row["debt_service_cost"] == PRELIMINARY_KES
    finally:
        client.close()


def test_late_durable_readback_failure_rolls_back_all_five_registrations(transport, pg, capsys):
    _, _, target = transport
    before = _snapshot(pg)
    target.fail_on_second_read = history.TREASURY_EDITION.sha256
    with pytest.raises(ValueError, match="Stored fiscal history receipt disagrees"):
        _invoke(capsys)
    assert _snapshot(pg) == before


def test_remote_target_refuses_local_store_before_promoting_verified_bytes(transport, pg, monkeypatch, capsys):
    _, _, target = transport
    before = _snapshot(pg)
    # Keep actual engine connections on the owned fixture and present only its
    # settings-visible host as remote to exercise the production guard.
    monkeypatch.setattr(pg, "url", pg.url.set(host="app-data.invalid"))
    with pytest.raises(ValueError, match="remote database requires configured durable"):
        _invoke(capsys)
    assert target.puts == target.reads == [] and _snapshot(pg) == before


@pytest.mark.parametrize("fault", ["receipt_origin", "locator", "canonical_http_status"])
def test_replay_refuses_an_inconsistent_stored_copy(transport, pg, capsys, fault):
    _invoke(capsys)
    with Session(pg) as db, db.begin():
        document = db.scalars(select(SourceDocument).where(SourceDocument.url == FIRST.url)).one()
        if fault == "canonical_http_status":
            document.http_status = 200
        else:
            extraction = db.scalars(select(Extraction).where(Extraction.source_document_id == document.id)).one()
            altered = deepcopy(extraction.extracted_json)
            if fault == "receipt_origin":
                altered["response_receipt"]["request_url"] = FIRST.url
            else:
                altered["response_receipt"]["observations"][0]["locator"]["page"] += 1
            extraction.extracted_json = altered
    before = _snapshot(pg)
    with pytest.raises(ValueError, match="Stored fiscal history (receipt|custody origin) disagrees"):
        _invoke(capsys)
    assert _snapshot(pg) == before


@pytest.fixture
def retained_15997():
    files = os.environ.get("FISCAL_HISTORY_15997_ACQUISITION")
    if files is None:
        pytest.skip("Set FISCAL_HISTORY_15997_ACQUISITION to the exact reviewed transport record")
    return Path(os.environ["FISCAL_HISTORY_CABRI_FIXTURE_DIR"]) / "15997.pdf", Path(files)


def test_reviewed_retained_15997_closes_transport_gap_without_claiming_a_fresh_get(
    transport, pg, monkeypatch, capsys, retained_15997,
):
    state, seen, target = transport
    state["block_second"] = True
    before = _snapshot(pg)
    with pytest.raises(PdfDownloadIncomplete):
        _invoke(capsys, apply=False)
    assert seen == [CABRI, history.BUDGETS["FY 2023/24"].url]
    seen.clear()
    preview = _invoke(capsys, apply=False, retained=retained_15997)
    assert len(preview["sources"]) == 5 and sum(len(part["observations"]) for part in preview["sources"]) == 7
    edition = history.BUDGETS["FY 2023/24"]
    assert edition.url not in seen
    selected = preview["sources"][1]
    assert selected["url"] == edition.url and selected["http_status"] is None
    assert selected["acquisition_kind"] == "local_cached_bytes"
    assert selected["observations"][0]["checks"]["transport"] is False
    assert selected["observations"][0]["value"] == "4336230000000"
    assert selected["observations"][0]["locator"]["page"] == 39
    assert target.puts == target.reads == [] and _snapshot(pg) == before

    result = _invoke(capsys, retained=retained_15997)
    assert len(result["registration"]) == 7
    after = _snapshot(pg)
    assert len(after[1]) == len(after[2]) == 5
    document = next(row for row in after[1] if row["url"] == edition.url)
    extraction = next(row for row in after[2] if row["source_document_id"] == document["id"])
    raw = extraction["extracted_json"]["response_receipt"]
    assert document["publisher"] == history.COB and extraction["page_number"] == 39
    assert raw["status"] is raw["acquired_at"] is raw["content_type"] is document["http_status"] is None
    assert document["metadata"]["reviewed_historical_acquisition"] == selected["historical_acquisition"]
    assert selected["historical_acquisition"]["status"] == 200
    assert selected["historical_acquisition"]["url"] == edition.url
    assert selected["historical_acquisition"]["completed_at"] == "2026-12-12T18:15:48.938915+00:00"
    assert sha256(target.read(edition.sha256)).hexdigest() == edition.sha256

    assert all(record["outcome"] == "already_qualified" for record in _invoke(
        capsys, retained=retained_15997,
    )["registration"])
    state["block_second"] = False
    assert all(record["outcome"] == "already_qualified" for record in _invoke(capsys)["registration"])
    assert _snapshot(pg) == after

    import main

    def owned_db():
        with Session(pg) as session:
            yield session

    main.clear_all_caches()
    monkeypatch.setitem(main.app.dependency_overrides, main.get_db, owned_db)
    with TestClient(main.app) as client:
        response = client.get("/api/v1/fiscal/summary")
        assert response.status_code == 200
        periods = {record["fiscal_year"]: record for record in response.json()["history"]}
        current = periods["FY 2023/24"]
        assert current["appropriated_budget"] == 4_336_230_000_000
        proof = current["measure_qualifications"]["appropriated_budget"]
        assert proof["source"]["url"] == edition.url and proof["source"]["page"] == "Table 3.2, PDF p.39"
        assert proof["source_document_id"] == document["id"] and proof["extraction_id"] == extraction["id"]
        prior = periods["FY 2022/23"]
        assert prior["debt_service_cost"] == PRELIMINARY_KES
        assert prior["measure_qualifications"]["debt_service_cost"]["vintage"] == "Preliminary"
        assert prior["measure_qualifications"]["debt_service_cost"]["source"] == PRELIMINARY_SOURCE

@pytest.mark.parametrize("fault", ["missing_input", "wrong_edition", "changed_bytes", "changed_acquisition_record"])
def test_retained_15997_refuses_wrong_file_or_receipt_before_custody_write(
    transport, pg, capsys, retained_15997, tmp_path, fault,
):
    _, seen, target = transport
    pdf, acquisition = retained_15997
    if fault == "missing_input":
        pdf = tmp_path / "missing.pdf"
    elif fault == "wrong_edition":
        pdf = pdf.with_name("16252.pdf")
    elif fault == "changed_bytes":
        original = pdf.read_bytes()
        pdf = tmp_path / "same-size-change.pdf"
        pdf.write_bytes(original[:100] + bytes([original[100] ^ 1]) + original[101:])
    else:
        data = json.loads(acquisition.read_text())
        data[1]["exact_response_url"] = False
        acquisition = tmp_path / "changed.json"
        acquisition.write_text(json.dumps(data))
    before = _snapshot(pg)
    with pytest.raises(ValueError, match="(Both reviewed|do(?:es)? not match)"):
        _invoke(capsys, retained=(pdf, acquisition))
    assert seen == [] and target.puts == target.reads == [] and _snapshot(pg) == before


@pytest.mark.parametrize("fault", ["locator", "source_authority", "historical_record", "fake_http_status"])
def test_retained_15997_refuses_conflicting_old_evidence_atomically(
    transport, pg, capsys, retained_15997, fault,
):
    _invoke(capsys, retained=retained_15997)
    edition = history.RETAINED_15997
    with Session(pg) as session, session.begin():
        doc = session.scalars(select(SourceDocument).where(SourceDocument.url == edition.url)).one()
        if fault == "fake_http_status":
            doc.http_status = 200
        elif fault == "historical_record":
            doc.meta = {**doc.meta, "reviewed_historical_acquisition": {"url": edition.url}}
        else:
            row = session.scalars(select(Extraction).where(Extraction.source_document_id == doc.id)).one()
            if fault == "locator":
                row.page_number -= 1
            else:
                modified = deepcopy(row.extracted_json)
                modified["response_receipt"]["parser_version"] = history.PARSER
                row.extracted_json = modified
    before = _snapshot(pg)
    with pytest.raises(ValueError, match="Stored fiscal history (receipt|custody origin) disagrees"):
        _invoke(capsys, retained=retained_15997)
    assert _snapshot(pg) == before


def test_retained_15997_rechecks_configured_receipt_before_financial_commit(
    transport, pg, capsys, retained_15997,
):
    _, _, target = transport
    before = _snapshot(pg)
    target.fail_on_second_read = history.RETAINED_15997.sha256
    with pytest.raises(ValueError, match="Stored fiscal history receipt disagrees"):
        _invoke(capsys, retained=retained_15997)
    assert _snapshot(pg) == before


@pytest.fixture
def additional_retained(retained_15997):
    receipt = os.environ.get("FISCAL_HISTORY_16252_16327_ACQUISITION")
    if receipt is None:
        pytest.skip("Set FISCAL_HISTORY_16252_16327_ACQUISITION to the exact reviewed transport record")
    root = retained_15997[0].parent
    return {number: (root / f"{number}.pdf", Path(receipt)) for number in ("16252", "16327")}


def test_all_three_enrolled_cob_originals_preserve_historical_scope_and_canonical_replay(
    transport, pg, monkeypatch, capsys, retained_15997, additional_retained,
):
    state, seen, target = transport
    enrolled = {
        "16252": history.BUDGETS["FY 2024/25"],
        "16327": history.BUDGETS["FY 2025/26"],
    }
    state["blocked_new"] = {edition.url for edition in enrolled.values()}
    before = _snapshot(pg)
    with pytest.raises(PdfDownloadIncomplete):
        _invoke(capsys, apply=False, retained=retained_15997)
    assert seen == [CABRI, enrolled["16252"].url]
    seen.clear()
    preview = _invoke(capsys, apply=False, retained=retained_15997, additional=additional_retained)
    assert seen == [CABRI, history.TREASURY_EDITION.url]
    assert len(preview["sources"]) == 5 and sum(len(part["observations"]) for part in preview["sources"]) == 7
    assert target.puts == target.reads == [] and _snapshot(pg) == before
    parsed = {source["url"]: source for source in preview["sources"]}
    assert parsed[enrolled["16252"].url]["observations"][0]["value"] == "4491250000000"
    assert parsed[enrolled["16327"].url]["observations"][0]["value"] == "4690569079605"
    approved = json.loads(additional_retained["16252"][1].read_text())
    for number, edition in enrolled.items():
        selected = parsed[edition.url]
        original = next(row for row in approved if row["id"] == number)
        assert selected["url"] == original["url"] and selected["sha256"] == original["observed_sha256"]
        assert selected["http_status"] is None and selected["acquisition_kind"] == "local_cached_bytes"
        assert selected["observations"][0]["checks"]["transport"] is False
        assert selected["observations"][0]["locator"]["page"] == original["physical_page"] == edition.page
        assert selected["historical_acquisition"]["completed_at"] == original["request_ended_utc"]
        assert selected["historical_acquisition"]["started_at"] == original["request_started_utc"]
        assert selected["historical_acquisition"]["status"] == original["status"] == 200

    applied = _invoke(capsys, retained=retained_15997, additional=additional_retained)
    assert len(applied["registration"]) == 7
    after = _snapshot(pg)
    assert len(after[1]) == len(after[2]) == 5
    for edition in enrolled.values():
        doc = next(row for row in after[1] if row["url"] == edition.url)
        ext = next(row for row in after[2] if row["source_document_id"] == doc["id"])
        kept = ext["extracted_json"]["response_receipt"]
        assert kept["acquisition_kind"] == "local_cached_bytes"
        assert kept["status"] is kept["acquired_at"] is kept["content_type"] is doc["http_status"] is None
        assert doc["metadata"]["reviewed_historical_acquisition"] == parsed[edition.url]["historical_acquisition"]
        assert sha256(target.read(edition.sha256)).hexdigest() == edition.sha256

    assert all(entry["outcome"] == "already_qualified" for entry in _invoke(
        capsys, retained=retained_15997, additional=additional_retained,
    )["registration"])
    seen.clear()
    state["allow_canonical_first"] = True
    state["blocked_new"].clear()
    ordinary = _invoke(capsys, copy=False)
    assert seen == [entry.url for entry in history.EDITIONS]
    assert all(entry["outcome"] == "already_qualified" for entry in ordinary["registration"])
    assert _snapshot(pg) == after

    import main

    def owned_db():
        with Session(pg) as session:
            yield session

    main.clear_all_caches()
    monkeypatch.setitem(main.app.dependency_overrides, main.get_db, owned_db)
    with TestClient(main.app) as client:
        response = client.get("/api/v1/fiscal/summary")
        assert response.status_code == 200
        periods = {record["fiscal_year"]: record for record in response.json()["history"]}
        for year, edition in zip(("FY 2024/25", "FY 2025/26"), enrolled.values(), strict=True):
            proof = periods[year]["measure_qualifications"]["appropriated_budget"]
            assert proof["source"]["url"] == edition.url and proof["source"]["sha256"] == edition.sha256
            assert proof["source"]["page"] == f"{edition.table}, PDF p.{edition.page}"
        prior = periods["FY 2022/23"]["measure_qualifications"]["debt_service_cost"]
        assert prior["value_kes"] == PRELIMINARY_KES
        assert prior["vintage"] == "Preliminary" and prior["source"] == PRELIMINARY_SOURCE


@pytest.mark.parametrize("fault", ["wrong_edition", "changed_bytes", "changed_metadata", "missing_record"])
def test_any_unqualified_new_cob_file_refuses_whole_batch_before_fetch_or_durable_custody(
    transport, pg, capsys, retained_15997, additional_retained, tmp_path, fault,
):
    _, seen, target = transport
    pdf, record = additional_retained["16327"]
    if fault == "wrong_edition":
        pdf = additional_retained["16252"][0]
    elif fault == "changed_bytes":
        original = pdf.read_bytes()
        pdf = tmp_path / "changed-body.pdf"
        pdf.write_bytes(original[:100] + bytes([original[100] ^ 1]) + original[101:])
    elif fault == "changed_metadata":
        rows = json.loads(record.read_text())
        next(row for row in rows if row["id"] == "16327")["physical_page"] = 48
        record = tmp_path / "unreviewed-transport.json"
        record.write_text(json.dumps(rows))
    else:
        record = tmp_path / "missing.json"
    before = _snapshot(pg)
    with pytest.raises(ValueError, match="(Both reviewed|do(?:es)? not match)"):
        _invoke(capsys, retained=retained_15997, additional={**additional_retained, "16327": (pdf, record)})
    assert seen == [] and target.puts == target.reads == [] and _snapshot(pg) == before


@pytest.mark.parametrize(("field", "value"), [
    ("exact_response_url", False), ("physical_page", 48), ("companion_pages", []),
    ("request_ended_utc", "2026-12-12T18:11:26.639433"), ("status", 206),
    ("media", "text/html"), ("expected_bytes", 1), ("observed_sha256", "0" * 64),
])
def test_cob_transport_binding_checks_recorded_origin_and_locator_even_after_checksum(field, value, additional_retained):
    copy = next(copy for copy in history.REVIEWED_COB_COPIES if copy.number == "16327")
    original = additional_retained["16327"][1].read_bytes()
    assert history._reviewed_transport_matches(copy, original)
    rows = json.loads(original)
    next(row for row in rows if row["id"] == copy.number)[field] = value
    edited = json.dumps(rows).encode()
    assert not history._reviewed_transport_matches(replace(copy, acquisition_sha256=sha256(edited).hexdigest()), edited)


def test_late_missing_new_cob_custody_rolls_back_complete_history_registration(
    transport, pg, capsys, retained_15997, additional_retained,
):
    _, _, target = transport
    before = _snapshot(pg)
    target.fail_on_second_read = history.BUDGETS["FY 2025/26"].sha256
    with pytest.raises(ValueError, match="Stored fiscal history receipt disagrees"):
        _invoke(capsys, retained=retained_15997, additional=additional_retained)
    assert _snapshot(pg) == before
