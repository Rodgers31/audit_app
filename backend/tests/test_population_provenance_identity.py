"""#403: selected population and citation must identify the same observation."""
import asyncio
import json
import os
import uuid
from datetime import datetime
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from cache.redis_cache import invalidate_cache
from models import Base, Country, Entity, Extraction, PopulationData, SourceDocument
from routers import data_provenance, economic
from seeding.domains.population import census_counties

WB_URL = "https://data.worldbank.org/indicator/SP.POP.TOTL?locations=KE"
WB_META = {"source": "World Bank Development Indicators (2019)",
           "dataset_id": "SP.POP.TOTL", "source_url": WB_URL}


@pytest.fixture(params=["sqlite", "postgresql"])
def population_db(request):
    if request.param == "sqlite":
        engine = create_engine("sqlite://", connect_args={"check_same_thread": False},
                               poolclass=StaticPool)
        schema = None
    else:
        raw = os.environ.get("POPULATION_TEST_POSTGRES_URL")
        if not raw:
            pytest.skip("Set POPULATION_TEST_POSTGRES_URL to disposable local PostgreSQL")
        url = make_url(raw)
        assert url.host in {"127.0.0.1", "localhost", "::1"} and not url.query
        schema = "population_403_" + uuid.uuid4().hex
        owner = create_engine(url)
        with owner.begin() as conn:
            conn.execute(text(f'CREATE SCHEMA "{schema}"'))
        engine = create_engine(url, connect_args={"options": f"-csearch_path={schema}"})
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        db.add(Country(id=1, iso_code="KEN", name="Kenya", currency="KES",
                       timezone="Africa/Nairobi", default_locale="en_KE"))
        db.add(Entity(id=1, country_id=1, type="COUNTY", canonical_name="Nairobi",
                      slug="nairobi"))
        db.commit()
        yield db
    engine.dispose()
    if schema:
        with owner.begin() as conn:
            conn.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        owner.dispose()


@pytest.fixture
def population_client(population_db):
    app = FastAPI()
    app.include_router(data_provenance.router)
    app.include_router(economic.router)
    app.dependency_overrides[data_provenance.get_db] = lambda: population_db
    app.dependency_overrides[economic.get_db] = lambda: population_db
    with TestClient(app) as client:
        yield client


def row(db, **kwargs):
    values = dict(year=2019, total_population=51_202_827, meta=WB_META,
                  confidence=1.0)
    values.update(kwargs)
    item = PopulationData(**values)
    db.add(item)
    db.commit()
    return item


def verify(client, **params):
    response = client.get("/api/v1/provenance/verify/population_data", params=params)
    assert response.status_code == 200
    body = response.json()
    assert body["verification_status"] != "error", body
    db = client.app.dependency_overrides[data_provenance.get_db]()
    direct = asyncio.run(data_provenance.verify_data_point(
        "population_data", params.get("entity_id"), params.get("year"), db
    ))
    assert direct.model_dump() == body
    return body


def test_captured_worldbank_observation_keeps_value_and_unverified_grade(population_db, population_client):
    captured = json.loads((Path(__file__).resolve().parents[2] /
        "docs/operations/2026-09-30-sourced-records/population-79-acceptance.json").read_text())["after"]
    item = row(population_db, id=79, meta=captured["metadata"],
               male_population=captured["male_population"],
               female_population=captured["female_population"])
    body = verify(population_client, year=2019)
    consumer = population_client.get("/api/v1/economic/population", params={"year": 2019}).json()[0]
    assert consumer["id"] == item.id
    assert body["value"] == f'{consumer["total_population"]:,} (year 2019)'
    assert body["verification_status"] == "unverified"
    assert body["reason"] == "no resolvable source document"
    assert body["source_document"] is None and body["source_url"] is None
    hint = body["provenance_chain"][0]
    assert hint["source"] == WB_META["source"]
    assert hint["dataset"] == "SP.POP.TOTL" and hint["url"] == WB_URL
    assert hint["year"] == item.year and hint["entity_id"] is None
    assert "page_ref" not in hint and "extraction_id" not in hint
    direct = asyncio.run(data_provenance.verify_data_point("population_data", None, 2019, population_db))
    assert direct.model_dump() == body


def document(db):
    doc = SourceDocument(country_id=1, publisher=census_counties.PUBLISHER,
        title=census_counties.CENSUS_TITLE, url=census_counties.CENSUS_VOLUME_I_URL,
        fetch_date=datetime(2026, 9, 30), doc_type="REPORT", md5="a" * 32)
    db.add(doc)
    db.flush()
    extraction = Extraction(source_document_id=doc.id, page_number=17,
        extracted_json={"table": "2.2"}, extractor="knbs_census_population")
    db.add(extraction)
    db.flush()
    return doc, extraction


def test_latest_national_population_does_not_borrow_the_county_census_label(population_db, population_client):
    doc, extraction = document(population_db)
    row(population_db, entity_id=1, total_population=4_397_073,
        source_document_id=doc.id, extraction_id=extraction.id, source_page=17)
    row(population_db, year=2025, total_population=57_532_493,
        meta={**WB_META, "source": "World Bank Development Indicators (2025)"})
    invalidate_cache("economic:population_latest*")

    response = population_client.get("/api/v1/economic/population/latest")

    assert response.status_code == 200
    assert response.json()["population"] == 57_532_493
    assert response.json()["year"] == 2025
    assert response.json()["source"] is None


