"""Exercise the normal economic domain and mounted reader with a future KNBS edition."""

from argparse import Namespace
from datetime import date, datetime
from decimal import Decimal
from hashlib import sha256
import json
from types import SimpleNamespace

from fastapi.testclient import TestClient
import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from models import Base, Country, EconomicIndicator, Extraction, IngestionJob, SourceDocument
from seeding import cli
from seeding import knbs_monthly_inflation as monthly
from seeding.config import SeedingSettings
from seeding.domains import economic_indicators as domain
from seeding.domains.economic_indicators import cbk_inflation, fetcher, writer
from seeding.types import DomainRunContext
from services.figure_qualification import qualify_rows
from services.receipt_store import LocalReceiptStore
from tests.acceptance_owned_pg import owned_schema
from tests.test_knbs_monthly_inflation_sources import PDF, POST, _card, _client, _page, _post, december
from tests.test_monthly_inflation_admission import CBK_WIDGET_URL, WIDGET


class ObservedStore(LocalReceiptStore):
    storage_scope = "owned-test"

    def __init__(self, root):
        super().__init__(root)
        self.writes = []
        self.reads = []
        self.fail_after_first_read = False

    def put(self, body):
        self.writes.append(sha256(body).hexdigest())
        return super().put(body)

    def read(self, digest):
        self.reads.append(digest)
        if self.fail_after_first_read and self.reads.count(digest) > 1:
            raise OSError("Owned custody unavailable before SQL readback")
        return super().read(digest)


def _cbk_body(december_rate):
    # Use the reviewed historical fixture, with a controlled two-month extension.
    widget = json.loads(WIDGET)
    for label, twelve_month in (("November", "7.63"), ("December", december_rate)):
        widget["data"].append(["2026", label, "5.30", twelve_month])
    widget["recordsTotal"] = widget["recordsFiltered"] = len(widget["data"])
    return json.dumps(widget).encode()


@pytest.fixture
def native(monkeypatch, tmp_path, december):
    pdf_body, pages = december
    requested = []
    state = {"pdf": pdf_body, "availability": 200, "cbk_rate": None, "fixture": [], "catalogue_month": "December 2026"}

    class SourceClock(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2027, 1, 2, 15, tzinfo=tz)

    monkeypatch.setattr(monthly, "datetime", SourceClock)
    store = ObservedStore(tmp_path / "configured")
    cbk_store = LocalReceiptStore(tmp_path / "cbk")
    monkeypatch.setattr(writer, "configured_receipt_store", lambda _: store)

    def publisher(request):
        url = str(request.url)
        requested.append(url)
        if url == monthly.CATALOGUE_URL:
            if state["availability"] != 200:
                return httpx.Response(state["availability"])
            post = POST if state["catalogue_month"] == "December 2026" else monthly.canonical_post(
                date(2026, 11, 1),
            )
            body = _page(url, _card(state["catalogue_month"], post))
        elif url == POST:
            body = _post(PDF)
        elif url == PDF:
            return httpx.Response(200, headers={"content-type": "application/pdf"}, content=state["pdf"])
        else:
            raise AssertionError(f"Unexpected publisher request: {url}")
        return httpx.Response(200, headers={"content-type": "text/html"}, content=body)

    monkeypatch.setattr(domain, "create_http_client", lambda _: _client(tmp_path, publisher, store=store))
    monkeypatch.setattr(fetcher, "load_json_resource", lambda **_: state["fixture"])

    actual_cbk_adapter = cbk_inflation.fetch_cbk_inflation

    def cbk(_):
        if state["cbk_rate"] is None:
            return cbk_inflation.CbkInflationResult()
        body = WIDGET if state["cbk_rate"] == "historical" else _cbk_body(state["cbk_rate"])
        response = httpx.Response(200, content=body,
                                  headers={"content-type": "application/json"},
                                  request=httpx.Request("POST", CBK_WIDGET_URL))
        monkeypatch.setattr(cbk_inflation, "fetch_inflation_response", lambda: response)
        return actual_cbk_adapter(SimpleNamespace(receipt_store=cbk_store))

    monkeypatch.setattr(cbk_inflation, "fetch_cbk_inflation", cbk)
    settings = SeedingSettings(http_cache_enabled=False, enrich_with_worldbank=False)
    with owned_schema() as (engine, _):
        Base.metadata.create_all(engine)
        with Session(engine) as session, session.begin():
            session.add(Country(iso_code="KEN", name="Kenya", currency="KES", timezone="Africa/Nairobi", default_locale="en_KE"))
        yield engine, settings, state, store, requested, pages


