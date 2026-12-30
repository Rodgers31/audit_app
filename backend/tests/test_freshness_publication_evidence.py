"""Discovery and a successful fetch are not publication acceptance."""

from datetime import date, datetime, timedelta, timezone

import pytest
from models import (
    Audit,
    BudgetLine,
    DebtTimeline,
    DocumentType,
    FiscalPeriod,
    GDPData,
    Severity,
    SourceDocument,
)


def document(db, country, **kw):
    values = dict(
        country_id=country.id,
        publisher="Controller of Budget",
        title="CBIRR",
        url="https://cob.go.ke/report.pdf",
        doc_type=DocumentType.BUDGET,
        fetch_date=datetime.now(timezone.utc),
        meta={},
    )
    values.update(kw)
    doc = SourceDocument(**values)
    db.add(doc)
    db.commit()
    return doc


def source(client, code="COB"):
    res = client.get("/api/v1/data/freshness")
    assert res.status_code == 200, res.text
    return next(s for s in res.json()["sources"] if s["source"] == code)


def test_registration_does_not_make_a_publisher_fresh(client, db_session, seed_country):
    document(db_session, seed_country)
    result = source(client)
    assert result["status"] == "unknown"
    assert result["last_updated"] is None
    assert result["last_checked"] is None


@pytest.mark.parametrize("accepted", [False, True])
def test_only_accepted_rows_contribute_publication_vintage(
    client, db_session, seed_country, seed_entity, seed_fiscal_period, accepted
):
    old = (datetime.now(timezone.utc) - timedelta(days=500)).date().isoformat()
    doc = document(db_session, seed_country, meta={"publication_date": old})
    db_session.add(
        BudgetLine(
            entity_id=seed_entity.id,
            period_id=seed_fiscal_period.id,
            category="Total",
            allocated_amount=100,
            currency="KES",
            source_document_id=doc.id,
            publishable=accepted,
        )
    )
    db_session.commit()
    # Discovery of a newer report must not refresh existing accepted data.
    document(
        db_session,
        seed_country,
        meta={"publication_date": datetime.now(timezone.utc).date().isoformat()},
    )
    result = source(client)
    assert result["status"] == ("outdated" if accepted else "unknown")
    assert result["last_updated"] == (old if accepted else None)
    assert result["covers_through"] == (seed_fiscal_period.label if accepted else None)


def test_all_publishers_report_their_own_accepted_publication_date(
    client, db_session, seed_country, seed_entity, seed_fiscal_period
):
    today = datetime.now(timezone.utc).date()
    budget_line = {
        "entity_id": seed_entity.id,
        "period_id": seed_fiscal_period.id,
        "category": "Total",
        "allocated_amount": 100,
        "currency": "KES",
    }
    debt_stock = {"domestic": 60, "external": 40, "total": 100}
    records = [
        ("COB", "Office of the Controller of Budget (OCOB)", DocumentType.BUDGET,
         BudgetLine(**budget_line)),
        ("OAG", "Office of the Auditor-General", DocumentType.AUDIT,
         Audit(
             entity_id=seed_entity.id,
             period_id=seed_fiscal_period.id,
             finding_text="A readable test finding with a cited report.",
             severity=Severity.WARNING,
             page_ref="5",
         )),
        ("KNBS", "Kenya National Bureau of Statistics", DocumentType.REPORT,
         GDPData(year=2024, gdp_value=100, currency="KES")),
        ("Treasury", "National Treasury", DocumentType.REPORT,
         DebtTimeline(year=2024, **debt_stock)),
        ("CBK", "Central Bank of Kenya", DocumentType.REPORT,
         DebtTimeline(year=2025, **debt_stock)),
        ("CRA", "Commission on Revenue Allocation", DocumentType.BUDGET,
         BudgetLine(**budget_line, subcategory="County allocations")),
    ]
    expected = {}
    for days_ago, (code, publisher, doc_type, observation) in enumerate(records, start=1):
        published = (today - timedelta(days=days_ago)).isoformat()
        doc = document(
            db_session,
            seed_country,
            publisher=publisher,
            doc_type=doc_type,
            title=f"Synthetic {code} publication",
            url=f"https://example.invalid/{code.lower()}/report.pdf",
            meta={"publication_date": published},
        )
        observation.source_document_id = doc.id
        observation.publishable = True
        db_session.add(observation)
        expected[code] = ("fresh", published)
    db_session.commit()

    response = client.get("/api/v1/data/freshness")
    assert response.status_code == 200, response.text
    assert {
        row["source"]: (row["status"], row["last_updated"])
        for row in response.json()["sources"]
    } == expected