@pytest.mark.parametrize("total", [4_397_073, 0])
def test_county_document_and_exact_locator_including_sourced_zero(population_db, population_client, total):
    doc, extraction = document(population_db)
    item = row(population_db, entity_id=1, total_population=total,
        source_document_id=doc.id, extraction_id=extraction.id, source_page=17,
        page_ref="p. 17", source_hash="b" * 64,
        meta={"census_year": 2019, "table": "2.2", "source_url": doc.url})
    body = verify(population_client, year=2019, entity_id=1)
    assert body["value"] == f"{total:,} (year 2019)"
    assert body["source_document"] == doc.title and body["source_url"] == doc.url
    assert body["verification_status"] == "publishable"
    assert "not been fetched or validated" in body["reason"]
    hint = body["provenance_chain"][0]
    assert hint["source"] == doc.publisher and hint["dataset"] == doc.title
    assert hint["url"] == doc.url and hint["page_ref"] == "p. 17"
    assert hint["source_page"] == 17 and hint["source_hash"] == "b" * 64
    assert hint["extraction_id"] == extraction.id and hint["record_id"] == item.id


@pytest.mark.parametrize("metadata", [None, {}, [], "bad", True, 42,
    {"source": "World Bank"}, {"source": ["World Bank"], "source_url": WB_URL},
    {**WB_META, "dataset_id": "SP.POP.TOTL.MA.IN"},
    {**WB_META, "source_url": "https://example.test/population"},
    {**WB_META, "source": "KNBS Census 2019"},
    {**WB_META, "source": "World Bank Development Indicators (2020)"},
    {**WB_META, "source_url": "https://api.worldbank.org/v2/country/KEN/indicator/SP.POP.TOTL?format=json&date=2020"},
    {**WB_META, "census_year": 2019}])
def test_absent_conflicting_or_malformed_metadata_has_no_guessed_hint(population_db, population_client, metadata):
    row(population_db, meta=metadata)
    body = verify(population_client, year=2019)
    assert body["value"] == "51,202,827 (year 2019)"
    assert body["verification_status"] == "unverified"
    assert body["provenance_chain"] == []
    assert body["reason"]


def test_document_and_worldbank_metadata_conflict_is_explicit(population_db, population_client):
    doc, extraction = document(population_db)
    row(population_db, source_document_id=doc.id, extraction_id=extraction.id)
    body = verify(population_client, year=2019)
    assert body["verification_status"] == "unverified"
    assert body["provenance_chain"] == [] and body["source_url"] is None
    assert "conflicting population source identity" in body["reason"]


def test_year_entity_and_metadata_cannot_borrow_another_observation(population_db, population_client):
    row(population_db)
    row(population_db, year=2020, total_population=0,
        meta={**WB_META, "source": "World Bank Development Indicators (2020)"})
    row(population_db, entity_id=1, total_population=123, meta=WB_META)
    current = verify(population_client)
    assert current["value"] == "0 (year 2020)"
    assert current["provenance_chain"][0]["year"] == 2020
    older = verify(population_client, year=2019)
    assert older["provenance_chain"][0]["year"] == 2019
    county = verify(population_client, year=2019, entity_id=1)
    assert county["value"] == "123 (year 2019)"
    assert county["provenance_chain"] == []  # KEN national indicator cannot cite a county.
    for params in ({"year": 2018}, {"entity_id": 999}, {"year": 0}):
        missing = verify(population_client, **params)
        assert missing["value"] is None and missing["provenance_chain"] == []
        assert missing["reason"]


@pytest.mark.parametrize("metadata", [None, {}])
def test_document_identity_does_not_require_a_metadata_label(population_db, population_client, metadata):
    doc, _ = document(population_db)
    row(population_db, entity_id=1, meta=metadata, source_document_id=doc.id)
    body = verify(population_client, entity_id=1)
    assert body["source_document"] == doc.title
    assert body["provenance_chain"][0]["dataset"] == doc.title
    assert body["verification_status"] == "publishable"


@pytest.mark.parametrize("metadata", [[], "garbage", True,
    {"source_url": ["https://www.knbs.or.ke"]},
    {"census_year": True}, {"census_year": 2020},
    {"source": "World Bank Development Indicators (2019)"},
    {"source": "National Treasury"}, {"source": ""}, {"source": " "},
    {"dataset_id": "NY.GDP.MKTP.CN"}, {"dataset_id": "SP.POP.TOTL.MA.IN"},
    {"dataset_id": ""}, {"dataset_id": "knbs_census_2020"}])
def test_document_does_not_hide_conflicting_or_malformed_metadata(population_db, population_client, metadata):
    doc, _ = document(population_db)
    row(population_db, entity_id=1, meta=metadata, source_document_id=doc.id)
    body = verify(population_client, entity_id=1)
    assert body["verification_status"] == "unverified"
    assert body["provenance_chain"] == [] and body["source_url"] is None
    assert body["reason"]


def test_document_preserves_consistent_explicit_census_identity(population_db, population_client):
    doc, _ = document(population_db)
    row(population_db, entity_id=1, meta={
        "source": "KNBS Census 2019", "dataset_id": "knbs_census_2019",
        "census_year": 2019,
    }, source_document_id=doc.id)
    body = verify(population_client, entity_id=1)
    assert body["source_document"] == doc.title
    assert body["provenance_chain"][0]["dataset"] == doc.title
    assert body["verification_status"] == "publishable"


def test_unknown_but_matching_document_publisher_is_not_a_conflict(population_db, population_client):
    doc, _ = document(population_db)
    doc.publisher = "National Treasury"
    row(population_db, entity_id=1, meta={"source": " National Treasury "},
        source_document_id=doc.id)
    body = verify(population_client, entity_id=1)
    assert body["verification_status"] == "publishable"
    assert body["publisher"] == "National Treasury"