def _run(native, *, dry=False):
    engine, settings, *_ = native
    with Session(engine) as session:
        result = domain.run(session, settings, DomainRunContext(since=None, dry_run=dry))
        if not dry:
            session.commit()
        return result


def _snapshot(engine):
    with Session(engine) as session:
        return [session.execute(select(model.__table__).order_by(model.id)).mappings().all()
                for model in (EconomicIndicator, SourceDocument, Extraction)]


def _december_data(engine):
    with Session(engine) as session:
        rows = session.scalars(select(EconomicIndicator).where(
            EconomicIndicator.indicator_date == datetime(2026, 12, 31),
        )).all()
        proof = qualify_rows(session, "economic_indicators", rows)
        return {row.indicator_type: (row.value, proof[row.id][row.indicator_type]) for row in rows}


def _mounted_data(engine, monkeypatch):
    import main

    def owned_db():
        with Session(engine) as session:
            yield session

    monkeypatch.setitem(main.app.dependency_overrides, main.get_db, owned_db)
    client = TestClient(main.app)
    try:
        observations = {}
        for measure in monthly.MEASURES:
            response = client.get("/api/v1/economic/indicators", params={"indicator_type": measure})
            assert response.status_code == 200, response.text
            observations[measure] = response.json()[0]
        budget = client.get("/api/v1/budget/enhanced")
        assert budget.status_code == 200, budget.text
        return observations, budget.json()["economic_context"]
    finally:
        client.close()


@pytest.mark.parametrize("first,cbk_rate", [("KNBS", "7.52"), ("KNBS", "7.50"), ("CBK", "7.52")])
def test_regular_month_admits_three_distinct_measures_and_keeps_first_verified_yoy(native, monkeypatch, first, cbk_rate):
    engine, _, state, store, requested, _ = native
    publisher_pdf = state["pdf"]
    digest = sha256(publisher_pdf).hexdigest()
    if first == "CBK":
        state.update(availability=503, cbk_rate=cbk_rate)
        cbk_only = _run(native)
        assert not cbk_only.errors
        prior = _december_data(engine)[monthly.YOY_TYPE]
        assert prior[0] == Decimal(cbk_rate) and prior[1]["publisher"] == cbk_inflation.PUBLISHER
        state["availability"] = 200
    else:
        # Prior CBK has no December row, but its ordinary source is available.
        state["cbk_rate"] = "historical"
        initial = _run(native)
        assert not initial.errors
        state["cbk_rate"] = cbk_rate
    checked = _run(native)
    assert not checked.errors
    stored = _december_data(engine)
    value = Decimal(cbk_rate) if first == "CBK" else Decimal("7.5")
    assert {kind: entry[0] for kind, entry in stored.items()} == {
        monthly.YOY_TYPE: value, monthly.MOM_TYPE: Decimal("0.5"), monthly.INDEX_TYPE: Decimal("159.09"),
    }
    if first == "CBK":
        assert stored[monthly.YOY_TYPE] == prior
    expected_native = set(monthly.MEASURES) - ({monthly.YOY_TYPE} if first == "CBK" else set())
    assert all(stored[kind][1]["status"] == "verified" and stored[kind][1]["digest"] == digest
               and stored[kind][1]["source_url"] == PDF for kind in expected_native)
    assert len({stored[kind][1]["receipt_id"] for kind in expected_native}) == 1
    assert store.writes == [digest] and set(store.reads) == {digest}
    assert requested[-3:] == [monthly.CATALOGUE_URL, POST, PDF]

    before = _snapshot(engine)
    replay = _run(native)
    assert replay.items_created == replay.items_updated == 0 and not replay.errors
    assert _snapshot(engine) == before and store.writes == [digest]

    observations, context = _mounted_data(engine, monkeypatch)
    for kind, row in observations.items():
        assert row["value"] == float(stored[kind][0]) and row["indicator_date"] == "2026-12-31T00:00:00"
        assert row["qualifications"][kind]["digest"] == stored[kind][1]["digest"]
    assert context["inflation_pct"] == float(value)
    assert context["qualifications"]["inflation"][monthly.YOY_TYPE]["digest"] == stored[monthly.YOY_TYPE][1]["digest"]


