"""County scorecards must use the same Kenyan identity as the audit list."""

from datetime import datetime, timezone
from types import SimpleNamespace

import pytest

from models import (
    Audit,
    Country,
    DocumentStatus,
    DocumentType,
    Entity,
    EntityType,
    FiscalPeriod,
    Severity,
    SourceDocument,
)


def _finding(db, country, entity, label, amount=None):
    period = FiscalPeriod(
        country_id=country.id,
        label=label,
        start_date=datetime(2024, 7, 1),
        end_date=datetime(2025, 6, 30),
    )
    doc = SourceDocument(
        country_id=country.id,
        publisher="Synthetic OAG",
        title=label,
        url=f"https://example.invalid/{country.iso_code.lower()}.pdf",
        fetch_date=datetime(2025, 12, 1, tzinfo=timezone.utc),
        doc_type=DocumentType.AUDIT,
        status=DocumentStatus.AVAILABLE,
    )
    db.add_all([period, doc])
    db.flush()
    db.add(
        Audit(
            entity_id=entity.id,
            period_id=period.id,
            source_document_id=doc.id,
            finding_text=f"{country.iso_code} finding",
            severity=Severity.WARNING,
            page_ref="p. 7",
            audit_year=2024,
            amount=amount,
        )
    )
    db.commit()


def _county(db, country, name, slug, entity_type=EntityType.COUNTY):
    entity = Entity(
        country_id=country.id,
        type=entity_type,
        canonical_name=f"{name} County",
        slug=slug,
    )
    db.add(entity)
    db.flush()
    return entity


@pytest.mark.parametrize("amount", [None, 0, 1234.5])
def test_county_audit_and_score_never_add_amounts_up(client, db_session, seed_country, amount):
    county = _county(db_session, seed_country, "Nairobi", "nairobi-audit-amount-test")
    _finding(db_session, seed_country, county, "FY2024/25", amount)
    stored = db_session.query(Audit).filter_by(entity_id=county.id).one()
    stored.provenance = []
    stored.status = "published_report"
    stored.external_reference = "Synthetic register reference"
    db_session.add(Audit(
        entity_id=county.id, period_id=stored.period_id, source_document_id=stored.source_document_id,
        finding_text="Modelled control with a resolvable citation", severity=Severity.INFO,
        page_ref="p. 8", amount=90000, provenance=[{"data_quality": "modelled"}],
    ))
    db_session.commit()

    detail = client.get("/api/v1/counties/001/comprehensive")
    score = client.get("/api/v1/counties/001/accountability")
    assert detail.status_code == 200, detail.text
    assert score.status_code == 200, score.text
    audit = detail.json()["audit"]
    assert audit["total_amount_involved"] is None
    assert score.json()["total_flagged_amount"] is None
    assert score.json()["total_flagged_amount_reason"] == "audit_amounts_are_not_added_up"
    assert audit["findings_count"] == score.json()["total_findings"] == 1
    assert audit["amount_coverage"]["findings_with_amount"] == int(amount is not None)
    assert audit["amount_coverage"]["withheld_findings"] == 1
    finding, = audit["findings"]
    assert finding["amount_involved"] is None  # its words dispute no sum
    assert finding["status"] is None and finding["category"] is None
    assert finding["audit_year"] == 2024
    assert finding["reference"] == "Synthetic register reference"
    assert audit["total_amount_involved_reason"] == "audit_amounts_are_not_added_up"


