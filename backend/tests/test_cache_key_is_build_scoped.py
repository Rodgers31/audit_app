"""A cache entry written by one build must never be served by another.

Follow-up to issue #184. Making the four model-returning endpoints cacheable
introduced a risk that did not exist while they were silently uncached: the
cached value is a **dict**, which FastAPI re-validates against
``response_model`` on the way out. Redis outlives a deploy, so a build that
changes one of those models can read an entry written by the previous build.

OBSERVED on this branch before the fix, by planting an entry under the live
cache key of ``/api/v1/economic/population/latest``:

* entry missing a field that is REQUIRED in the new build  → **500**
* entry whose field has the wrong TYPE                     → **500**
* entry missing a field that is OPTIONAL in the new build  → **200 with a
  silently wrong body** — ``source`` came back ``null`` for a figure that has
  a source.

The third is the dangerous one. It does not fail; it publishes a false
provenance claim, and it keeps doing so until the entry's TTL runs out (up to
an hour for ``population/latest``, twelve for some others).

The fix scopes every key to the build that wrote it, inside ``RedisCache`` so
that all three ``cached`` decorators in this codebase get it without any of
them having to remember.
"""

from __future__ import annotations

import json
from datetime import datetime
from types import SimpleNamespace

import httpx
import pytest

from models import DocumentType, PopulationData, SourceDocument
from seeding.observations import worldbank_observations
from services.receipt_store import LocalReceiptStore
from services.response_receipts import persist_receipt
from tests.test_model_responses_are_cacheable import FakeRedisClient

URL = "/api/v1/economic/population/latest"
SEEDED_POPULATION = 50_123_456
YEAR = 2019


@pytest.fixture()
def sourced_population(db_session, seed_country, tmp_path):
    """Link a synthetic observation to the exact bytes used by the reader."""
    indicator = "SP.POP.TOTL"
    release = "2020-01-15"
    receipt_client = SimpleNamespace(receipt_store=LocalReceiptStore(tmp_path))
    response = httpx.Response(
        200,
        request=httpx.Request(
            "GET",
            f"https://api.worldbank.org/v2/country/KEN/indicator/{indicator}?date={YEAR}&format=json",
        ),
        json=[
            {
                "page": 1,
                "pages": 1,
                "total": 1,
                "sourceid": "2",
                "lastupdated": release,
            },
            [
                {
                    "countryiso3code": "KEN",
                    "country": {"id": "KE"},
                    "indicator": {"id": indicator},
                    "date": str(YEAR),
                    "value": SEEDED_POPULATION,
                }
            ],
        ],
    )
    [observation] = worldbank_observations(
        response,
        receipt_client,
        indicator=indicator,
        measure="total_population",
        unit="persons",
        raw_unit="persons",
        quantum="1",
        basis="annual_population_estimate",
        identity_dimensions={"dataset": "2", "release": release},
    ).evidence[YEAR]
    receipt = observation["_response_receipt"]
    source = SourceDocument(
        country_id=seed_country.id,
        publisher="World Bank",
        title="World Bank World Development Indicators",
        url=f"https://data.worldbank.org/indicator/{indicator}?locations=KE",
        fetch_date=datetime.fromisoformat(receipt["acquired_at"]),
        doc_type=DocumentType.OTHER,
    )
    db_session.add(source)
    db_session.flush()
    extraction = persist_receipt(
        db_session, source, receipt, extractor="world-bank-population-v1"
    )
    proof = {
        "source_document_id": source.id,
        "extraction_id": extraction.id,
        "digest": receipt["digest"],
        "locator": observation["locator"],
        "value": SEEDED_POPULATION,
        "release": release,
    }
    return PopulationData(
        entity_id=None,
        year=YEAR,
        total_population=SEEDED_POPULATION,
        source_document_id=source.id,
        extraction_id=extraction.id,
        source_hash=receipt["digest"],
        meta={
            "world_bank_population_v1": {
                "release": release,
                "fields": {"total_population": proof},
            }
        },
    )


@pytest.fixture(params=["sourced", "missing_source"])
def current_population(request, db_session):
    if request.param == "sourced":
        row = request.getfixturevalue("sourced_population")
    else:
        row = PopulationData(
            entity_id=None, year=YEAR, total_population=SEEDED_POPULATION
        )
    db_session.add(row)
    db_session.commit()
    return row


@pytest.fixture()
def cache_with_client():
    """Point the real cache at a serialising client."""
    import cache.redis_cache as rc

    fake = FakeRedisClient()
    original_client = rc.cache.client
    original_namespace = getattr(rc.cache, "namespace", None)
    rc.cache.client = fake
    rc.cache._memory_cache.clear()
    try:
        yield rc.cache, fake
    finally:
        rc.cache.client = original_client
        if original_namespace is not None:
            rc.cache.namespace = original_namespace
        rc.cache._memory_cache.clear()


