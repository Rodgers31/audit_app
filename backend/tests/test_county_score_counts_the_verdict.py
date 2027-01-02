"""The audit half of a county's money score is the auditor's own verdict."""
from datetime import datetime, timezone

import pytest

from models import (
    Audit, BudgetLine, DocumentType, Entity, EntityType, FiscalPeriod, Severity, SourceDocument,
)
from services.audit_accounts import county_years
from services.county_financial_health import scored_audit

pytestmark = pytest.mark.usefixtures("score_from_our_table")

STATUS = {"clean": "clean", "parts": "qualified", "wrong": "adverse", "unjudged": "disclaimer"}
FINDINGS_SAY = {
    "status": "qualified", "measurement_basis": "finding_severity",
    "source_period": "FY2024/25", "source_url": "https://oagkenya.go.ke/a.pdf", "absent_reason": None,
}


def test_every_county_is_scored_on_the_newest_list():
    newest = county_years()[0]
    assert len(newest["counties"]) == 47
    for key, row in newest["counties"].items():
        scored = scored_audit(FINDINGS_SAY, f"{key} County")
        assert scored["status"] == STATUS[row["verdict"]], key
        assert scored["measurement_basis"] == "auditor_verdict"
        assert scored["source_period"] == f"FY{newest['year']}"
        assert scored["source_url"], key


def test_a_county_missing_from_the_list_goes_by_its_findings():
    assert scored_audit(FINDINGS_SAY, "Atlantis County") == FINDINGS_SAY


@pytest.fixture
def county(db_session, seed_country, seed_source_doc):
    def add(name, slug, severity):
        entity = Entity(country_id=seed_country.id, type=EntityType.COUNTY, canonical_name=name, slug=slug)
        audited = FiscalPeriod(country_id=seed_country.id, label="FY2024/25",
                               start_date=datetime(2024, 7, 1), end_date=datetime(2025, 6, 30))
        spent = FiscalPeriod(country_id=seed_country.id, label="FY2025/26",
                             start_date=datetime(2025, 7, 1), end_date=datetime(2026, 6, 30))
        report = SourceDocument(
            country_id=seed_country.id, title="Auditor-General county report",
            meta={"extraction_stats": {"volume_kind": "executives"}},
            publisher="Office of the Auditor-General", url="https://oagkenya.go.ke/report.pdf",
            fetch_date=datetime(2026, 9, 1, tzinfo=timezone.utc), doc_type=DocumentType.AUDIT)
        db_session.add_all([entity, audited, spent, report])
        db_session.flush()
        db_session.add(BudgetLine(
            entity_id=entity.id, period_id=spent.id, source_document_id=seed_source_doc.id,
            category="Total", allocated_amount=10_000_000, actual_spent=8_000_000, currency="KES", page_ref="p.42"))
        db_session.add(Audit(
            entity_id=entity.id, period_id=audited.id, source_document_id=report.id,
            finding_text="Unsupported expenditure", severity=severity, page_ref="p.7",
            publishable=True, audit_year=2025))
        db_session.flush()
    return add


@pytest.mark.parametrize("name, slug, severity, points", [
    ("Makueni County", "makueni-county", Severity.WARNING, 100.0),  # the only clean one
    ("Mombasa County", "mombasa-county", Severity.CRITICAL, 60.0),  # problems in parts
])
def test_the_page_and_the_list_score_the_verdict_not_the_finding(client, county, name, slug, severity, points):
    county(name, slug, severity)
    health = client.get(f"/api/v1/counties/{slug}/comprehensive").json()["financial_health"]
    part = next(row for row in health["components"] if row["name"] == "audit_opinion")
    assert (part["score"], part["measurement_basis"], part["source_period"]) == (points, "auditor_verdict", "FY2024/25")
    # Three parts of the four points are the verdict, one is spending 80% of the budget.
    assert health["score"] == round((points * 3 + 80) / 4, 1)
    listed = next(row for row in client.get("/api/v1/counties").json() if row["name"] == name.replace(" County", ""))
    assert (listed["financial_health"]["score"], listed["financial_health"]["letter"]) == (health["score"], health["letter"])
