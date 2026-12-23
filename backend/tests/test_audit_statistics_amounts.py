"""The statistics route counts amounts and never adds them up."""

import os
from datetime import datetime, timezone
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

from main import app, clear_all_caches
from services.audit_amounts import NO_SUM_IN_QUESTION, NOT_ADDED_UP
from models import (
    Audit, Base, Country, DocumentStatus, DocumentType, Entity, EntityType,
    FiscalPeriod, Severity, SourceDocument,
)


def test_statistics_never_add_amounts_up(
    client, db_session, seed_entity, seed_fiscal_period, seed_source_doc
):
    for amount in (Decimal("5.25"), Decimal("7"), None):
        db_session.add(Audit(entity_id=seed_entity.id, period_id=seed_fiscal_period.id,
                             source_document_id=seed_source_doc.id, page_ref="p.7",
                             finding_text="Cited KES 5.25", severity=Severity.CRITICAL,
                             amount=amount))
    db_session.commit()
    body = client.get("/api/v1/audits/statistics").json()
    assert body["total_amount_flagged"] is None
    assert body["total_amount_flagged_reason"] == NOT_ADDED_UP
    assert (body["findings_with_amount"], body["findings_without_amount"]) == (2, 1)
    # The words dispute no sum, so the stored one is not shown.
    assert {item["amount"] for item in body["recent_critical"]} == {None}
    assert {item["amount_unavailable_reason"] for item in body["recent_critical"]} == {NO_SUM_IN_QUESTION}


def test_a_recent_finding_shows_the_one_sum_it_disputes(
    client, db_session, seed_entity, seed_fiscal_period, seed_source_doc
):
    db_session.add(Audit(entity_id=seed_entity.id, period_id=seed_fiscal_period.id,
                         source_document_id=seed_source_doc.id, page_ref="p.7",
                         finding_text=(
                             "The statement reflects payments of Kshs.9,000,000. Included"
                             " are unsupported payments amounting to Kshs.1,200,000."),
                         severity=Severity.CRITICAL, amount=None))
    db_session.commit()
    item, = client.get("/api/v1/audits/statistics").json()["recent_critical"]
    assert item["amount"] == 1_200_000 and item["amount_unavailable_reason"] is None


@pytest.fixture()
def postgres_audits():
    url = os.environ.get("AUDIT_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Set AUDIT_TEST_POSTGRES_URL to a disposable local PostgreSQL database")
    if make_url(url).host not in {"127.0.0.1", "localhost", "::1"}:
        pytest.fail("AUDIT_TEST_POSTGRES_URL must point to disposable local PostgreSQL")
    schema = f"statistics_{uuid4().hex}"
    admin_engine = create_engine(url)
    with admin_engine.begin() as connection:
        connection.execute(text(f"CREATE SCHEMA {schema}"))
    engine = create_engine(url, connect_args={"options": f"-csearch_path={schema}"})
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)
    with Session() as db:
        db.add(Country(id=1, iso_code="KEN", name="Kenya", currency="KES",
                       timezone="Africa/Nairobi", default_locale="en_KE"))
        db.add(Entity(id=1, country_id=1, type=EntityType.COUNTY,
                      canonical_name="Test County", slug="test-county"))
        db.add(FiscalPeriod(id=1, country_id=1, label="FY2024/25",
                            start_date=datetime(2024, 7, 1), end_date=datetime(2025, 6, 30)))
        db.add(SourceDocument(id=1, country_id=1, publisher="Test OAG",
                              title="Synthetic cited report", url="https://example.org/report.pdf",
                              fetch_date=datetime(2025, 9, 1, tzinfo=timezone.utc),
                              doc_type=DocumentType.AUDIT, status=DocumentStatus.AVAILABLE))
        db.commit()

    def add(amount, *, text_value="Cited finding", severity=Severity.WARNING,
            provenance=None):
        with Session() as db:
            db.add(Audit(entity_id=1, period_id=1, source_document_id=1,
                         page_ref="p.7", finding_text=text_value,
                         severity=severity, amount=amount, provenance=provenance))
            db.commit()

    def response():
        clear_all_caches()

        def get_test_db():
            with Session() as db:
                yield db

        with patch("main.get_db", get_test_db):
            return TestClient(app, raise_server_exceptions=False).get(
                "/api/v1/audits/statistics"
            )

    yield add, response, engine
    Base.metadata.drop_all(engine)
    engine.dispose()
    with admin_engine.begin() as connection:
        connection.execute(text(f"DROP SCHEMA {schema} CASCADE"))
    admin_engine.dispose()