def test_population_does_not_borrow_a_document_declared_for_gdp(population_db, population_client):
    from seeding.domains.national_gdp import _ensure_gdp_source_document
    doc = _ensure_gdp_source_document(population_db)
    row(population_db, meta=WB_META, source_document_id=doc.id)
    body = verify(population_client, year=2019)
    assert body["verification_status"] == "unverified"
    assert body["provenance_chain"] == [] and body["source_url"] is None
    assert body["reason"] == "conflicting population source identity"


@pytest.mark.parametrize("indicator,expected", [("NY.GDP.MKTP.CN", "unverified"),
                                               ("SP.POP.TOTL", "publishable")])
def test_document_indicator_url_is_part_of_population_identity(population_db, population_client, indicator, expected):
    doc, _ = document(population_db)
    doc.publisher = "World Bank"
    doc.title = "World Bank indicator " + indicator
    doc.url = "https://api.worldbank.org/v2/country/KEN/indicator/" + indicator
    doc.meta = None
    row(population_db, meta={"source": "World Bank", "dataset_id": "SP.POP.TOTL"},
        source_document_id=doc.id)
    body = verify(population_client, year=2019)
    assert body["verification_status"] == expected
    assert bool(body["provenance_chain"]) == (expected == "publishable")


@pytest.mark.parametrize("field,value", [("url", None), ("url", "javascript:alert(1)"),
    ("publisher", ""), ("title", "")])
def test_missing_document_identity_cannot_be_publishable(population_db, population_client, field, value):
    doc, _ = document(population_db)
    setattr(doc, field, value)
    row(population_db, entity_id=1, meta={}, source_document_id=doc.id)
    body = verify(population_client, entity_id=1)
    assert body["verification_status"] == "unverified"
    assert body["provenance_chain"] == [] and body["source_url"] is None


def test_extraction_from_another_document_cannot_be_attached(population_db, population_client):
    doc, _ = document(population_db)
    _, extraction = document(population_db)
    row(population_db, entity_id=1, meta={}, source_document_id=doc.id,
        extraction_id=extraction.id, source_page=17)
    body = verify(population_client, entity_id=1)
    assert body["verification_status"] == "unverified"
    assert body["provenance_chain"] == [] and body["source_url"] is None
    assert "conflicting population extraction identity" in body["reason"]


@pytest.mark.parametrize("field,value", [("source_page", 17), ("page_ref", "p.17"),
    ("extraction_id", None), ("source_hash", "b" * 64)])
def test_json_hint_does_not_reuse_stale_document_locators(population_db, population_client, field, value):
    if field == "extraction_id":
        _, extraction = document(population_db)
        value = extraction.id
    row(population_db, **{field: value})
    body = verify(population_client)
    assert body["verification_status"] == "unverified"
    assert body["provenance_chain"] == []


def test_publisher_json_api_url_is_a_hint_not_a_document(population_db, population_client):
    url = "https://api.worldbank.org/v2/country/KEN/indicator/SP.POP.TOTL?format=json&date=2019"
    row(population_db, meta={**WB_META, "source_url": url})
    body = verify(population_client, year=2019)
    assert body["provenance_chain"][0]["url"] == url
    assert body["source_document"] is None and body["source_url"] is None
    assert body["verification_status"] == "unverified"


def test_extraction_page_conflict_does_not_claim_a_locator(population_db, population_client):
    doc, extraction = document(population_db)
    row(population_db, entity_id=1, meta={}, source_document_id=doc.id,
        extraction_id=extraction.id, source_page=18)
    body = verify(population_client, entity_id=1)
    assert body["verification_status"] == "unverified"
    assert body["provenance_chain"] == [] and body["source_url"] is None
    assert "conflicting population extraction identity" in body["reason"]


def test_registered_application_keeps_population_response_contract(population_db, monkeypatch):
    from main import app

    row(population_db)
    monkeypatch.setitem(app.dependency_overrides, data_provenance.get_db, lambda: population_db)
    # No lifespan context: this probe only executes the registered route and
    # middleware, never the application's bootstrap/startup jobs.
    response = TestClient(app).get("/api/v1/provenance/verify/population_data?year=2019")
    assert response.status_code == 200
    body = response.json()
    assert body["value"] == "51,202,827 (year 2019)"
    assert body["verification_status"] == "unverified"
    assert body["provenance_chain"][0]["url"] == WB_URL


def test_worldbank_document_cannot_hide_a_knbs_source_label(population_db, population_client):
    doc, _ = document(population_db)
    doc.publisher = "World Bank"
    doc.title = "Population, total (SP.POP.TOTL)"
    doc.url = WB_URL
    row(population_db, source_document_id=doc.id,
        meta={"source": "KNBS Census 2019", "source_url": WB_URL})
    body = verify(population_client, year=2019)
    assert body["verification_status"] == "unverified"
    assert body["provenance_chain"] == [] and body["source_url"] is None
    assert "conflicting population source identity" in body["reason"]