def test_download_is_reported_separately_from_publication(
    client, db_session, seed_country
):
    document(
        db_session,
        seed_country,
        md5="a" * 32,
        http_status=200,
        last_verified_at=datetime.now(timezone.utc),
        meta={"publication_date": datetime.now(timezone.utc).date().isoformat()},
    )
    result = source(client)
    assert result["status"] == "unknown"
    assert result["last_checked"] is not None
    assert result["last_updated"] is None


@pytest.mark.parametrize("code", ["COB", "OAG"])
def test_verified_coverage_and_other_document_dates_do_not_supply_a_publication_day(
    client, db_session, seed_country, seed_entity, seed_fiscal_period, code
):
    checked = datetime.now(timezone.utc) - timedelta(days=2)
    fields = dict(entity_id=seed_entity.id, period_id=seed_fiscal_period.id, publishable=True)
    if code == "COB":
        publisher = "Office of the Controller of Budget (OCOB)"
        doc_type = DocumentType.BUDGET
        url = "https://cob.go.ke/example-county-budget.pdf"
        # The report cover names a month; the Senate records the later tabling.
        meta = {"publication_date": "2026-08", "tabled_on": "2026-09-30"}
        row = BudgetLine(**fields, category="Total", allocated_amount=100, currency="KES")
    else:
        publisher = "Office of the Auditor-General"
        doc_type = DocumentType.AUDIT
        url = "https://www.oagkenya.go.ke/example-county-audit.pdf"
        # The catalogue path records an upload month, and tabling is dated separately.
        meta = {"upload_month": "2026-05", "tabled_on": "2026-02-18"}
        row = Audit(
            **fields,
            finding_text="An audit finding with a verified page.",
            severity=Severity.WARNING,
            page_ref="5",
        )
    doc = document(
        db_session,
        seed_country,
        publisher=publisher,
        doc_type=doc_type,
        url=url,
        http_status=200,
        md5="a" * 32,
        last_verified_at=checked,
        meta=meta,
    )
    row.source_document_id = doc.id
    db_session.add(row)
    db_session.commit()

    result = source(client, code)
    assert result["last_checked"] == checked.date().isoformat()
    assert result["covers_through"] == seed_fiscal_period.label
    assert result["latest_accepted_edition"]["source_document_id"] == doc.id
    assert result["last_updated"] is None
    assert result["status"] == "unknown"


