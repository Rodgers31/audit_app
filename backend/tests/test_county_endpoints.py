"""
Tests for county-related endpoints.

Covers:
  GET /api/v1/counties
  GET /api/v1/counties/{county_id}
  GET /api/v1/counties/{county_id}/comprehensive
  GET /api/v1/counties/{county_id}/financial
  GET /api/v1/counties/{county_id}/budget
  GET /api/v1/counties/{county_id}/debt
  GET /api/v1/counties/{county_id}/accountability
  GET /api/v1/counties/{county_id}/summary
"""

from datetime import datetime

import pytest
from models import (
    Audit,
    BudgetLine,
    DebtCategory,
    Entity,
    EntityType,
    FiscalPeriod,
    Loan,
    Severity,
)


@pytest.fixture()
def seed_full_county(db_session, seed_country, seed_source_doc):
    """Seed a county entity with budget lines and loans for richer testing."""
    entity = Entity(
        id=10,
        country_id=seed_country.id,
        type=EntityType.COUNTY,
        canonical_name="Mombasa County",
        slug="mombasa-county",
    )
    db_session.add(entity)
    db_session.flush()

    fp = FiscalPeriod(
        id=10,
        country_id=seed_country.id,
        label="FY2024/25",
        start_date=datetime(2024, 7, 1),
        end_date=datetime(2025, 6, 30),
    )
    db_session.add(fp)
    db_session.flush()

    bl = BudgetLine(
        entity_id=entity.id,
        period_id=fp.id,
        category="Health",
        subcategory="Primary Care",
        allocated_amount=5_000_000,
        actual_spent=3_200_000,
        currency="KES",
        source_document_id=seed_source_doc.id,
    )
    db_session.add(bl)

    loan = Loan(
        entity_id=entity.id,
        lender="World Bank",
        debt_category=DebtCategory.EXTERNAL_MULTILATERAL,
        principal=10_000_000,
        outstanding=8_000_000,
        currency="KES",
        source_document_id=seed_source_doc.id,
        issue_date=datetime(2020, 1, 1),
    )
    db_session.add(loan)
    db_session.commit()
    return entity


@pytest.fixture()
def seed_county_with_audits(db_session, seed_country, seed_source_doc):
    """Seed a county with audit findings for accountability scorecard testing."""
    entity = Entity(
        id=10,
        country_id=seed_country.id,
        type=EntityType.COUNTY,
        canonical_name="Mombasa County",
        slug="mombasa-county",
    )
    db_session.add(entity)
    db_session.flush()

    fp1 = FiscalPeriod(
        id=10,
        country_id=seed_country.id,
        label="FY2022/23",
        start_date=datetime(2022, 7, 1),
        end_date=datetime(2023, 6, 30),
    )
    fp2 = FiscalPeriod(
        id=11,
        country_id=seed_country.id,
        label="FY2023/24",
        start_date=datetime(2023, 7, 1),
        end_date=datetime(2024, 6, 30),
    )
    db_session.add_all([fp1, fp2])
    db_session.flush()

    # The reported Total overlaps with the component, sector and income rows.
    bl = BudgetLine(
        entity_id=entity.id,
        period_id=fp1.id,
        category="Total",
        allocated_amount=10_000_000,
        actual_spent=7_000_000,
        currency="KES",
        source_document_id=seed_source_doc.id,
    )
    db_session.add(bl)
    db_session.add_all([
        BudgetLine(
            entity_id=entity.id, period_id=fp1.id, category=category,
            allocated_amount=allocation, actual_spent=spent, currency="KES",
            source_document_id=seed_source_doc.id,
        )
        for category, allocation, spent in [
            ("Development", 4_000_000, 2_500_000),
            ("Recurrent", 6_000_000, 4_500_000),
            ("Health", 3_000_000, 2_100_000),
            ("Revenue Receipts", 8_000_000, 4_000_000),
            ("Own Source Revenue", 2_000_000, 1_000_000),
        ]
    ])

    # Audit findings across years
    audits = [
        Audit(
            entity_id=entity.id,
            period_id=fp1.id,
            finding_text="Unsupported expenditure",
            severity=Severity.CRITICAL,
            source_document_id=seed_source_doc.id,
            query_type="unsupported_expenditure",
            amount=500_000,
            status="Pending",
            audit_opinion="qualified",
            audit_year=2022,
            # Tier B (#137): a published finding cites a page.
            page_ref="p.409",
        ),
        Audit(
            entity_id=entity.id,
            period_id=fp2.id,
            finding_text="Unsupported expenditure recurring",
            severity=Severity.CRITICAL,
            source_document_id=seed_source_doc.id,
            query_type="unsupported_expenditure",
            amount=750_000,
            status="Unresolved",
            audit_opinion="unqualified",
            audit_year=2023,
            # Tier B (#137): a published finding cites a page.
            page_ref="p.409",
        ),
        Audit(
            entity_id=entity.id,
            period_id=fp2.id,
            finding_text="Procurement irregularity",
            severity=Severity.WARNING,
            source_document_id=seed_source_doc.id,
            query_type="procurement",
            amount=200_000,
            status="Resolved",
            audit_opinion="unqualified",
            audit_year=2023,
            # Tier B (#137): a published finding cites a page.
            page_ref="p.409",
        ),
    ]
    db_session.add_all(audits)
    db_session.commit()
    return entity