@pytest.fixture
def retained_wdi(tmp_path):
    import httpx
    from seeding.domains.population.parser import PopulationRecord
    from seeding.domains.population.wdi import TOTAL_INDICATOR, WDI_BASE, parse_wdi_population
    from services.receipt_store import LocalReceiptStore
    from types import SimpleNamespace

    endpoints = {
        2024: ("format=json&date=2024", "d049d10749a9cfc72f7693f5cd2bbcb21b3bf357dc2a76ea23eeeb7030511f28"),
        2025: ("date=2025&format=json", "63559ef6e2852b34498ab15901a52e1326247cef3328d2027eec0db51afa0f21"),
    }
    receipt_store = LocalReceiptStore(tmp_path / "receipts")

    def records(year, *, proposed=None, release=None, country=None, missing_receipt=False):
        query, digest = endpoints.get(year, (f"date={year}&format=json", None))
        request = httpx.Request("GET", f"{WDI_BASE}/{TOTAL_INDICATOR}?{query}")
        if proposed is None:
            raw = (Path(__file__).parent / "fixtures" / "world-bank-population" / f"wdi-{year}.json").read_bytes()
            response = httpx.Response(200, content=raw, request=request, headers={"content-type": "application/json"})
        else:
            from .population_test_fixture import wdi_response
            response = wdi_response(request, {str(year): proposed}, release=release or "2026-11-11", country=country or "KEN")
        _, series = parse_wdi_population(
            response, SimpleNamespace(receipt_store=None if missing_receipt else receipt_store), TOTAL_INDICATOR,
        )
        evidence = series.evidence[year][0]
        if proposed is None:
            assert evidence["receipt"]["digest"] == digest
            assert receipt_store.read(digest) == raw
        return [PopulationRecord(level="national", entity_slug=None, entity_name="Kenya", year=year,
                                 total_population=int(series[year]), evidence={"total_population": evidence})]

    return records


@pytest.mark.parametrize("isolation", ["READ COMMITTED", "REPEATABLE READ", "SERIALIZABLE"])
@pytest.mark.parametrize("empty", [False, True], ids=["preloaded", "initially-empty"])
def test_wdi_compares_after_peer_commit(population_db, retained_wdi, isolation, empty):
    from sqlalchemy import select
    from seeding.domains.population.writer import persist_population_records as store
    from seeding.types import DomainRunContext
    from services.population import wdi_population_source

    engine = population_db.get_bind()
    if engine.dialect.name != "postgresql":
        pytest.skip("PostgreSQL snapshot isolation required")
    context = DomainRunContext(None, False)
    national = select(PopulationData).where(PopulationData.entity_id.is_(None))
    if not empty:
        assert store(population_db, retained_wdi(2025, proposed=57_000_000, release="2026-10-01"), context).created == 1
        population_db.commit()
    with Session(engine.execution_options(isolation_level=isolation)) as stale:
        held = stale.scalars(national).all()
        assert len(held) == int(not empty)
        with Session(engine) as peer, peer.begin():
            result = store(peer, retained_wdi(2025), context)
            assert (result.created, result.updated) == (int(empty), int(not empty))
        with Session(engine) as reader:
            accepted = reader.scalars(national).one().extraction_id
            receipts = reader.query(Extraction).count()
        donor = PopulationData(entity_id=1, year=2019, total_population=4_397_073)
        stale.add(donor)
        result = store(stale, retained_wdi(2025, proposed=57_100_000, release="2026-11-05"), context)
        expected = ("World Bank population response is stale" if isolation == "READ COMMITTED"
                    else "National population comparison requires PostgreSQL READ COMMITTED")
        assert result.errors == [expected] and not (result.created or result.updated)
        assert stale.connection().exec_driver_sql("SHOW transaction_isolation").scalar_one() == isolation.lower()
        if isolation != "READ COMMITTED":
            assert donor in stale.new
        stale.rollback()
    with Session(engine) as reader:
        accepted_row = reader.scalars(national).one()
        assert (accepted_row.total_population, accepted_row.extraction_id) == (57_532_493, accepted)
        assert wdi_population_source(reader, accepted_row)["release"] == "2026-11-11"
        assert reader.query(Extraction).count() == receipts
        assert reader.query(PopulationData).filter_by(entity_id=1).count() == 0


@pytest.mark.parametrize("damaged", ["source", "receipt"])
def test_wdi_checks_post_lock_source_and_receipt(population_db, retained_wdi, damaged):
    from sqlalchemy import select
    from seeding.domains.population.writer import persist_population_records as store
    from seeding.types import DomainRunContext
    from services.population import wdi_population_source

    db = population_db
    engine = db.get_bind()
    if engine.dialect.name != "postgresql":
        pytest.skip("Independent PostgreSQL sessions required")
    context = DomainRunContext(None, False)
    assert store(db, retained_wdi(2025), context).created == 1
    db.commit()
    held = db.scalar(select(PopulationData))
    source = held.source_document
    extraction = db.get(Extraction, held.extraction_id)
    assert wdi_population_source(db, held)
    with Session(engine) as peer, peer.begin():
        if damaged == "source":
            peer.get(SourceDocument, source.id).publisher = "Damaged source"
        else:
            peer.get(Extraction, extraction.id).extracted_json = {}
    attempt = store(db, retained_wdi(2025, proposed=57_500_000, release="2026-11-12"), context)
    assert attempt.errors == ["Stored national population receipt no longer matches its observation"]
    db.rollback()
    assert db.scalar(select(PopulationData)).total_population == 57_532_493
    assert db.query(Extraction).count() == 1


@pytest.mark.parametrize("borrow_connection", [False, True], ids=["session", "connection"])
@pytest.mark.parametrize("pending", [False, True], ids=["empty-donor", "pending-donor"])
def test_wdi_respects_sqlite_caller_rollback(tmp_path, retained_wdi, borrow_connection, pending):
    from contextlib import ExitStack
    from seeding.domains.population.writer import persist_population_records as store
    from seeding.types import DomainRunContext

    engine = create_engine(f"sqlite:///{tmp_path / 'population-donor.sqlite'}")
    Base.metadata.create_all(engine)
    with Session(engine) as setup, setup.begin():
        setup.add(Country(id=1, iso_code="KEN", name="Kenya", currency="KES",
                          timezone="Africa/Nairobi", default_locale="en_KE"))
    with ExitStack() as stack:
        if borrow_connection:
            connection = stack.enter_context(engine.connect())
            owner = stack.enter_context(connection.begin())
            db = stack.enter_context(Session(bind=connection, join_transaction_mode="create_savepoint"))
        else:
            db = stack.enter_context(Session(engine))
            owner = stack.enter_context(db.begin())
        if pending:
            db.add(Entity(id=1, country_id=1, type="COUNTY", canonical_name="Nairobi", slug="nairobi"))
        assert store(db, retained_wdi(2025), DomainRunContext(None, False)).created == 1
        if borrow_connection:
            db.commit()
        with Session(engine) as observer:
            assert observer.query(PopulationData).count() == observer.query(Extraction).count() == 0
            assert observer.query(Entity).count() == 0
        owner.rollback()
    with Session(engine) as observer:
        assert observer.query(PopulationData).count() == observer.query(Extraction).count() == 0
        assert observer.query(Entity).count() == 0
    engine.dispose()


