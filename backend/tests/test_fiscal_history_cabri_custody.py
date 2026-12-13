"""Qualification of the single reviewed CABRI delivery path and its custody."""
from copy import deepcopy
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
    state = {"allow_canonical_first": False, "bad_copy": False}
    seen = []
    target = StoreSpy(tmp_path / "configured")
    settings = SeedingSettings(_env_file=None, max_retries=1)

    def serve(request):
        url = str(request.url)
        seen.append(url)
        if url == FIRST.url and not state["allow_canonical_first"]:
            raise httpx.ConnectTimeout("Owned fixture emulates failed official connection", request=request)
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


def _invoke(capsys, *, copy=True, apply=True):
    args = ["--configured-receipt-store"]
    if copy:
        args.append("--reviewed-cabri-copy")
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