def test_a_postgres_nan_is_counted_as_invalid(postgres_audits):
    add, response, engine = postgres_audits
    add(Decimal("NaN"), text_value="Legacy text KES 999 conflicts with stored amount",
        severity=Severity.CRITICAL, provenance={"amount_involved": "KES 999"})
    add(Decimal("5.25"))
    add(Decimal("0.00"))
    add(None)
    with engine.connect() as conn:
        assert conn.execute(text("SELECT sum(amount)::text FROM audits")).scalar() == "NaN"

    result = response()
    assert result.status_code == 200, result.text
    data = result.json()
    assert data["total_findings"] == 4
    assert data["total_amount_flagged"] is None
    assert data["findings_with_amount"] == 2
    assert data["findings_with_invalid_amount"] == 1
    assert data["findings_without_amount"] == 1
    assert data["recent_critical"][0]["amount"] is None


def test_amount_query_count_stays_bounded_as_findings_grow(postgres_audits):
    add, response, engine = postgres_audits
    add(Decimal("1.00"))
    statements = []

    def record(_conn, _cursor, statement, _parameters, _context, _executemany):
        if statement.lstrip().lower().startswith("select"):
            statements.append(statement)

    event.listen(engine, "before_cursor_execute", record)
    try:
        assert response().status_code == 200
        initial_count = len(statements)
        statements.clear()
        for _ in range(30):
            add(Decimal("1.00"))
        result = response()
        assert result.status_code == 200, result.text
        assert result.json()["total_amount_flagged"] is None
        assert result.json()["findings_with_amount"] == 31
        assert len(statements) == initial_count
        # No scan of every finding's words to add up what they mention.
        assert not any("select audits.finding_text" in sql.lower() for sql in statements)
    finally:
        event.remove(engine, "before_cursor_execute", record)


def test_mixed_institution_ranking_and_report_scope(postgres_audits):
    """Real PG/HTTP fixture from #401, also call the uncached function directly."""
    import asyncio
    import json
    from pathlib import Path
    from main import get_audit_statistics

    add, response, engine = postgres_audits
    Session = sessionmaker(bind=engine)
    with Session() as db:
        db.add(Country(id=2, iso_code="UGA", name="Uganda", currency="UGX",
                       timezone="Africa/Kampala", default_locale="en_UG"))
        db.flush()
        db.add_all([
            Entity(id=2, country_id=1, type=EntityType.MINISTRY,
                   canonical_name="Synthetic Ministry", slug="ministry"),
            Entity(id=3, country_id=2, type=EntityType.COUNTY,
                   canonical_name="Foreign County", slug="foreign"),
            Entity(id=4, country_id=1, type=EntityType.COUNTY,
                   canonical_name="Withheld County", slug="withheld"),
        ])
        db.flush()
        for entity_id, amount, page in [(1, 100, "p.7"), (1, 0, "p.8"),
                                       (2, 200, "p.9"), (3, 300, "p.10"),
                                       (4, 900, None)]:
            db.add(Audit(entity_id=entity_id, period_id=1, source_document_id=1,
                         page_ref=page, finding_text=f"Synthetic finding for entity {entity_id}",
                         severity=Severity.CRITICAL, amount=Decimal(amount),
                         created_at=datetime(2025, 9, entity_id, tzinfo=timezone.utc)))
        db.commit()
    result = response()
    assert result.status_code == 200, result.text
    body = result.json()
    # Capture observable baseline and final responses for the handoff/UI probe.
    if os.environ.get("ROUND7S3_RESPONSE_PATH"):
        Path(os.environ["ROUND7S3_RESPONSE_PATH"]).write_text(json.dumps(body, indent=2))
    assert body["total_findings"] == 4
    assert body["total_amount_flagged"] is None
    assert body["findings_with_amount"] == 4
    assert body["counties_audited"] == 1
    assert body["withheld_findings"] == 1
    assert body["top_flagged_counties"] == [{"county": "Test", "critical_count": 2}]
    assert body["report_title"] == "Office of the Auditor General — Institution-wide Audit Findings"
    assert body["_meta"]["entity_scope"] == "all"
    assert "all countries" in body["_meta"]["scope_detail"]
    assert "all covered fiscal periods" in body["_meta"]["scope_detail"]
    assert {row["entity_name"] for row in body["recent_critical"]} == {
        "Test County", "Synthetic Ministry", "Foreign County"}
    assert all(row["fiscal_year"] == "FY2024/25" for row in body["recent_critical"])
    assert len(body["recent_critical"]) == 4
    assert {row["amount"] for row in body["recent_critical"]} == {None}  # the words dispute no sum

    def get_test_db():
        with Session() as db:
            yield db

    with patch("main.get_db", get_test_db):
        direct = asyncio.run(get_audit_statistics.__wrapped__())
    for key in ["top_flagged_counties", "recent_critical", "total_amount_flagged", "report_title"]:
        assert direct[key] == body[key]


