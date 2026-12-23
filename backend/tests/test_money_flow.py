"""
Tests for Follow the Money endpoints.

Covers:
  GET /api/v1/counties/{county_id}/money-flow?year=...
  GET /api/v1/audit/money-flow/national?year=...
"""

from datetime import datetime

import pytest
from models import Audit, BudgetLine, Entity, EntityType, FiscalPeriod, Severity


@pytest.fixture()
def seed_money_flow(db_session, seed_country, seed_source_doc):
    """Seed county with budget lines and audit findings for money-flow tests."""
    entity = Entity(
        id=20,
        country_id=seed_country.id,
        type=EntityType.COUNTY,
        canonical_name="Nakuru County",
        slug="nakuru",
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

    # Two budget lines
    bl1 = BudgetLine(
        entity_id=entity.id,
        period_id=fp.id,
        category="Health",
        subcategory="Primary Care",
        allocated_amount=10_000_000,
        actual_spent=7_000_000,
        committed_amount=9_000_000,
        currency="KES",
        source_document_id=seed_source_doc.id,
    )
    bl2 = BudgetLine(
        entity_id=entity.id,
        period_id=fp.id,
        category="Education",
        subcategory="ECDE",
        allocated_amount=5_000_000,
        actual_spent=4_500_000,
        committed_amount=4_800_000,
        currency="KES",
        source_document_id=seed_source_doc.id,
    )
    total = BudgetLine(
        entity_id=entity.id,
        period_id=fp.id,
        category="Total",
        allocated_amount=15_000_000,
        actual_spent=11_500_000,
        committed_amount=13_800_000,
        currency="KES",
        source_document_id=seed_source_doc.id,
    )
    db_session.add_all([total, bl1, bl2])
    db_session.flush()

    # Audit finding
    audit = Audit(
        entity_id=entity.id,
        period_id=fp.id,
        finding_text="Irregular procurement of medical supplies",
        severity=Severity.CRITICAL,
        amount=1_200_000,
        source_document_id=seed_source_doc.id,
        # Tier B (#137): a published finding cites a page.
        page_ref="p.409",
    )
    db_session.add(audit)
    db_session.commit()
    return entity, fp


class TestCountyMoneyFlow:
    """Tests for GET /api/v1/counties/{county_id}/money-flow."""

    def test_returns_waterfall(self, client, seed_money_flow):
        entity, fp = seed_money_flow
        response = client.get(f"/api/v1/counties/{entity.id}/money-flow?year=2024/25")
        assert response.status_code == 200
        data = response.json()

        assert data["county_id"] == entity.id
        assert data["county_name"] == "Nakuru County"
        assert data["fiscal_year"] == "2024/25"

        stages = data["stages"]
        assert len(stages) == 3

        # Stage names
        assert stages[0]["stage"] == "Allocated"
        assert stages[1]["stage"] == "Spent"
        assert stages[2]["stage"] == "Flagged"

        # Amounts
        assert stages[0]["amount"] == 15_000_000.0  # 10M + 5M
        assert stages[1]["amount"] == 11_500_000.0  # 7M + 4.5M
        assert stages[2]["amount"] is None  # audit amounts are not added up

        # Gap is now Allocated → Spent directly.
        assert stages[1]["gap_from_prev"] == 3_500_000.0  # 15M - 11.5M

        assert data["committed_amount"] is None
        assert data["commitment_status"] == "withheld"

        # Derived
        assert data["total_waste_estimate"] is None
        # efficiency = 11.5M / 15M * 100 = 76.67
        assert data["efficiency_score"] == pytest.approx(76.67, abs=0.01)

    @pytest.mark.parametrize(
        ("recorded", "status"), [(None, "unavailable"), (0, "withheld")],
    )
    def test_distinguishes_no_commitment_from_unverified_zero(
        self, client, db_session, seed_money_flow, seed_source_doc, recorded, status,
    ):
        entity, period = seed_money_flow
        db_session.query(BudgetLine).filter_by(entity_id=entity.id, period_id=period.id).update(
            {"committed_amount": recorded}
        )
        db_session.commit()
        response = client.get(f"/api/v1/counties/{entity.id}/money-flow?year=2024/25")
        assert response.status_code == 200
        data = response.json()
        assert data["committed_amount"] is None
        assert data["commitment_status"] == status
        assert data["stages"][0]["source_doc"] == seed_source_doc.url
        assert data["stages"][1]["amount"] == 11_500_000
        assert data["stages"][1]["gap_from_prev"] == 3_500_000

    def test_404_for_unknown_county(self, client):
        response = client.get("/api/v1/counties/9999/money-flow?year=2024/25")
        assert response.status_code == 404

    def test_missing_year_param(self, client, seed_money_flow):
        entity, _ = seed_money_flow
        response = client.get(f"/api/v1/counties/{entity.id}/money-flow")
        assert response.status_code == 422  # validation error

    def test_no_data_for_year(self, client, seed_money_flow):
        entity, _ = seed_money_flow
        response = client.get(f"/api/v1/counties/{entity.id}/money-flow?year=2020/21")
        assert response.status_code == 200
        data = response.json()
        assert data["committed_amount"] is None
        assert data["commitment_status"] == "unavailable"
        # All amounts should be None with data_unavailable flags
        for stage in data["stages"]:
            assert stage["amount"] is None
            assert stage.get("data_unavailable") is True


class TestNationalMoneyFlow:
    """Tests for GET /api/v1/audit/money-flow/national."""

    def test_returns_national_aggregate(self, client, seed_money_flow):
        response = client.get("/api/v1/audit/money-flow/national?year=2024/25")
        assert response.status_code == 200
        data = response.json()

        assert data["county_name"] == "National (All Counties)"
        assert data["county_count"] >= 1
        # 3-stage waterfall — see note in test_returns_waterfall above.
        assert len(data["stages"]) == 3
        assert [s["stage"] for s in data["stages"]] == ["Allocated", "Spent", "Flagged"]
        assert data["stages"][0]["amount"] == 15_000_000.0

    def test_missing_year_param(self, client):
        response = client.get("/api/v1/audit/money-flow/national")
        assert response.status_code == 422

    def test_no_counties_returns_404(self, client):
        """Without any county entities seeded, should return 404."""
        # Use a unique year that no other test has cached to avoid
        # cross-test cache contamination from any cache layer.
        response = client.get("/api/v1/audit/money-flow/national?year=1999/00")
        assert response.status_code == 404
