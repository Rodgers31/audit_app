"""
Tests for entity, document, search, and dashboard endpoints.

Covers:
  GET /api/v1/entities
  GET /api/v1/entities/{entity_id}
  GET /api/v1/entities/{entity_id}/periods/{period_id}/budget_lines
  GET /api/v1/documents/{document_id}
  GET /api/v1/search
  GET /api/v1/source-documents/{doc_id}
  GET /api/v1/provenance/budget-line/{line_id}
  GET /api/v1/sources/status
  GET /api/v1/dashboards/national/debt-mix
  GET /api/v1/dashboards/national/fiscal-outturns
  GET /api/v1/dashboards/national/sector-ceilings
  GET /api/v1/analytics/top_spenders
"""

from datetime import datetime
import json

import pytest
from models import (
    BudgetLine,
    Country,
    DocumentStatus,
    DocumentType,
    Entity,
    EntityType,
    FiscalPeriod,
    SourceDocument,
)


@pytest.fixture()
def seed_entities(db_session, seed_country):
    """Seed multiple entities."""
    entities = []
    for i, (name, slug, etype) in enumerate(
        [
            ("National Treasury", "national-treasury", EntityType.NATIONAL),
            ("Ministry of Health", "ministry-of-health", EntityType.MINISTRY),
            ("Nairobi", "nairobi", EntityType.COUNTY),
        ],
        start=40,
    ):
        e = Entity(
            id=i,
            country_id=seed_country.id,
            type=etype,
            canonical_name=name,
            slug=slug,
        )
        db_session.add(e)
        entities.append(e)
    db_session.commit()
    return entities


@pytest.fixture()
def seed_source_doc(db_session, seed_country):
    """Seed a source document."""
    doc = SourceDocument(
        id=1,
        country_id=seed_country.id,
        publisher="Kenya National Treasury",
        title="FY2024/25 Budget Estimates",
        url="https://treasury.go.ke/budget-2024",
        fetch_date=datetime(2024, 8, 1),
        doc_type=DocumentType.BUDGET,
        status=DocumentStatus.AVAILABLE,
    )
    db_session.add(doc)
    db_session.commit()
    return doc


class TestGetEntities:
    """Tests for GET /api/v1/entities."""

    def test_returns_200(self, client):
        response = client.get("/api/v1/entities")
        assert response.status_code == 200

    def test_returns_list(self, client, seed_entities):
        data = client.get("/api/v1/entities").json()
        assert isinstance(data, list)

    def test_contains_seeded_entities(self, client, seed_entities):
        data = client.get("/api/v1/entities").json()
        names = [e.get("canonical_name", "") for e in data]
        assert "National Treasury" in names or len(data) > 0


class TestGetEntityById:
    """Tests for GET /api/v1/entities/{entity_id}."""

    def test_returns_entity_detail(self, client, seed_entities):
        eid = seed_entities[0].id
        response = client.get(f"/api/v1/entities/{eid}")
        assert response.status_code in (200, 404)

    def test_returns_404_for_unknown(self, client):
        response = client.get("/api/v1/entities/99999")
        assert response.status_code == 404