def test_retained_originals_promote_reference_year_without_revising_the_older_year(
    population_db, population_client, retained_wdi,
):
    from seeding.domains.population.writer import persist_population_records
    from seeding.types import DomainRunContext
    from services.population import annual_budget_population

    ctx = DomainRunContext(None, False)
    legacy = row(population_db, year=2024, total_population=56_432_944,
                 meta={**WB_META, "source": "World Bank Development Indicators (2024)"})
    invalidate_cache("economic:population_latest*")
    assert population_client.get("/api/v1/economic/population/latest").json()["source"] is None
    assert annual_budget_population(population_db, "FY2023/24") == (None, None)

    first = persist_population_records(population_db, retained_wdi(2024), ctx)
    population_db.commit()
    assert (first.created, first.updated, first.revisions) == (0, 1, 0)
    original_extraction = legacy.extraction_id
    first_citation = annual_budget_population(population_db, "FY2023/24")[1]
    assert first_citation["year"] == 2024
    assert annual_budget_population(population_db, "FY2024/25") == (None, None)

    second = persist_population_records(population_db, retained_wdi(2025), ctx)
    population_db.commit()
    assert (second.created, second.new_years, second.revisions) == (1, 1, 0)
    assert legacy.extraction_id == original_extraction
    invalidate_cache("economic:population_latest*")
    invalidate_cache("economic:summary*")
    latest = population_client.get("/api/v1/economic/population/latest").json()
    assert (latest["population"], latest["year"], latest["source"]) == (57_532_493, 2025, "World Bank")
    proof = latest["source_evidence"]
    assert proof["sha256"] == "63559ef6e2852b34498ab15901a52e1326247cef3328d2027eec0db51afa0f21"
    assert (proof["dataset"], proof["locator"], proof["unit"], proof["release"]) == (
        "SP.POP.TOTL", "$[1][0].value", "persons", "2026-11-11",
    )
    summary_response = population_client.get("/api/v1/economic/summary")
    assert summary_response.status_code == 200, summary_response.text
    summary = summary_response.json()
    assert (summary["total_population"], summary["population_year"]) == (57_532_493, 2025)
    assert summary["population_source"] == proof
    series = population_client.get("/api/v1/economic/population", params={"year": 2025}).json()
    assert series[0]["source_evidence"] == proof
    assert annual_budget_population(population_db, "FY2024/25") == (57_532_493, {k: v for k, v in proof.items() if v is not None})
    assert annual_budget_population(population_db, "FY2025/26 9M") == (None, None)
    assert annual_budget_population(population_db, "FY2025/26") == (None, None)

    repeat = persist_population_records(population_db, retained_wdi(2025), ctx)
    assert (repeat.created, repeat.updated, repeat.skipped) == (0, 0, 1)
    assert population_db.query(Extraction).count() == 2


def test_national_only_population_selects_exact_year_and_preserves_ambiguity(
    population_db, population_client, retained_wdi,
):
    from copy import deepcopy
    from seeding.domains.population.writer import persist_population_records
    from seeding.types import DomainRunContext

    ctx = DomainRunContext(None, False)
    rows = retained_wdi(2025) + retained_wdi(2026, proposed=58_500_000)
    assert persist_population_records(population_db, rows, ctx).created == 2
    older = population_db.query(PopulationData).filter_by(year=2025).one()
    previous = dict(total_population=older.total_population, meta=deepcopy(older.meta),
                    source_document_id=older.source_document_id, extraction_id=older.extraction_id,
                    source_hash=older.source_hash)
    row(population_db, year=2025, entity_id=1, total_population=4_397_073, meta={})
    invalidate_cache("economic:population_latest*")
    assert population_client.get("/api/v1/economic/population/latest").json()["year"] == 2026

    endpoint = "/api/v1/economic/population"
    assert len(population_client.get(endpoint, params={"year": 2025}).json()) == 2
    params = {"national_only": True, "limit": 2}
    query = population_client.get(endpoint, params={**params, "year": 2025})
    assert query.status_code == 200
    [selected] = query.json()
    assert selected["entity_id"] is None and selected["total_population"] == 57_532_493
    assert selected["source_evidence"]["year"] == 2025
    assert population_client.get(endpoint, params={**params, "year": 2027}).json() == []
    conflict = population_client.get(endpoint, params={**params, "entity_id": 1})
    assert conflict.status_code == 422
    assert conflict.json()["detail"] == "national_only cannot be combined with entity_id"

    revision = retained_wdi(2025, proposed=57_500_000, release="2026-11-12")
    assert persist_population_records(population_db, revision, ctx).updated == 1
    row(population_db, year=2025, **previous)
    duplicate = population_client.get(endpoint, params={**params, "year": 2025}).json()
    assert {item["total_population"] for item in duplicate} == {57_532_493, 57_500_000}
    assert all(item["entity_id"] is None and item["source_evidence"]["year"] == 2025 for item in duplicate)