#: Pre-deploy entries in the three shapes observed above. Each is a body the
#: PREVIOUS build could legitimately have written and the current one cannot
#: safely serve.
STALE_ENTRIES = {
    "wrong_value": {"population": 111, "year": 1900, "source": "STALE", "updated_at": None},
    "missing_optional_field": {"population": 111, "year": 1900},
    "wrong_type": {"population": "not-a-number", "year": 1900, "source": "STALE"},
}


class TestABuildDoesNotReadAnotherBuildsEntries:
    @pytest.mark.parametrize("shape", sorted(STALE_ENTRIES))
    def test_a_previous_builds_entry_is_not_served(
        self, client, cache_with_client, current_population, shape
    ):
        cache, fake = cache_with_client

        # ── build A: warm the endpoint so we learn the real key ──────────
        cache.namespace = "build-A"
        warm = client.get(URL)
        assert warm.status_code == 200, warm.text
        expected = warm.json()
        assert expected["population"] == SEEDED_POPULATION
        assert expected["year"] == YEAR
        source = current_population.source_document
        if source is None:
            assert expected["source"] is None
            assert expected.get("source_evidence") is None
        elif "source_evidence" in expected:
            assert expected["source"] == source.publisher
            evidence = expected["source_evidence"]
            assert evidence is not None
            assert evidence["title"] == source.title
            assert evidence["url"] == source.url
            assert evidence["sha256"] == current_population.source_hash
            assert evidence["locator"] == "$[1][0].value"
        else:
            assert expected["source"] == source.title
        assert fake.store, "nothing was cached; this test would prove nothing"
        key = next(iter(fake.store))

        # Plant what the previous build had written under that exact key.
        planted = json.dumps(STALE_ENTRIES[shape])
        fake.store[key] = planted

        # POSITIVE CONTROL. The planted entry must genuinely be reachable
        # within its own build, or "build B ignored it" would be vacuous.
        still_a = client.get(URL)
        assert still_a.content != warm.content or still_a.status_code != 200, (
            "the planted entry was never read back even by the build that "
            "wrote it, so this test cannot show that a LATER build ignores it"
        )

        # ── build B: a deploy. The entry is still physically in Redis. ───
        cache.namespace = "build-B"
        after_deploy = client.get(URL)

        assert after_deploy.status_code == 200, (
            f"a {shape} entry from the previous build broke the endpoint "
            f"({after_deploy.status_code}); it must be ignored, not served"
        )
        body = after_deploy.json()
        assert body["population"] == SEEDED_POPULATION, (
            f"the new build served the previous build's {shape} entry "
            f"({body!r}). Redis outlives a deploy; the key must not."
        )
        assert body["source"] == expected["source"], (
            "the new build published the previous build's provenance "
            f"({body['source']!r}). This is the failure mode that does not "
            "raise — it just states something untrue until the TTL expires."
        )
        assert body == expected
        assert fake.store[key] == planted
        new_keys = fake.store.keys() - {key}
        assert len(new_keys) == 1
        assert "build-B" in next(iter(new_keys))


class TestTheNamespaceIsObservable:
    """A build scope that silently falls back to a shared value protects nothing.

    If ``RENDER_GIT_COMMIT`` is absent in production the namespace is constant
    across deploys and this guard is inert — while looking exactly like a
    working one. So the resolved value and where it came from are reported.
    """

    def test_health_check_reports_the_namespace_and_its_source(
        self, cache_with_client
    ):
        cache, _ = cache_with_client
        health = cache.health_check()
        assert health.get("cache_namespace"), (
            f"health_check() does not say which build scope is in use: {health!r}"
        )
        assert health.get("cache_namespace_source"), (
            "health_check() does not say where the namespace came from, so an "
            "operator cannot tell a real per-deploy scope from the fallback"
        )

    def test_the_namespace_actually_reaches_the_stored_key(self, cache_with_client):
        """Otherwise the whole mechanism is decoration."""
        cache, fake = cache_with_client
        cache.namespace = "build-XYZ"
        cache.set("some:key", {"a": 1}, ttl=60)
        assert fake.store, "nothing was written"
        stored_key = next(iter(fake.store))
        assert "build-XYZ" in stored_key, (
            f"the namespace never reached the key: {stored_key!r}"
        )

    def test_a_value_is_still_readable_within_one_build(self, cache_with_client):
        """POSITIVE CONTROL — scoping must not break ordinary caching."""
        cache, _ = cache_with_client
        cache.namespace = "build-A"
        cache.set("some:key", {"a": 1}, ttl=60)
        assert cache.get("some:key") == {"a": 1}