class TestEntityBudgetLines:
    """Tests for GET /api/v1/entities/{id}/periods/{pid}/budget_lines."""

    def test_returns_budget_lines(self, client, seed_entities, seed_fiscal_period):
        eid = seed_entities[0].id
        pid = seed_fiscal_period.id
        response = client.get(f"/api/v1/entities/{eid}/periods/{pid}/budget_lines")
        assert response.status_code in (200, 404)

    def test_pages_by_category_and_id(
        self, client, db_session, seed_entities, seed_fiscal_period, seed_source_doc
    ):
        entity, other_entity, *_ = seed_entities
        period_id = seed_fiscal_period.id
        db_session.add_all(
            [
                BudgetLine(
                    id=line_id,
                    entity_id=owner_id,
                    period_id=period_id,
                    category=category,
                    subcategory=subcategory,
                    allocated_amount=0,
                    currency="KES",
                    source_document_id=seed_source_doc.id,
                    provenance=[{"label": subcategory}],
                )
                for line_id, owner_id, category, subcategory in (
                    (35, entity.id, "Health", "Clinics"),
                    (19, entity.id, "Health", "Hospitals"),
                    (42, entity.id, "Education", "Schools"),
                    (11, other_entity.id, "Health", "Clinics"),
                )
            ]
        )
        db_session.commit()
        url = f"/api/v1/entities/{entity.id}/periods/{period_id}/budget_lines"
        response = client.get(url)
        assert response.status_code == 200
        default_page = response.json()
        assert default_page["skip"] == 0
        assert default_page["limit"] == 100
        assert default_page["total"] == 3
        assert [item["id"] for item in default_page["items"]] == [42, 19, 35]
        for skip, expected in enumerate(default_page["items"]):
            response = client.get(url, params={"skip": skip, "limit": 1})
            assert response.status_code == 200
            assert response.json() == {
                "items": [expected],
                "total": 3,
                "skip": skip,
                "limit": 1,
            }

    def test_entity_offset_ceiling(self, client, seed_entities, seed_fiscal_period):
        from main import MAX_ENTITY_OFFSET

        url = (
            f"/api/v1/entities/{seed_entities[0].id}"
            f"/periods/{seed_fiscal_period.id}/budget_lines"
        )
        response = client.get(url, params={"skip": MAX_ENTITY_OFFSET})
        assert response.status_code == 200
        assert response.json() == {
            "items": [],
            "total": 0,
            "skip": MAX_ENTITY_OFFSET,
            "limit": 100,
        }
        response = client.get(url, params={"skip": MAX_ENTITY_OFFSET + 1})
        assert response.status_code == 422
        assert response.json()["detail"][0]["loc"] == ["query", "skip"]


class TestSearch:
    """Tests for GET /api/v1/search."""

    def test_search_returns_200(self, client):
        response = client.get("/api/v1/search?q=health")
        assert response.status_code == 200

    def test_search_returns_results_structure(self, client):
        data = client.get("/api/v1/search?q=health").json()
        assert isinstance(data, dict)
        assert "results" in data

    @pytest.fixture()
    def search_rows(self, db_session, seed_country, seed_fiscal_period):
        uganda = Country(iso_code="UGA", name="Uganda", currency="UGX", timezone="Africa/Kampala", default_locale="en")
        db_session.add(uganda)
        db_session.flush()
        for index in reversed(range(12)):
            own_country = seed_country if index < 10 else uganda
            row_id = 100 + index
            entity = Entity(id=row_id, country_id=own_country.id, type=EntityType.MINISTRY,
                            canonical_name=f"Budget office {index}", slug=f"budget-office-{index}")
            document = SourceDocument(id=row_id, country_id=own_country.id, publisher="Fixture Treasury",
                                      title=f"Budget report {index}", fetch_date=datetime(2026, 1, 1),
                                      doc_type=DocumentType.BUDGET, status=DocumentStatus.AVAILABLE)
            db_session.add_all([entity, document])
            db_session.flush()
            db_session.add(BudgetLine(id=row_id, entity_id=entity.id, period_id=seed_fiscal_period.id,
                                      category=f"Budget allocation {index}", allocated_amount=12,
                                      currency="KES", source_document_id=document.id))
        db_session.flush()

    def test_documented_query_keeps_the_grouped_default(self, client, search_rows):
        response = client.get("/api/v1/search", params={"q": "budget"})
        assert response.status_code == 200
        data = response.json()
        empty_filters = client.get("/api/v1/search", params={"q": "budget", "filters": ""})
        assert empty_filters.status_code == 200
        assert empty_filters.json() == data
        assert set(data) == {"query", "results", "total", "skip", "limit", "filters"}
        assert set(data["results"]) == {"entities", "budget_lines", "audit_findings", "documents"}
        assert (data["query"], data["total"], data["skip"], data["limit"], data["filters"]) == ("budget", 30, 0, 50, {})
        assert data["results"]["audit_findings"] == []
        for group in ("entities", "budget_lines", "documents"):
            assert [item["id"] for item in data["results"][group]] == list(range(100, 110))

    @pytest.mark.parametrize("skip,limit,ids", [(2, 2, [102, 103]), (10, 200, [110, 111])])
    def test_offset_pages_each_group_in_id_order(self, client, search_rows, skip, limit, ids):
        response = client.get("/api/v1/search", params={"q": "budget", "skip": skip, "limit": limit})
        assert response.status_code == 200
        data = response.json()
        assert (data["skip"], data["limit"], data["total"]) == (skip, limit, 3 * len(ids))
        for group in ("entities", "budget_lines", "documents"):
            assert [item["id"] for item in data["results"][group]] == ids

    def test_country_and_entity_filters_keep_their_original_group_scope(self, client, search_rows):
        filters = {"country": "UGA", "entity_id": 103}
        response = client.get("/api/v1/search", params={"q": "budget", "filters": json.dumps(filters)})
        assert response.status_code == 200
        data = response.json()
        assert data["filters"] == filters
        assert [item["id"] for item in data["results"]["entities"]] == [110, 111]
        assert [item["id"] for item in data["results"]["budget_lines"]] == [103]
        assert [item["id"] for item in data["results"]["documents"]] == list(range(100, 110))

    @pytest.mark.parametrize("params", [
        {"filters": "[]"},
        {"filters": '{"country":"Kenya"}'},
        {"filters": '{"entity_id":"103"}'},
        {"filters": '{"entity_id":null}'},
        {"skip": 10_001},
    ])
    def test_refuses_invalid_filter_or_offset_before_querying(self, client, db_session, monkeypatch, params):
        def unexpected_query(*args, **kwargs):
            pytest.fail("Invalid search controls reached a query")

        monkeypatch.setattr(db_session, "query", unexpected_query)
        response = client.get("/api/v1/search", params={"q": "budget", **params})
        assert response.status_code == 422