@pytest.mark.parametrize(
    "code,publisher,doc_type",
    [
        ("COB", "Office of the Controller of Budget (OCOB)", DocumentType.BUDGET),
        ("OAG", "Office of the Auditor-General", DocumentType.AUDIT),
    ],
    ids=["budget", "audit"],
)
@pytest.mark.parametrize(
    "period_ids,annual_accepted,new_interim_accepted,expected_period",
    [
        ((100, 101), True, False, "FY2024/25"),
        ((101, 100), True, False, "FY2024/25"),
        ((100, 101), False, False, "FY2024/25 9M"),
        ((100, 101), True, True, "FY2025/26 9M"),
    ],
    ids=["interim-first", "annual-lower-id", "annual-withheld", "later-interim"],
)
def test_coverage_uses_the_latest_accepted_period(
    client,
    db_session,
    seed_country,
    seed_entity,
    code,
    publisher,
    doc_type,
    period_ids,
    annual_accepted,
    new_interim_accepted,
    expected_period,
):
    published = (datetime.now(timezone.utc) - timedelta(days=1)).date().isoformat()
    interim_id, annual_id = period_ids
    periods = [
        (interim_id, "FY2024/25 9M", 2024, 3, 31, publisher, True, {}),
        (annual_id, "FY2024/25", 2024, 6, 30, publisher, annual_accepted, {}),
        (102, "FY2025/26 9M", 2025, 3, 31, publisher, new_interim_accepted, {}),
        (103, "FY2025/26", 2025, 6, 30, publisher, False, {"publication_date": published}),
        (
            104, "FY2026/27", 2026, 6, 30, f"Copy of {publisher}", True,
            {"publication_date": published},
        ),
    ]
    for period_id, label, year, month, day, source_publisher, accepted, meta in periods:
        db_session.add(
            FiscalPeriod(
                id=period_id,
                country_id=seed_country.id,
                label=label,
                start_date=datetime(year, 7, 1),
                end_date=datetime(year + 1, month, day),
            )
        )
        doc = document(
            db_session,
            seed_country,
            publisher=source_publisher,
            doc_type=doc_type,
            url=f"https://publisher.example/{period_id}/report.pdf",
            meta=meta,
        )
        observation = dict(
            entity_id=seed_entity.id, period_id=period_id, source_document_id=doc.id
        )
        if doc_type == DocumentType.BUDGET:
            row = BudgetLine(
                category="Total",
                allocated_amount=100,
                currency="KES",
                publishable=accepted,
                **observation,
            )
        else:
            row = Audit(
                finding_text="Sufficiently readable text for a published audit finding.",
                severity=Severity.WARNING,
                page_ref="5" if accepted else None,
                **observation,
            )
        db_session.add(row)
        db_session.commit()

    result = source(client, code)
    assert result["covers_through"] == expected_period
    assert result["last_updated"] is None
    assert result["status"] == "unknown"


def test_summary_does_not_call_registration_a_download(
    client, db_session, seed_country
):
    document(db_session, seed_country)
    result = client.get("/api/v1/sources/summary")
    assert result.status_code == 200, result.text
    row = result.json()["sources"][0]
    assert row["document_count"] == 1
    assert row["last_fetched"] is None
    assert row["downloaded_documents"] == 0


def test_public_api_responses_cannot_reuse_old_http_bodies_after_invalidation(client):
    response = client.get("/api/v1/data/freshness")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"


def test_public_api_error_cannot_be_cached_as_the_result_of_a_later_refresh(client):
    response = client.get("/api/v1/this-route-does-not-exist")
    assert response.status_code == 404
    assert response.headers["cache-control"] == "no-store"


@pytest.mark.parametrize(
    "publication,publisher",
    [
        (
            datetime.now(timezone.utc).date().isoformat() + "-garbage",
            "Controller of Budget",
        ),
        (datetime.now(timezone.utc).date().isoformat(), "A SCRAPED COPY"),
    ],
    ids=["malformed-publication-date", "unofficial-scraped-publisher"],
)
def test_malformed_date_or_publisher_cannot_certify_fresh(
    client,
    db_session,
    seed_country,
    seed_entity,
    seed_fiscal_period,
    publication,
    publisher,
):
    doc = document(
        db_session,
        seed_country,
        publisher=publisher,
        meta={"publication_date": publication},
    )
    db_session.add(
        BudgetLine(
            entity_id=seed_entity.id,
            period_id=seed_fiscal_period.id,
            category="Total",
            allocated_amount=100,
            currency="KES",
            source_document_id=doc.id,
            publishable=True,
        )
    )
    db_session.commit()
    assert all(
        row["status"] == "unknown"
        for row in client.get("/api/v1/data/freshness").json()["sources"]
    )


@pytest.mark.parametrize("digest,days", [(" ", 0), ("z" * 32, 0), ("a" * 32, 365)])
def test_malformed_transport_evidence_is_not_a_verified_download(
    client, db_session, seed_country, digest, days
):
    document(
        db_session,
        seed_country,
        md5=digest,
        http_status=200,
        last_verified_at=datetime.now(timezone.utc) + timedelta(days=days),
    )
    assert source(client)["last_checked"] is None
    row = client.get("/api/v1/sources/summary").json()["sources"][0]
    assert row["downloaded_documents"] == 0