@pytest.mark.parametrize("proposed", [57_400_000, 57_600_000])
def test_refusal_keeps_old_value_and_receipt_through_stale_or_conflicting_vintage(
    population_db, retained_wdi, proposed,
):
    from seeding.domains.population.writer import persist_population_records
    from seeding.types import DomainRunContext

    ctx = DomainRunContext(None, False)
    assert persist_population_records(population_db, retained_wdi(2025), ctx).created == 1
    population_db.commit()
    accepted = population_db.query(PopulationData).one()
    before = accepted.total_population, accepted.extraction_id, accepted.source_hash
    for release in ("2026-07-13", "2026-11-11"):
        proposed_batch = retained_wdi(2025, proposed=proposed, release=release)
        # A later failure in the year-ordered batch must roll back the attempted
        # older year and its new extraction too.
        if release == "2026-11-11":
            proposed_batch = retained_wdi(2024) + proposed_batch
        refusal = persist_population_records(population_db, proposed_batch, ctx)
        assert refusal.errors and refusal.created == refusal.updated == 0
        assert population_db.query(PopulationData).count() == 1
        assert population_db.query(Extraction).count() == 1
        population_db.refresh(accepted)
        assert (accepted.total_population, accepted.extraction_id, accepted.source_hash) == before
    with pytest.raises(ValueError):
        retained_wdi(2025, proposed=proposed, country="UGA")
    with pytest.raises(ValueError):
        retained_wdi(2025, missing_receipt=True)
    assert (accepted.total_population, accepted.extraction_id, accepted.source_hash) == before


def test_newer_publisher_release_records_same_year_revision_without_promoting_a_year(population_db, retained_wdi):
    from seeding.domains.population.writer import persist_population_records
    from seeding.types import DomainRunContext

    ctx = DomainRunContext(None, False)
    assert persist_population_records(population_db, retained_wdi(2025), ctx).created == 1
    population_db.commit()
    original = population_db.query(PopulationData).one()
    old_extraction = original.extraction_id
    newer = retained_wdi(2025, proposed=57_500_000, release="2026-11-12")
    result = persist_population_records(population_db, newer, ctx)
    assert (result.created, result.updated, result.revisions, result.new_years) == (0, 1, 1, 0)
    assert original.total_population == 57_500_000 and original.extraction_id != old_extraction
    assert population_db.get(Extraction, old_extraction).extracted_json["response_receipt"]["observations"][0]["raw_value"] == "57532493"


@pytest.fixture
def run_wdi(population_db, monkeypatch, tmp_path):
    import httpx
    from seeding.config import SeedingSettings
    from seeding.domains.population import run
    from seeding.types import DomainRunContext
    from .population_test_fixture import wdi_response
    from .test_population_writer_ownership import _network

    monkeypatch.setattr(
        census_counties, "load_census_population", lambda *args, **kwargs: census_counties.CensusLoadStats(),
    )
    settings = SeedingSettings(enrich_with_worldbank=True, storage_path=tmp_path / "storage",
                               cache_path=tmp_path / "cache", max_retries=1)

    def run_release(release, total, male=None, female=None, *, component_release=None):
        values = {"SP.POP.TOTL": total, "SP.POP.TOTL.MA.IN": male, "SP.POP.TOTL.FE.IN": female}

        def publisher(request):
            indicator = request.url.path.rsplit("/", 1)[-1]
            value = values[indicator]
            if value is None:
                return httpx.Response(503, request=request)
            own_release = component_release if component_release and indicator != "SP.POP.TOTL" else release
            return wdi_response(request, {"2019": value}, release=own_release)

        with monkeypatch.context() as network:
            _network(network, publisher)
            result = run(population_db, settings, DomainRunContext(None, False))
        population_db.commit()
        return result

    return run_release


def test_new_total_receipt_preserves_optional_observations_until_matching_release_recovers(
    population_db, population_client, run_wdi,
):
    from copy import deepcopy
    from services.population import WDI_POPULATION_KEY

    assert run_wdi("2026-11-01", 51_202_827, 25_485_390, 25_717_437).items_created == 1
    stored = population_db.query(PopulationData).one()
    fields = deepcopy(stored.meta[WDI_POPULATION_KEY]["fields"])
    legacy = deepcopy(stored.meta)
    for proof in legacy[WDI_POPULATION_KEY]["fields"].values():
        proof.pop("release")
    stored.meta = legacy
    population_db.commit()
    assert run_wdi("2026-11-02", 51_202_827).items_updated == 1
    assert (stored.male_population, stored.female_population) == (25_485_390, 25_717_437)
    kept = stored.meta[WDI_POPULATION_KEY]["fields"]
    assert kept["total_population"]["extraction_id"] != fields["total_population"]["extraction_id"]
    assert kept["male_population"] == fields["male_population"]
    assert kept["female_population"] == fields["female_population"]
    total_id = stored.extraction_id

    _series_release(population_client, "2026-11-02", "2026-11-01")
    lagging = run_wdi("2026-11-02", 51_202_827, 25_485_393, 25_717_434, component_release="2026-11-01")
    assert lagging.items_updated == 0
    recovered = run_wdi("2026-11-02", 51_202_827, 25_485_400, 25_717_427)
    assert recovered.items_updated == 1
    assert stored.extraction_id == total_id
    assert (stored.male_population, stored.female_population) == (25_485_400, 25_717_427)
    _series_release(population_client, "2026-11-02", "2026-11-02")
    repeat = run_wdi("2026-11-02", 51_202_827, 25_485_400, 25_717_427)
    assert repeat.items_updated == 0 and repeat.metadata["skipped"] == 1