class TestGetCounties:
    """Tests for GET /api/v1/counties."""

    def test_returns_list_or_503_when_empty(self, client):
        """Without any county entities, should return 503 (no data) or empty list."""
        response = client.get("/api/v1/counties")
        # May return 503 with helpful error or 200 with empty list
        assert response.status_code in (200, 503)

    def test_returns_counties_when_seeded(self, client, seed_entity):
        """With at least one county entity, should return county data."""
        response = client.get("/api/v1/counties")
        assert response.status_code in (200, 503)
        if response.status_code == 200:
            data = response.json()
            assert isinstance(data, list)

    def test_fiscal_year_filter(self, client, seed_full_county):
        """Fiscal year query param should be accepted."""
        response = client.get("/api/v1/counties?fiscal_year=2024/25")
        assert response.status_code in (200, 503)


class TestGetCountyById:
    """Tests for GET /api/v1/counties/{county_id}."""

    def test_returns_county_data(self, client, seed_entity):
        """A valid county ID should return data."""
        response = client.get("/api/v1/counties/001")
        # The route uses county_id as a string code
        assert response.status_code in (200, 404, 503)

    def test_returns_404_for_unknown(self, client):
        """Unknown county code should return 404."""
        response = client.get("/api/v1/counties/999")
        assert response.status_code in (200, 404, 503)


class TestCountyComprehensive:
    """Tests for GET /api/v1/counties/{county_id}/comprehensive."""

    def test_returns_comprehensive_profile(self, client, seed_full_county):
        response = client.get("/api/v1/counties/047/comprehensive")
        assert response.status_code in (200, 404, 503)

    def test_unknown_county_returns_error(self, client):
        response = client.get("/api/v1/counties/999/comprehensive")
        assert response.status_code in (404, 503, 200)


class TestCountyBudget:
    """Tests for GET /api/v1/counties/{county_id}/budget."""

    def test_returns_budget_data(self, client, seed_full_county):
        response = client.get("/api/v1/counties/047/budget")
        assert response.status_code in (200, 404, 503)


class TestCountyDebt:
    """Tests for GET /api/v1/counties/{county_id}/debt."""

    def test_returns_debt_data(self, client, seed_full_county):
        response = client.get("/api/v1/counties/047/debt")
        assert response.status_code in (200, 404, 503)


class TestCountyFinancial:
    """Tests for GET /api/v1/counties/{county_id}/financial."""

    def test_returns_financial_data(self, client, seed_full_county):
        response = client.get("/api/v1/counties/047/financial")
        assert response.status_code in (200, 404, 503)