def test_ranking_multiple_periods_missing_amount_and_bounded_queries(postgres_audits):
    add, response, engine = postgres_audits
    add(Decimal("0"), severity=Severity.CRITICAL)
    Session = sessionmaker(bind=engine)
    with Session() as db:
        for index in range(2, 9):
            db.add(FiscalPeriod(id=index, country_id=1, label=f"FY{2023-index}/{2024-index}",
                               start_date=datetime(2023-index, 7, 1),
                               end_date=datetime(2024-index, 6, 30)))
        db.commit()
    statements = []

    def record(_conn, _cursor, sql, _params, _context, _many):
        if sql.lstrip().lower().startswith("select"):
            statements.append(sql)

    event.listen(engine, "before_cursor_execute", record)
    try:
        assert response().status_code == 200
        initial_count = len(statements)
        with Session() as db:
            db.add_all([Audit(entity_id=1, period_id=index, source_document_id=1,
                              page_ref="p.12", finding_text="No amount stated",
                              severity=Severity.CRITICAL) for index in range(2, 9)])
            db.commit()
        statements.clear()
        body = response().json()
        assert body["top_flagged_counties"] == [{"county": "Test", "critical_count": 8}]
        assert body["counties_audited"] == 1
        assert body["total_findings"] == 8
        assert body["total_amount_flagged"] is None
        assert body["findings_with_amount"] == 1
        assert body["findings_without_amount"] == 7
        assert body["fiscal_year"] == "FY2024/25"
        assert len(body["fiscal_years_covered"]) == 8
        assert len(body["recent_critical"]) == 6
        assert len(statements) == initial_count
        print(f"Recent-period query bound: single={initial_count}, eight={len(statements)} SELECTs")
    finally:
        event.remove(engine, "before_cursor_execute", record)


def test_empty_statistics_report_scope(postgres_audits):
    _, response, _ = postgres_audits
    body = response().json()
    assert body["top_flagged_counties"] == []
    assert body["recent_critical"] == []
    assert body["total_findings"] == body["counties_audited"] == 0
    assert body["total_amount_flagged"] is None
    assert body["fiscal_year"] is None
    assert body["fiscal_years_covered"] == []
    assert body["_meta"]["entity_scope"] == "all"


def test_county_ranking_filters_identity_before_the_top_five_limit(postgres_audits):
    _, response, engine = postgres_audits
    Session = sessionmaker(bind=engine)
    with Session() as db:
        db.add(Country(id=2, iso_code="UGA", name="Uganda", currency="UGX",
                       timezone="Africa/Kampala", default_locale="en_UG"))
        db.flush()
        db.add_all([
            Entity(id=index, country_id=1, type=EntityType.COUNTY,
                   canonical_name=f"County {index}", slug=f"county-{index}")
            for index in range(2, 8)
        ] + [
            Entity(id=8, country_id=1, type=EntityType.MINISTRY,
                   canonical_name="Ministry dominates", slug="ministry"),
            Entity(id=9, country_id=2, type=EntityType.COUNTY,
                   canonical_name="Foreign dominates", slug="foreign"),
            Entity(id=10, country_id=1, type=EntityType.COUNTY,
                   canonical_name="Withheld dominates", slug="withheld"),
        ])
        db.flush()
        for entity_id in range(1, 11):
            count = 1 if entity_id < 8 else entity_id
            for _ in range(count):
                db.add(Audit(entity_id=entity_id, period_id=1, source_document_id=1,
                             page_ref="p.7" if entity_id != 10 else None,
                             finding_text="Synthetic finding", severity=Severity.CRITICAL,
                             amount=Decimal("0")))
        db.commit()
    body = response().json()
    assert body["top_flagged_counties"] == [
        {"county": "Test" if index == 1 else f"County {index}", "critical_count": 1}
        for index in range(1, 6)
    ]
    assert body["counties_audited"] == 7
    assert body["total_findings"] == 24
    assert body["total_amount_flagged"] is None
    assert body["findings_with_amount"] == 24
    assert body["withheld_findings"] == 10
    assert len(body["recent_critical"]) == 6