def _series_release(client, total_release, component_release):
    series = client.get("/api/v1/economic/population", params={"year": 2019})
    assert series.status_code == 200, series.text
    [result] = series.json()
    assert result["source_evidence"]["release"] == total_release
    components = result["component_source_evidence"]
    assert {item["release"] for item in components.values()} == {component_release}
    assert {item["dataset"] for item in components.values()} == {"SP.POP.TOTL.MA.IN", "SP.POP.TOTL.FE.IN"}


def test_optional_publication_adds_missing_proof_and_refuses_incompatible_updates(population_db, run_wdi):
    from copy import deepcopy
    from services.population import WDI_POPULATION_KEY

    assert run_wdi("2026-11-01", 51_202_827, 25_485_390).items_created == 1
    stored = population_db.query(PopulationData).one()
    prior_id = stored.extraction_id
    enrichment = run_wdi("2026-11-01", 51_202_827, 25_485_390, 25_717_437)
    assert enrichment.items_updated == 1 and stored.extraction_id == prior_id
    assert stored.female_population == 25_717_437
    initial = deepcopy(stored.meta[WDI_POPULATION_KEY])
    count = population_db.query(Extraction).count()

    attempts = [
        ("2026-10-31", 51_202_800, 25_485_390, None),
        ("2026-11-01", 51_202_827, 25_485_400, 25_717_427),
        ("2026-11-02", 51_202_800, None, None),
        ("2026-11-02", 51_202_827, 25_485_391, 25_717_437),
        ("2026-11-02", 51_202_827, 25_485_389, 25_717_437),
    ]
    for attempt in attempts:
        refusal = run_wdi(*attempt)
        assert refusal.errors and refusal.items_updated == 0
        assert stored.meta[WDI_POPULATION_KEY] == initial
        assert population_db.query(Extraction).count() == count
    revision = run_wdi("2026-11-02", 51_202_879, 25_485_390, 25_717_489)
    assert revision.items_updated == revision.metadata["wdi_same_year_revisions"] == 1
    assert stored.total_population == 51_202_879
    assert stored.female_population == 25_717_489


def test_same_release_enrichment_rolls_back_first_component_when_second_receipt_fails(
    population_db, run_wdi, monkeypatch,
):
    from seeding.domains.population import writer
    from services.population import WDI_POPULATION_KEY

    release = "2026-11-01"
    total, male, female = 51_202_827, 25_485_390, 25_717_437
    assert run_wdi(release, total).items_created == 1
    stored = population_db.query(PopulationData).one()
    original_id = stored.extraction_id
    persist = writer.persist_receipt

    def refuse_second(session, document, receipt, **kwargs):
        if document.meta["dataset_id"] == "SP.POP.TOTL.FE.IN":
            raise ValueError("Controlled late optional receipt failure")
        return persist(session, document, receipt, **kwargs)

    with monkeypatch.context() as scope:
        scope.setattr(writer, "persist_receipt", refuse_second)
        result = run_wdi(release, total, male, female)
    assert result.errors == ["Controlled late optional receipt failure"]
    assert result.items_updated == 0 and population_db.query(Extraction).count() == 1
    assert set(stored.meta[WDI_POPULATION_KEY]["fields"]) == {"total_population"}
    assert stored.male_population is None and stored.female_population is None
    assert run_wdi(release, total, male, female).items_updated == 1
    assert stored.extraction_id == original_id and population_db.query(Extraction).count() == 3