def test_bulk_comparison_uses_the_same_score_and_excludes_different_periods(client, db_session, seed_country):
    nairobi = _county(db_session, seed_country, "Nairobi", "ranked-nairobi")
    mombasa = _county(db_session, seed_country, "Mombasa", "ranked-mombasa")
    kilifi = _county(db_session, seed_country, "Kilifi", "ranked-kilifi")
    kwale = _county(db_session, seed_country, "Kwale", "older-kwale")
    _finding(db_session, seed_country, nairobi, "FY2024/25", 100)
    current = db_session.query(Audit).filter_by(entity_id=nairobi.id).one()
    for entity, severity in [(mombasa, Severity.WARNING), (kilifi, Severity.CRITICAL)]:
        db_session.add(Audit(
            entity_id=entity.id, period_id=current.period_id, source_document_id=current.source_document_id,
            finding_text=f"{entity.canonical_name} test finding", severity=severity,
            page_ref="p. 7", audit_year=2024, amount=100,
        ))
    _finding(db_session, seed_country, kwale, "FY2023/24", 100)

    result = client.get("/api/v1/counties/accountability/comparison")
    assert result.status_code == 200, result.text
    comparison = result.json()
    assert comparison["county_count"] == 47
    assert comparison["counties_ranked"] == 3
    assert comparison["comparison_scope"]["audit_periods"] == ["FY2024/25"]
    ranked = [row for row in comparison["counties"] if row["rank"] is not None]
    assert [(row["county_code"], row["rank"]) for row in ranked] == [("001", 1), ("047", 1), ("003", 3)]
    for row in ranked:
        response = client.get(f"/api/v1/counties/code:{row['county_code']}/accountability")
        assert response.status_code == 200, response.text
        detail = response.json()
        assert row["score"] == detail["accountability_score"]
        assert row["grade"] == detail["accountability_grade"]
        assert row["audit_periods"] == detail["flagged_periods"]
    by_code = {row["county_code"]: row for row in comparison["counties"]}
    assert by_code["002"]["exclusion_reason"] == "different_evidence_scope"
    assert by_code["002"]["rank"] is None
    assert by_code["004"]["exclusion_reason"] == "county_identity_unavailable"


@pytest.mark.parametrize("endpoint", ["accountability", "summary"])
def test_foreign_namesake_and_wrong_type_never_supply_kenyan_scorecard(
    client,
    db_session,
    seed_country,
    endpoint,
):
    tanzania = Country(
        iso_code="TZA",
        name="Tanzania",
        currency="TZS",
        timezone="Africa/Dar_es_Salaam",
        default_locale="sw_TZ",
    )
    db_session.add(tanzania)
    db_session.flush()
    foreign_country = SimpleNamespace(id=tanzania.id, iso_code="TZA")
    kenya_country = SimpleNamespace(id=seed_country.id, iso_code="KEN")
    foreign = _county(db_session, foreign_country, "Nairobi", "foreign-nairobi")
    _finding(db_session, foreign_country, foreign, "FY2024/25 TZA")
    foreign_id = foreign.id

    for identifier in ("001", "code:047", "foreign-nairobi", str(foreign_id)):
        response = client.get(f"/api/v1/counties/{identifier}/{endpoint}")
        assert response.status_code == 404, response.text

    ministry = _county(
        db_session, kenya_country, "Nairobi", "ministry-nairobi", EntityType.MINISTRY
    )
    _finding(db_session, kenya_country, ministry, "FY2024/25 KEN ministry")
    assert client.get(f"/api/v1/counties/001/{endpoint}").status_code == 404

    kenya = _county(db_session, kenya_country, "Nairobi", "kenya-nairobi")
    _finding(db_session, kenya_country, kenya, "FY2024/25 KEN county")
    kenya_id = kenya.id
    from main import clear_all_caches

    clear_all_caches()
    for identifier in ("001", "code:047", "kenya-nairobi", str(kenya_id)):
        response = client.get(f"/api/v1/counties/{identifier}/{endpoint}")
        assert response.status_code == 200, response.text
        payload = response.json()
        count = (
            payload["total_findings"]
            if endpoint == "accountability"
            else payload["audit_findings_count"]
        )
        assert count == 1
    for unknown in ("999", "code:999", "not-a-county"):
        assert client.get(f"/api/v1/counties/{unknown}/{endpoint}").status_code == 404


