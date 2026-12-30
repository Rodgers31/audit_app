"""Public editions resolve only to accepted documents with exact links."""

from datetime import datetime, timezone

import pytest
from models import (
    Audit,
    BudgetLine,
    DebtTimeline,
    DocumentType,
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


def budget_line(entity, period, doc, *, accepted=True):
    return BudgetLine(
        entity_id=entity.id,
        period_id=period.id,
        category=doc.title,
        allocated_amount=100,
        currency="KES",
        source_document_id=doc.id,
        publishable=accepted,
    )


def test_latest_edition_uses_the_accepted_document_and_keeps_dates_independent(
    client, db_session, seed_country, seed_entity, seed_fiscal_period
):
    accepted = document(
        db_session,
        seed_country,
        publisher="Office of the Controller of Budget (OCOB)",
        title="County Budget Implementation Review Report FY2024/25",
        url="https://cob.go.ke/accepted.pdf",
        fetch_date=datetime(2025, 7, 1),
    )
    checked = document(
        db_session,
        seed_country,
        title="Unaccepted later registration",
        url="https://cob.go.ke/unaccepted.pdf",
        http_status=200,
        last_verified_at=datetime(2026, 1, 1),
        md5="a" * 32,
        meta={"publication_date": "2025-12-31"},
    )
    joint = document(
        db_session,
        seed_country,
        publisher="Controller of Budget & National Treasury",
        title="Joint report",
        url="https://cob.go.ke/joint.pdf",
        meta={"publication_date": "2025-12-31"},
    )
    db_session.add_all(
        [
            budget_line(seed_entity, seed_fiscal_period, accepted),
            budget_line(seed_entity, seed_fiscal_period, checked, accepted=False),
            budget_line(seed_entity, seed_fiscal_period, joint),
        ]
    )
    db_session.commit()

    result = source(client)
    assert result["last_checked"] == "2026-01-01"
    assert result["last_updated"] is None
    assert result["status"] == "unknown"
    assert result["latest_accepted_edition"] == {
        "source_document_id": accepted.id,
        "title": accepted.title,
        "url": accepted.url,
        "coverage_period": seed_fiscal_period.label,
    }


@pytest.mark.parametrize(
    "days,expected",
    [
        (("2025-09-01", None), None),
        (("2025-09-01", "2025-09-01"), None),
        (("2025-09-01", "2025-08-01"), 0),
    ],
    ids=["unknown-order", "same-day", "verified-day-beats-registration"],
)
def test_multiple_audit_editions_in_the_same_period_require_known_unique_order(
    client, db_session, seed_country, seed_entity, seed_fiscal_period, days, expected
):
    docs = [
        document(
            db_session,
            seed_country,
            doc_type=DocumentType.AUDIT,
            publisher="Office of the Auditor-General",
            title=f"Accepted audit volume {index}",
            url=f"https://www.oagkenya.go.ke/volume-{index}.pdf",
            fetch_date=datetime(2025, 10, index + 1),
            meta={"publication_date": day},
        )
        for index, day in enumerate(days)
    ]
    # A publishable flag without a citation locator cannot establish audit coverage.
    unusable = document(
        db_session,
        seed_country,
        doc_type=DocumentType.AUDIT,
        publisher="OAG",
        title="Unlocatable report",
        url="https://www.oagkenya.go.ke/unlocatable.pdf",
        meta={"publication_date": "2025-11-01"},
    )
    db_session.add_all(
        Audit(
            entity_id=seed_entity.id,
            period_id=seed_fiscal_period.id,
            finding_text="The auditor recorded an expenditure without supporting records.",
            severity=Severity.WARNING,
            source_document_id=doc.id,
            page_ref="p.8" if doc is not unusable else None,
            publishable=True,
        )
        for doc in [*docs, unusable]
    )
    db_session.commit()

    result = source(client, "OAG")
    assert result["covers_through"] == seed_fiscal_period.label
    assert result["last_updated"] == "2025-09-01"
    edition = result["latest_accepted_edition"]
    if expected is None:
        assert edition is None
    else:
        selected = docs[expected]
        assert edition == {
            "source_document_id": selected.id,
            "title": selected.title,
            "url": selected.url,
            "coverage_period": seed_fiscal_period.label,
        }


@pytest.mark.parametrize(
    "url,meta",
    [
        ("https://centralbank.go.ke/reports/", {}),
        ("https://finance:secret@centralbank.go.ke/edition.pdf", {}),
        (
            "https://centralbank.go.ke/edition.pdf",
            {"national_debt_title_is_display_fallback": True},
        ),
        (
            "https://centralbank.go.ke/edition.pdf",
            {"source_classification": "test_fixture"},
        ),
    ],
)
def test_coverage_can_exist_without_an_exact_publishable_edition(
    client, db_session, seed_country, url, meta
):
    doc = document(
        db_session,
        seed_country,
        publisher="CBK",
        url=url,
        meta=meta,
    )
    db_session.add(
        DebtTimeline(
            year=2024,
            external=100,
            domestic=100,
            total=200,
            source_document_id=doc.id,
            publishable=True,
        )
    )
    db_session.commit()

    result = source(client, "CBK")
    assert result["covers_through"] == "2024"
    assert result["latest_accepted_edition"] is None


@pytest.mark.parametrize("flag", [False, 1, "true"])
def test_only_a_json_boolean_true_marks_a_title_as_a_display_fallback(
    client, db_session, seed_country, flag,
):
    doc = document(
        db_session, seed_country,
        publisher="CBK",
        title="CBK Annual Report",
        url="https://centralbank.go.ke/edition.pdf",
        meta={"national_debt_title_is_display_fallback": flag},
    )
    db_session.add(DebtTimeline(
        year=2024, external=100, domestic=100, total=200,
        source_document_id=doc.id, publishable=True,
    ))
    db_session.commit()

    assert source(client, "CBK")["latest_accepted_edition"]["source_document_id"] == doc.id


def test_cob_retained_coverage_does_not_make_its_catalogue_an_exact_edition(
    client, db_session, seed_country, seed_entity, seed_fiscal_period,
):
    catalogue = document(
        db_session, seed_country,
        url="https://cob.go.ke/reports/consolidated-county-budget-implementation-review-reports/",
        title="CoB county report catalogue",
    )
    db_session.add(budget_line(seed_entity, seed_fiscal_period, catalogue))
    db_session.commit()

    result = source(client)
    assert result["covers_through"] == seed_fiscal_period.label
    assert result["latest_accepted_edition"] is None


def test_current_period_cannot_borrow_an_older_accepted_document(
    client, db_session, seed_country
):
    older = document(
        db_session,
        seed_country,
        publisher="CBK",
        title="Central Bank Annual Report 2023",
        url="https://centralbank.go.ke/annual-report-2023.pdf",
        meta={"publication_date": "2024-06-01"},
    )
    newer = document(
        db_session,
        seed_country,
        publisher="CBK",
        title="Central Bank annual reports",
        url="https://centralbank.go.ke/annual-reports/",
    )
    db_session.add_all(
        DebtTimeline(
            year=year,
            external=100,
            domestic=100,
            total=200,
            source_document_id=doc.id,
            publishable=True,
        )
        for year, doc in [(2023, older), (2024, newer)]
    )
    db_session.commit()

    result = source(client, "CBK")
    assert result["covers_through"] == "2024"
    assert result["last_updated"] == "2024-06-01"
    assert result["latest_accepted_edition"] is None