def test_source_outage_legacy_catalogue_and_conflicting_same_month_preserve_accepted_rows(native):
    engine, _, state, store, requested, _ = native
    state["cbk_rate"] = "7.52"
    first = _run(native)
    assert first.items_created > 3 and not first.errors
    before = _snapshot(engine)
    writes = store.writes[:]

    for availability, catalogue in ((503, "December 2026"), (200, "November 2026")):
        requested.clear()
        state.update(availability=availability, catalogue_month=catalogue)
        result = _run(native)
        assert result.items_created == result.items_updated == 0 and not result.errors
        assert requested == [monthly.CATALOGUE_URL]

    state.update(availability=200, catalogue_month="December 2026")
    state["pdf"] = state["pdf"].replace(b"controlled", b"competing ")
    assert "conflicts with an accepted observation" in " ".join(_run(native).errors)
    assert _snapshot(engine) == before and store.writes == writes

    state["pdf"] = b"<html>Unexpected publisher replacement</html>"
    assert not _run(native).errors
    assert _snapshot(engine) == before and store.writes == writes


def test_failed_final_custody_and_dry_run_leave_no_partial_knbs_observations(native):
    engine, _, state, store, _, _ = native
    state["cbk_rate"] = "7.52"
    dry = _run(native, dry=True)
    assert dry.items_created > 3 and not dry.errors
    assert _snapshot(engine) == [[], [], []] and store.writes == []

    store.fail_after_first_read = True
    failed = _run(native)
    assert any("failed retained evidence readback" in error for error in failed.errors)
    assert not any(document["publisher"] == monthly.KNBS_PUBLISHER for document in _snapshot(engine)[1])
    assert set(_december_data(engine)) == {monthly.YOY_TYPE}
    assert store.writes == [sha256(state["pdf"]).hexdigest()]


def test_flattened_fixture_cannot_substitute_a_direct_knbs_release(native):
    engine, _, state, store, _, _ = native
    state.update(availability=503, cbk_rate="historical")
    state["fixture"] = [{
        "date": "2026-12-31", "value": "0.5", "unit": "percent",
        "indicator_type": monthly.MOM_TYPE, "knbs_monthly_edition": monthly.DATASET,
        "publisher": monthly.KNBS_PUBLISHER, "source_url": PDF, "reference_month": "2026-12",
    }]
    result = _run(native)
    assert any("one publisher cell is required" in error for error in result.errors)
    assert _december_data(engine) == {} and store.writes == []


def test_remote_database_requires_durable_custody_before_any_write(native, monkeypatch):
    engine, _, state, store, _, _ = native
    state["cbk_rate"] = "historical"
    before = _snapshot(engine)
    # SQLAlchemy's pool is already bound to the owned loopback cluster. Only
    # the settings-visible host changes to exercise the remote-target gate.
    monkeypatch.setattr(engine, "url", engine.url.set(host="data.invalid"))
    result = _run(native)
    assert any("remote database requires configured durable" in error for error in result.errors)
    assert _december_data(engine) == {} and store.writes == []
    assert all(row["indicator_type"] == monthly.YOY_TYPE for row in _snapshot(engine)[0])
    assert before == [[], [], []]


def test_cli_dry_run_rolls_back_direct_knbs_and_preserves_configured_custody(native, monkeypatch):
    engine, settings, state, store, _, _ = native
    state["cbk_rate"] = "historical"
    monkeypatch.setattr(cli, "SessionLocal", sessionmaker(bind=engine))
    args = Namespace(domain=["economic_indicators"], all=False, since=None, dry_run=True)
    assert cli.run_seed_command(args, settings) == 0
    assert _snapshot(engine) == [[], [], []] and store.writes == []
    with Session(engine) as session:
        job = session.scalars(select(IngestionJob)).one()
        assert job.domain == "economic_indicators" and job.dry_run and not job.errors