@pytest.mark.parametrize("publication", [True, {}, [], 10**100, "2026-02-31"])
def test_malformed_publication_cannot_crash_freshness(
    client, db_session, seed_country, seed_entity, seed_fiscal_period, publication
):
    doc = document(db_session, seed_country, meta={"publication_date": publication})
    db_session.add(
        BudgetLine(
            entity_id=seed_entity.id,
            period_id=seed_fiscal_period.id,
            category="Total",
            allocated_amount=100,
            currency="KES",
            source_document_id=doc.id,
            publishable=True,
        )
    )
    db_session.commit()
    assert source(client)["status"] == "unknown"


@pytest.mark.parametrize(
    "publisher", ["Controller of Budget", "Office of the Controller of Budget (OCOB)"]
)
def test_accepted_recent_publication_remains_fresh(
    client, db_session, seed_country, seed_entity, seed_fiscal_period, publisher
):
    doc = document(
        db_session,
        seed_country,
        publisher=publisher,
        meta={"publication_date": datetime.now(timezone.utc).date().isoformat()},
        md5="a" * 32,
        http_status=200,
        last_verified_at=datetime.now(timezone.utc),
    )
    db_session.add(
        BudgetLine(
            entity_id=seed_entity.id,
            period_id=seed_fiscal_period.id,
            category="Total",
            allocated_amount=0,
            currency="KES",
            source_document_id=doc.id,
            publishable=True,
        )
    )
    db_session.commit()
    result = source(client)
    assert result["status"] == "fresh"
    assert result["covers_through"] == seed_fiscal_period.label
    row = client.get("/api/v1/sources/summary").json()["sources"][0]
    assert row["downloaded_documents"] == 1
    assert row["last_fetched"] is not None


def test_no_content_is_not_a_download(client, db_session, seed_country):
    document(
        db_session,
        seed_country,
        md5="a" * 32,
        http_status=204,
        last_verified_at=datetime.now(timezone.utc),
    )
    assert source(client)["last_checked"] is None


def test_future_instant_with_an_earlier_local_date_is_not_published(
    client, db_session, seed_country, seed_entity, seed_fiscal_period
):
    future = (datetime.now(timezone.utc) + timedelta(hours=2)).astimezone(
        timezone(timedelta(hours=-12))
    )
    doc = document(
        db_session, seed_country, meta={"publication_date": future.isoformat()}
    )
    db_session.add(
        BudgetLine(
            entity_id=seed_entity.id,
            period_id=seed_fiscal_period.id,
            category="Total",
            allocated_amount=100,
            currency="KES",
            source_document_id=doc.id,
            publishable=True,
        )
    )
    db_session.commit()
    assert source(client)["status"] == "unknown"


@pytest.mark.parametrize(
    "published_at,expected_date,expected_status",
    [
        ("2026-09-28T00:30:00+03:00", "2026-09-28", "fresh"),
        ("2026-09-28T02:00:00+03:00", None, "unknown"),
    ],
)
def test_publisher_midnight_uses_the_instant_before_judging_its_local_date(
    client,
    db_session,
    seed_country,
    seed_entity,
    seed_fiscal_period,
    monkeypatch,
    published_at,
    expected_date,
    expected_status,
):
    from routers import data_freshness

    class FrozenDate(date):
        @classmethod
        def today(cls):
            return date(2026, 9, 27)

    class FrozenDateTime(datetime):
        @classmethod
        def now(cls, tz=None):
            fixed = datetime(2026, 9, 27, 22, 0, tzinfo=timezone.utc)
            return fixed.astimezone(tz) if tz else fixed.replace(tzinfo=None)

    monkeypatch.setattr(data_freshness, "date", FrozenDate)
    monkeypatch.setattr(data_freshness, "datetime", FrozenDateTime)
    doc = document(db_session, seed_country, meta={"publication_date": published_at})
    db_session.add(
        BudgetLine(
            entity_id=seed_entity.id,
            period_id=seed_fiscal_period.id,
            category="Total",
            allocated_amount=100,
            currency="KES",
            source_document_id=doc.id,
            publishable=True,
        )
    )
    db_session.commit()
    result = source(client)
    assert result["last_updated"] == expected_date
    assert result["status"] == expected_status