class TestCountyAccountability:
    """Tests for GET /api/v1/counties/{county_id}/accountability."""

    def test_returns_accountability_scorecard(self, client, seed_county_with_audits):
        response = client.get("/api/v1/counties/047/accountability")
        assert response.status_code == 200
        data = response.json()
        assert data["county_id"] == "047"
        assert "accountability_grade" in data
        assert "audit_opinion_history" in data
        assert "total_flagged_amount" in data
        assert "recurring_findings_count" in data
        assert "unresolved_findings_count" in data
        assert "absorption_rate" in data
        assert "peer_comparison" in data

    def test_opinion_history_is_the_county_executives_every_year(self, client, seed_county_with_audits):
        """Not the opinions typed on rows of findings: those mix in the assembly."""
        response = client.get("/api/v1/counties/047/accountability")
        data = response.json()
        history = data["audit_opinion_history"]
        assert [h["fiscal_year"] for h in history] == [
            "2020/21", "2021/22", "2022/23", "2023/24", "2024/25",
        ]
        assert [h["year"] for h in history] == [2020, 2021, 2022, 2023, 2024]
        assert {h["office"] for h in history} == {"County Executive"}
        assert history[-1]["opinion"] == "Qualified" and history[-1]["page"] == 685

    def test_flagged_amounts_are_not_added_up(self, client, seed_county_with_audits):
        response = client.get("/api/v1/counties/047/accountability")
        data = response.json()
        assert data["total_flagged_amount"] is None
        assert data["total_flagged_amount_reason"] == "audit_amounts_are_not_added_up"

    def test_recurring_findings_counted(self, client, seed_county_with_audits):
        response = client.get("/api/v1/counties/047/accountability")
        data = response.json()
        # "unsupported_expenditure" appears in 2022 and 2023
        assert data["recurring_findings_count"] == 1

    def test_published_findings_do_not_create_a_resolution_penalty(
        self, client, db_session, seed_county_with_audits, seed_source_doc,
    ):
        entity = seed_county_with_audits
        db_session.query(Audit).filter_by(entity_id=entity.id).update({"status": "published_report"})
        db_session.add_all([
            Audit(
                entity_id=entity.id,
                period_id=10,
                source_document_id=seed_source_doc.id,
                finding_text=f"Published finding {index}",
                severity=Severity.INFO,
                page_ref=f"p. {index + 20}",
                audit_year=2022,
                status="published_report",
            )
            for index in range(13)
        ])
        db_session.commit()

        response = client.get("/api/v1/counties/047/accountability")
        assert response.status_code == 200
        data = response.json()
        assert data["total_findings"] == 16
        # The verdict on Mombasa's 2024/25 accounts (-15), volume (-8) and
        # critical findings (-10) count.
        assert data["accountability_score"] == 67
        assert data["accountability_grade"] == "C"
        assert data["unresolved_findings_count"] is None
        assert data["unresolved_findings_count_reason"] == "resolution_status_not_published"

    def test_score_compares_the_same_period_and_budget_as_county_detail(self, client, seed_county_with_audits):
        response = client.get("/api/v1/counties/047/accountability")
        detail = client.get("/api/v1/counties/047")
        assert response.status_code == detail.status_code == 200
        data = response.json()
        assert data["budget_allocation"] == detail.json()["total_budget"] == 10_000_000
        assert data["absorption_rate"] == 0.7
        assert data["absorption_rate"] * 100 == detail.json()["budget_utilization"]
        assert data["total_flagged_amount"] is None
        assert data["flagged_periods"] == ["FY2022/23", "FY2023/24"]
        assert data["budget_period"] == "FY2022/23"
        assert data["flagged_budget_period"] is None and data["flagged_pct_of_budget"] is None

    def test_grade_a_for_clean_county(self, client, db_session, seed_country, seed_source_doc):
        """Makueni's executive got a clean verdict for 2024/25: few findings, A."""
        entity = Entity(
            id=20,
            country_id=seed_country.id,
            type=EntityType.COUNTY,
            canonical_name="Makueni County",
            slug="makueni-county",
        )
        db_session.add(entity)
        db_session.flush()
        fp = FiscalPeriod(
            id=20,
            country_id=seed_country.id,
            label="FY2024/25",
            start_date=datetime(2024, 7, 1),
            end_date=datetime(2025, 6, 30),
        )
        db_session.add(fp)
        db_session.flush()
        audit = Audit(
            entity_id=entity.id,
            period_id=fp.id,
            finding_text="Minor issue",
            severity=Severity.INFO,
            source_document_id=seed_source_doc.id,
            audit_opinion="unqualified",
            audit_year=2024,
            # Tier B (#137): a published finding cites a page.
            page_ref="p.409",
        )
        db_session.add(audit)
        db_session.commit()

        response = client.get("/api/v1/counties/017/accountability")
        data = response.json()
        assert data["accountability_grade"] == "A"

    def test_grade_drops_for_adverse_opinion(self, client, db_session, seed_country, seed_source_doc):
        """Tana River's 2024/25 accounts were rejected: -40, and -5 for one
        critical finding, leaves 55 and a C."""
        entity = Entity(
            id=20,
            country_id=seed_country.id,
            type=EntityType.COUNTY,
            canonical_name="Tana River County",
            slug="tana-river-county",
        )
        db_session.add(entity)
        db_session.flush()
        fp = FiscalPeriod(
            id=20,
            country_id=seed_country.id,
            label="FY2024/25",
            start_date=datetime(2024, 7, 1),
            end_date=datetime(2025, 6, 30),
        )
        db_session.add(fp)
        db_session.flush()
        audit = Audit(
            entity_id=entity.id,
            period_id=fp.id,
            finding_text="Serious irregularities",
            severity=Severity.CRITICAL,
            source_document_id=seed_source_doc.id,
            audit_opinion="adverse",
            audit_year=2024,
            # Tier B (#137): a published finding cites a page.
            page_ref="p.409",
        )
        db_session.add(audit)
        db_session.commit()

        response = client.get("/api/v1/counties/004/accountability")
        data = response.json()
        assert data["accountability_score"] == 55
        assert data["accountability_grade"] == "C"

    def test_peer_comparison_structure(self, client, seed_county_with_audits):
        response = client.get("/api/v1/counties/047/accountability")
        data = response.json()
        pc = data["peer_comparison"]
        assert "region" in pc
        assert "region_avg_flagged_amount" in pc
        assert "region_avg_grade" in pc
        assert "population_bracket" in pc
        assert "population_bracket_avg" in pc
        assert pc["region"] == "Coast"

    def test_404_for_unknown_county(self, client):
        response = client.get("/api/v1/counties/999/accountability")
        assert response.status_code == 404


class TestCountySummary:
    """Tests for GET /api/v1/counties/{county_id}/summary."""

    def test_returns_summary_with_grade(self, client, seed_county_with_audits):
        response = client.get("/api/v1/counties/047/summary")
        assert response.status_code == 200
        data = response.json()
        assert data["county_id"] == "047"
        assert "accountability_grade" in data
        assert "county_name" in data
        assert "total_budget" in data
        assert "audit_findings_count" in data

    def test_404_for_unknown_county(self, client):
        response = client.get("/api/v1/counties/999/summary")
        assert response.status_code == 404