def test_reviewed_knbs_volume_preserves_county_population_and_its_receipt(
    population_db, population_client, tmp_path, monkeypatch,
):
    import hashlib
    from contextlib import nullcontext
    import main
    from models import EntityType
    from seeding.config import SeedingSettings
    from seeding.extractors.knbs_census_population import KENYAN_COUNTIES
    from services.population import CENSUS_POPULATION_SHA256, CENSUS_POPULATION_URL

    original = os.environ.get("POPULATION_KNBS_TEST_PDF")
    if not original:
        pytest.skip("Set POPULATION_KNBS_TEST_PDF to the retained Volume I original")
    pdf = Path(original)
    assert hashlib.sha256(pdf.read_bytes()).hexdigest() == CENSUS_POPULATION_SHA256
    for index, name in enumerate((name for name in KENYAN_COUNTIES if name != "Nairobi"), start=2):
        population_db.add(Entity(id=index, country_id=1, canonical_name=name, slug=f"county-{index}", type=EntityType.COUNTY))
    population_db.commit()
    doc = SourceDocument(country_id=1, publisher=census_counties.PUBLISHER,
        title=census_counties.CENSUS_TITLE, url=census_counties.CENSUS_VOLUME_I_URL,
        fetch_date=datetime(2026, 12, 5), doc_type="REPORT", file_path=str(pdf))
    population_db.add(doc)
    population_db.commit()
    monkeypatch.setattr(census_counties, "fetch_document", lambda *args, **kwargs: doc)
    settings = SeedingSettings(cache_path=tmp_path / "cache", storage_path=tmp_path / "storage")
    first = census_counties.load_census_population(population_db, None, settings, country_id=1)
    assert (first.processed, first.created, first.updated, first.quarantine_reason) == (47, 47, 0, None)
    population_db.commit()
    census = population_db.query(PopulationData).filter_by(entity_id=1, year=2019).one()
    assert (census.total_population, census.male_population, census.female_population) == (4_397_073, 2_192_452, 2_204_376)
    assert census.meta["intersex_population"] == 245
    accepted_extraction = census.extraction_id
    retained = (settings.storage_path / "response-receipts" / CENSUS_POPULATION_SHA256[:2] / CENSUS_POPULATION_SHA256)
    assert retained.read_bytes() == pdf.read_bytes()
    repeat = census_counties.load_census_population(population_db, None, settings, country_id=1)
    assert (repeat.created, repeat.updated, repeat.skipped) == (0, 0, 47)

    newer = row(population_db, entity_id=1, year=2025, total_population=5_100_000, meta={"measure": "projection"})
    forged_pdf = tmp_path / "changed.pdf"
    forged_pdf.write_bytes(b"unsupported revised or incomplete census file")

    def replacement_fetch(*args, **kwargs):
        doc.file_path = str(forged_pdf)
        doc.md5 = "f" * 32
        return doc

    monkeypatch.setattr(census_counties, "fetch_document", replacement_fetch)
    refused = census_counties.load_census_population(population_db, None, settings, country_id=1)
    assert refused.quarantine_reason == "census_edition_unreviewed"
    assert population_db.query(PopulationData).count() == 48
    assert census.total_population == 4_397_073 and census.extraction_id == accepted_extraction
    assert doc.file_path == str(pdf) and doc.md5 != "f" * 32
    assert retained.read_bytes() == pdf.read_bytes()
    assert newer.total_population == 5_100_000

    result = population_client.get("/api/v1/economic/population", params={"year": 2019, "entity_id": 1})
    assert result.status_code == 200, result.text
    proof = result.json()[0]["source_evidence"]
    assert (proof["url"], proof["page"], proof["locator"]) == (CENSUS_POPULATION_URL, 17, "Table 2.2, Nairobi")
    assert proof["basis"] == "de_facto_count_at_2019_census_reference_night"

    monkeypatch.setattr(main, "get_db", lambda: iter([nullcontext(population_db)]))
    for prefix in ("counties", "county"):
        invalidate_cache(f"{prefix}*")
    county_client = TestClient(main.app)
    for path in ("/api/v1/counties", "/api/v1/counties/001", "/api/v1/counties/001/comprehensive"):
        response = county_client.get(path)
        assert response.status_code == 200, response.text
        body = response.json()
        demographics = (next(item for item in body if item["id"] == "001") if isinstance(body, list)
                        else body.get("demographics", body))
        assert demographics["population"] == 4_397_073
        assert demographics["population_year"] == 2019
        assert demographics["population_source"]["url"] == CENSUS_POPULATION_URL


def test_exact_wdi_confirms_the_bare_latest_national_slot_without_creating_a_duplicate(
    population_db, population_client, retained_wdi,
):
    from sqlalchemy import select
    from seeding.domains.population.writer import persist_population_records
    from seeding.staleness import national_population_sanity
    from seeding.types import DomainRunContext

    ctx = DomainRunContext(None, False)
    provisional = row(population_db, year=2025, total_population=57_532_493, meta={})
    county = row(population_db, year=2019, entity_id=1, total_population=4_397_073, meta={"census_year": 2019})

    def county_fields():
        return population_db.execute(select(PopulationData.__table__).where(PopulationData.id == county.id)).one()

    earlier_county = county_fields()
    assert national_population_sanity(population_db, as_of_year=2026)[0]
    invalidate_cache("economic:population_latest*")
    assert population_client.get("/api/v1/economic/population/latest").json()["source"] is None

    result = persist_population_records(population_db, retained_wdi(2024) + retained_wdi(2025), ctx)
    assert (result.created, result.updated, result.revisions) == (1, 1, 0)
    population_db.commit()
    assert national_population_sanity(population_db, as_of_year=2026)[0]
    assert county_fields() == earlier_county
    invalidate_cache("economic:population_latest*")
    verified = population_client.get("/api/v1/economic/population/latest").json()
    assert (verified["population"], verified["year"], verified["source"]) == (57_532_493, 2025, "World Bank")
    [published] = population_client.get("/api/v1/economic/population?year=2025&national_only=true").json()
    assert published["id"] == provisional.id
    assert published["source_evidence"] == verified["source_evidence"]
    assert provisional.meta["world_bank_population_v1"]["change"] == "source_confirmation"
    previous_extraction = provisional.extraction_id
    count = population_db.query(Extraction).count()

    replay = persist_population_records(population_db, retained_wdi(2024) + retained_wdi(2025), ctx)
    assert (replay.created, replay.updated, replay.skipped) == (0, 0, 2)
    assert provisional.extraction_id == previous_extraction
    assert population_db.query(Extraction).count() == count
    assert county_fields() == earlier_county


@pytest.mark.parametrize("collision", ["lower-value", "higher-value", "ambiguous", "known-other-row"])
def test_latest_bare_wdi_collision_refuses_before_any_batch_changes(population_db, retained_wdi, collision):
    from sqlalchemy import select
    from seeding.domains.population.writer import persist_population_records
    from seeding.types import DomainRunContext

    provisional_value = {"lower-value": 57_432_493, "higher-value": 57_632_493}.get(collision, 57_532_493)
    row(population_db, year=2025, total_population=provisional_value, meta={})
    if collision == "ambiguous":
        row(population_db, year=2025, total_population=57_532_493, meta={})
    elif collision == "known-other-row":
        source, extraction = document(population_db)
        row(population_db, year=2025, total_population=57_532_493, meta={"census_year": 2025},
            source_document_id=source.id, extraction_id=extraction.id)

    def snapshot():
        return tuple(population_db.execute(select(model.__table__).order_by(model.id)).all()
                     for model in (PopulationData, SourceDocument, Extraction))

    before = snapshot()
    result = persist_population_records(
        population_db, retained_wdi(2024) + retained_wdi(2025), DomainRunContext(None, False),
    )
    assert result.errors and result.created == result.updated == 0
    assert snapshot() == before
