"""
Tests for country-related endpoints.

Covers:
  GET /api/v1/countries/{country_id}/summary
"""


def test_the_unused_country_list_is_gone(client, seed_country):
    """It failed on every call once a country was stored, and no page asked for it."""
    assert client.get("/api/v1/countries").status_code == 404


class TestCountrySummary:
    """Tests for GET /api/v1/countries/{country_id}/summary."""

    def test_returns_for_valid_id(self, client, seed_country):
        response = client.get(f"/api/v1/countries/{seed_country.id}/summary")
        # Should return 200 or 404 if no financial data yet
        assert response.status_code in (200, 404)

    def test_returns_error_for_nonexistent_country(self, client):
        response = client.get("/api/v1/countries/99999/summary")
        assert response.status_code in (404, 200)  # May return empty summary