@pytest.mark.parametrize("endpoint", ["accountability", "summary"])
def test_legacy_and_official_nairobi_mombasa_ids_remain_distinct(
    client,
    db_session,
    seed_country,
    endpoint,
):
    nairobi = _county(db_session, seed_country, "Nairobi", "nairobi-contract")
    mombasa = _county(db_session, seed_country, "Mombasa", "mombasa-contract")
    _finding(db_session, seed_country, nairobi, "FY2024/25 Nairobi")
    _finding(db_session, seed_country, mombasa, "FY2024/25 Mombasa")
    for identifier, expected in (
        ("001", "Nairobi"),
        ("code:047", "Nairobi"),
        ("047", "Mombasa"),
        ("code:001", "Mombasa"),
    ):
        response = client.get(f"/api/v1/counties/{identifier}/{endpoint}")
        assert response.status_code == 200, response.text
        assert response.json()["county_name"] == expected
        if endpoint == "accountability":
            expected_region = "Nairobi" if expected == "Nairobi" else "Coast"
            assert response.json()["peer_comparison"]["region"] == expected_region


def test_no_peer_average_is_published(
    client,
    db_session,
    seed_country,
):
    kenya_country = SimpleNamespace(id=seed_country.id, iso_code="KEN")
    mombasa = _county(db_session, kenya_country, "Mombasa", "mombasa-peer-target")
    kwale = _county(db_session, kenya_country, "Kwale", "kenyan-kwale-peer")
    _finding(db_session, kenya_country, mombasa, "FY2024/25 Mombasa")
    _finding(db_session, kenya_country, kwale, "FY2024/25 Kwale", amount=2)

    tanzania = Country(
        iso_code="TZA",
        name="Tanzania",
        currency="TZS",
        timezone="Africa/Dar_es_Salaam",
        default_locale="sw_TZ",
    )
    db_session.add(tanzania)
    db_session.flush()
    foreign_country = SimpleNamespace(id=tanzania.id, iso_code="TZA")
    foreign_kwale = _county(db_session, foreign_country, "Kwale", "foreign-kwale-peer")
    _finding(
        db_session, foreign_country, foreign_kwale, "FY2024/25 foreign Kwale", amount=9
    )

    response = client.get("/api/v1/counties/047/accountability")
    assert response.status_code == 200, response.text
    peers = response.json()["peer_comparison"]
    assert peers["region_avg_flagged_amount"] is None
    assert peers["region_avg_grade"] is None and peers["population_bracket_avg"] is None
    assert peers["absent_reason"] == "audit_amounts_are_not_added_up"


def test_county_audits_never_publish_foreign_namesake_without_kenyan_entity(
    client, db_session, seed_country, monkeypatch
):
    tanzania = Country(
        iso_code="TZA",
        name="Tanzania",
        currency="TZS",
        timezone="Africa/Dar_es_Salaam",
        default_locale="sw_TZ",
    )
    db_session.add(tanzania)
    db_session.flush()
    foreign = _county(db_session, tanzania, "Nairobi", "foreign-nairobi-audits")
    _finding(db_session, tanzania, foreign, "FY2024/25 foreign Nairobi")

    response = client.get("/api/v1/counties/001/audits")
    assert response.status_code == 404, response.text


def test_county_audits_choose_kenyan_entity_for_each_supported_identifier(
    client, db_session, seed_country
):
    tanzania = Country(
        iso_code="TZA",
        name="Tanzania",
        currency="TZS",
        timezone="Africa/Dar_es_Salaam",
        default_locale="sw_TZ",
    )
    db_session.add(tanzania)
    db_session.flush()
    foreign = _county(db_session, tanzania, "Nairobi", "foreign-nairobi-audits")
    _finding(db_session, tanzania, foreign, "FY2024/25 foreign Nairobi")
    kenya = _county(db_session, seed_country, "Nairobi", "kenya-nairobi-audits")
    _finding(db_session, seed_country, kenya, "FY2024/25 Kenyan Nairobi")

    for identifier in ("001", "code:047", kenya.slug, str(kenya.id)):
        response = client.get(f"/api/v1/counties/{identifier}/audits")
        assert response.status_code == 200, response.text
        payload = response.json()
        assert payload["data_source"] == "database"
        assert payload["summary"]["queries_count"] == 1
        assert payload["queries"][0]["finding"] == "KEN finding"