def test_same_month_cbk_material_change_does_not_overwrite_direct_knbs(native):
    engine, _, state, store, _, _ = native
    state["cbk_rate"] = "7.52"
    assert not _run(native).errors
    before, writes = _snapshot(engine), store.writes[:]
    state["cbk_rate"] = "7.55"
    conflict = _run(native)
    assert any("conflicts with the stored month" in error for error in conflict.errors)
    assert _snapshot(engine) == before and store.writes == writes


def test_partial_preexisting_knbs_bindings_cannot_authorize_a_repair(native):
    engine, _, state, store, _, _ = native
    state["cbk_rate"] = "7.52"
    assert not _run(native).errors
    with Session(engine) as session, session.begin():
        mom = session.scalars(select(EconomicIndicator).where(
            EconomicIndicator.indicator_type == monthly.MOM_TYPE,
        )).one()
        session.delete(mom)
    before, writes = _snapshot(engine), store.writes[:]
    assert any("partial or has multiple retained bindings" in error for error in _run(native).errors)
    assert _snapshot(engine) == before and store.writes == writes


def test_first_month_dual_publisher_conflict_keeps_previous_observation_until_resolved(native):
    engine, _, state, store, _, _ = native
    state.update(availability=503, cbk_rate="historical")
    assert not _run(native).errors
    prior = _snapshot(engine)[0]

    state.update(availability=200, cbk_rate="7.55")
    initial = _run(native)
    assert initial.errors == ["Refused KNBS monthly CPI: Qualified KNBS and CBK rates disagree for 2026-12"]
    assert _december_data(engine) == {}, "A newly disputed month must not replace the prior public period"
    assert store.writes == store.reads == []
    after = _snapshot(engine)
    assert [row for row in after[0] if row["indicator_date"] <= datetime(2026, 10, 31)] == prior
    assert [row["value"] for row in after[0] if row["indicator_date"] == datetime(2026, 11, 30)] == [Decimal("7.63")]
    assert not any(row["publisher"] == monthly.KNBS_PUBLISHER for row in after[1])

    replay = _run(native)
    assert replay.errors == initial.errors and replay.items_created == replay.items_updated == 0
    assert _snapshot(engine) == after and store.writes == []

    state["cbk_rate"] = "7.52"
    recovery = _run(native)
    assert not recovery.errors and recovery.items_created == 3
    recovered = _snapshot(engine)
    writes = [sha256(state["pdf"]).hexdigest()]
    assert store.writes == writes and len(_december_data(engine)) == 3
    final = _run(native)
    assert not final.errors and final.items_created == final.items_updated == 0
    assert _snapshot(engine) == recovered and store.writes == writes


def test_unqualified_cbk_cell_does_not_veto_the_genuine_knbs_report(native, monkeypatch):
    engine, _, state, store, _, _ = native
    state["cbk_rate"] = "7.52"
    fetch_cbk = fetcher._fetch_cbk

    def altered_cbk(client):
        rows, status, errors = fetch_cbk(client)
        return [
            {**row, "value": "7.55"} if row["reference_month"] == "2026-12" else row
            for row in rows
        ], status, errors

    monkeypatch.setattr(fetcher, "_fetch_cbk", altered_cbk)
    result = _run(native)
    assert any("publisher cell failed qualification" in error for error in result.errors)
    assert set(_december_data(engine)) == set(monthly.MEASURES)
    assert _december_data(engine)[monthly.YOY_TYPE][1]["publisher"] == monthly.KNBS_PUBLISHER
    assert store.writes == [sha256(state["pdf"]).hexdigest()]


def test_unqualified_knbs_body_does_not_veto_the_genuine_cbk_month(native):
    engine, _, state, store, _, _ = native
    state.update(cbk_rate="7.55", pdf=b"<html>No release from the publisher</html>")
    result = _run(native)
    assert not result.errors
    accepted = _december_data(engine)
    assert set(accepted) == {monthly.YOY_TYPE}
    assert accepted[monthly.YOY_TYPE][0] == Decimal("7.55")
    assert accepted[monthly.YOY_TYPE][1]["publisher"] == cbk_inflation.PUBLISHER and store.writes == []