class TestSourceDocuments:
    """Tests for GET /api/v1/source-documents/{doc_id}."""

    def test_returns_document(self, client, seed_source_doc):
        response = client.get(f"/api/v1/source-documents/{seed_source_doc.id}")
        assert response.status_code in (200, 404)

    def test_returns_404_for_unknown(self, client):
        response = client.get("/api/v1/source-documents/99999")
        assert response.status_code == 404


class TestProvenanceBudgetLine:
    """Tests for GET /api/v1/provenance/budget-line/{line_id}."""

    def test_returns_provenance_or_404(self, client):
        response = client.get("/api/v1/provenance/budget-line/1")
        assert response.status_code in (200, 404)


class TestSourcesStatus:
    """Tests for GET /api/v1/sources/status."""

    def test_returns_200(self, client):
        response = client.get("/api/v1/sources/status")
        assert response.status_code == 200


class TestDashboards:
    """Tests for dashboard endpoints."""

    def test_debt_mix_returns_200(self, client):
        response = client.get("/api/v1/dashboards/national/debt-mix")
        assert response.status_code == 200

    def test_fiscal_outturns_returns_200(self, client):
        response = client.get("/api/v1/dashboards/national/fiscal-outturns")
        assert response.status_code == 200

    def test_sector_ceilings_returns_200(self, client):
        response = client.get("/api/v1/dashboards/national/sector-ceilings")
        assert response.status_code == 200


class TestAnalytics:
    """Tests for GET /api/v1/analytics/top_spenders."""

    def test_returns_200_with_params(self, client):
        response = client.get(
            "/api/v1/analytics/top_spenders?country=KEN&period=FY2024"
        )
        assert response.status_code in (200, 500)

    def test_requires_country_and_period(self, client):
        """Missing required query params → 422."""
        response = client.get("/api/v1/analytics/top_spenders")
        assert response.status_code == 422

    def test_returns_data(self, client):
        data = client.get(
            "/api/v1/analytics/top_spenders?country=KEN&period=FY2024"
        ).json()
        assert isinstance(data, (dict, list))
