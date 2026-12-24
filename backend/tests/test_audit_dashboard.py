"""
Tests for audit dashboard endpoints.

Covers:
  GET /api/v1/audit/summary
  GET /api/v1/audit/trends
  GET /api/v1/audit/recurring
  GET /api/v1/audit/findings
"""

import json
from datetime import datetime, timezone
from decimal import Decimal

import pytest
from models import Audit, DocumentType, Entity, EntityType, Extraction, FiscalPeriod, Severity, SourceDocument


@pytest.fixture()
def seed_audit_dashboard(db_session, seed_country, seed_source_doc):
    """Seed multiple audit findings across counties and years."""
    # Two counties
    nairobi = Entity(
        id=100,
        country_id=seed_country.id,
        type=EntityType.COUNTY,
        canonical_name="Nairobi",
        slug="nairobi-audit",
    )
    mombasa = Entity(
        id=101,
        country_id=seed_country.id,
        type=EntityType.COUNTY,
        canonical_name="Mombasa",
        slug="mombasa-audit",
    )
    db_session.add_all([nairobi, mombasa])
    db_session.flush()

    fp1 = FiscalPeriod(
        id=100,
        country_id=seed_country.id,
        label="FY2022/23",
        start_date=datetime(2022, 7, 1),
        end_date=datetime(2023, 6, 30),
    )
    fp2 = FiscalPeriod(
        id=101,
        country_id=seed_country.id,
        label="FY2023/24",
        start_date=datetime(2023, 7, 1),
        end_date=datetime(2024, 6, 30),
    )
    db_session.add_all([fp1, fp2])
    db_session.flush()

    audits = [
        # Nairobi, 2022, Financial Irregularity
        Audit(
            entity_id=nairobi.id,
            period_id=fp1.id,
            finding_text="Review revealed unsupported payments amounting to Kshs.50,000,000.",
            severity=Severity.CRITICAL,
            source_document_id=seed_source_doc.id,
            query_type="Financial Irregularity",
            amount=Decimal("50000000"),
            status="Unresolved",
            audit_opinion="Adverse",
            audit_year=2022,
            follow_up_status="Recurring",
            # Tier B (#137): a published finding cites a page.
            page_ref="p.409",
        ),
        # Nairobi, 2023, same query_type (recurring by multi-year)
        Audit(
            entity_id=nairobi.id,
            period_id=fp2.id,
            finding_text="Irregular procurement KES 30M",
            severity=Severity.WARNING,
            source_document_id=seed_source_doc.id,
            query_type="Financial Irregularity",
            amount=Decimal("30000000"),
            status="Unresolved",
            audit_opinion="Qualified",
            audit_year=2023,
            # Tier B (#137): a published finding cites a page.
            page_ref="p.409",
        ),
        # Mombasa, 2023, different type
        Audit(
            entity_id=mombasa.id,
            period_id=fp2.id,
            finding_text="Unsupported expenditure KES 10M",
            severity=Severity.WARNING,
            source_document_id=seed_source_doc.id,
            query_type="Unsupported Expenditure",
            amount=Decimal("10000000"),
            status="Resolved",
            audit_opinion="Unqualified",
            audit_year=2023,
            # Tier B (#137): a published finding cites a page.
            page_ref="p.409",
        ),
        # Nairobi, 2023, no amount
        Audit(
            entity_id=nairobi.id,
            period_id=fp2.id,
            finding_text="Weak internal controls",
            severity=Severity.INFO,
            source_document_id=seed_source_doc.id,
            query_type="Governance",
            audit_opinion="Qualified",
            audit_year=2023,
            # Tier B (#137): a published finding cites a page.
            page_ref="p.409",
        ),
    ]
    db_session.add_all(audits)
    db_session.commit()
    return {"nairobi": nairobi, "mombasa": mombasa, "audits": audits}


# ── Summary ──────────────────────────────────────────────────────────────


class TestAuditSummary:
    def test_returns_200_empty(self, client):
        resp = client.get("/api/v1/audit/summary")
        assert resp.status_code == 200
        data = resp.json()
        assert data["total_findings"] == 0
        # This assertion used to read `== 0`, and in doing so it PINNED the
        # defect: an empty table has no irregular expenditure to report, and
        # "KES 0" is a claim that none was found. `total_findings == 0` is a
        # legitimate zero — a count of rows — and stays.
        assert data["total_irregular_expenditure"]["value"] is None
        assert data["total_irregular_expenditure"]["reason"]

    def test_summary_totals(self, client, seed_audit_dashboard):
        data = client.get("/api/v1/audit/summary").json()
        assert data["total_findings"] == 4
        # Only Financial Irregularity amounts: 50M + 30M = 80M
        assert data["total_irregular_expenditure"]["value"] is None
        assert "not added up" in data["total_irregular_expenditure"]["reason"]
        # Unsupported expenditure is now the amount on findings CLASSIFIED as
        # unsupported — the single 10M Mombasa row. It used to be "the amount
        # on every finding whose status is not Resolved", which returned
        # 80M here and, in production, the sum of every publishable amount.
        assert data["total_unsupported_expenditure"]["value"] is None

    def test_findings_by_type(self, client, seed_audit_dashboard):
        data = client.get("/api/v1/audit/summary").json()
        assert data["findings_by_type"]["Financial Irregularity"] == 2
        assert data["findings_by_type"]["Unsupported Expenditure"] == 1
        assert data["findings_by_type"]["Governance"] == 1

    def test_findings_by_opinion(self, client, seed_audit_dashboard):
        data = client.get("/api/v1/audit/summary").json()
        # Opinions are reported under their canonical ISA 700 names, and
        # "Unqualified" folds onto "Unmodified" — the same opinion before and
        # after the standard was revised. The facet publishes because it
        # contains modified opinions; see test_audit_dashboard_absence_and_labels.py
        # for the case where it does not.
        assert data["findings_by_opinion"] == {
            "Adverse Opinion": 1,
            "Qualified Opinion": 2,
            "Unmodified Opinion": 1,  # the fixture's "Unqualified" row
        }
        assert data["findings_by_opinion_reason"] is None

    def test_worst_counties_is_withheld(self, client, seed_audit_dashboard):
        """This asserted Nairobi ranked first on KES 80M. The ranking is
        withdrawn: its order rests on `Audit.amount`, which is whatever single
        `Kshs.` figure a finding paragraph contained — usually the balance
        under discussion, not a sum being queried (F1) — so naming counties in
        that order is a claim the report does not make. See
        test_audit_dashboard_absence_and_labels.py for the full case, and
        /api/v1/audit/findings for the per-finding amounts that remain."""
        data = client.get("/api/v1/audit/summary").json()
        assert data["worst_counties"] is None
        assert data["worst_counties_reason"]

    def test_year_range(self, client, seed_audit_dashboard):
        data = client.get("/api/v1/audit/summary").json()
        assert data["year_range"]["min_year"] == 2022
        assert data["year_range"]["max_year"] == 2023


# ── Trends ───────────────────────────────────────────────────────────────


class TestAuditTrends:
    def test_returns_200_empty(self, client):
        resp = client.get("/api/v1/audit/trends")
        assert resp.status_code == 200
        data = resp.json()
        assert data["years"] == []

    def test_trends_all(self, client, seed_audit_dashboard):
        data = client.get("/api/v1/audit/trends").json()
        assert 2022 in data["years"]
        assert 2023 in data["years"]
        assert data["findings_per_year"]["2022"] == 1
        assert data["findings_per_year"]["2023"] == 3

    def test_trends_filter_county(self, client, seed_audit_dashboard):
        data = client.get("/api/v1/audit/trends?county_id=101").json()
        # Only Mombasa
        assert data["years"] == [2023]
        assert data["findings_per_year"]["2023"] == 1

    def test_trends_filter_query_type(self, client, seed_audit_dashboard):
        data = client.get(
            "/api/v1/audit/trends?query_type=Financial+Irregularity"
        ).json()
        assert data["findings_per_year"]["2022"] == 1
        assert data["findings_per_year"]["2023"] == 1

    def test_trends_opinion_per_year(self, client, seed_audit_dashboard):
        data = client.get("/api/v1/audit/trends").json()
        # Canonical ISA 700 names, same gate as /summary.
        assert data["opinion_per_year"]["2022"]["Adverse Opinion"] == 1
        assert data["opinion_per_year"]["2023"]["Qualified Opinion"] == 2
        assert data["opinion_per_year_reason"] is None


# ── Recurring ────────────────────────────────────────────────────────────


class TestAuditRecurring:
    def test_returns_200_empty(self, client):
        resp = client.get("/api/v1/audit/recurring")
        assert resp.status_code == 200
        data = resp.json()
        assert data["total"] == 0

    def test_detects_recurring(self, client, seed_audit_dashboard):
        data = client.get("/api/v1/audit/recurring").json()
        assert data["total"] >= 1
        # Nairobi Financial Irregularity appears in 2022 and 2023
        nairobi_fi = [
            r
            for r in data["recurring_findings"]
            if r["county_name"] == "Nairobi"
            and r["query_type"] == "Financial Irregularity"
        ]
        assert len(nairobi_fi) == 1
        assert sorted(nairobi_fi[0]["years_appeared"]) == [2022, 2023]
        assert nairobi_fi[0]["total_amount"] is None
        assert nairobi_fi[0]["total_amount_absent_reason"] == "audit_amounts_are_not_added_up"
        assert nairobi_fi[0]["entity_id"] == seed_audit_dashboard["nairobi"].id
        assert nairobi_fi[0]["reporting_scopes"] == [{
            "kind": "county", "years_appeared": [2022, 2023], "sources": [],
            "source_status": "unavailable", "more_sources": False,
        }]

    def test_reporting_identity_and_bounded_exact_page_links(
        self, client, db_session, seed_audit_dashboard, seed_source_doc,
    ):
        county = seed_audit_dashboard["nairobi"]
        national = Entity(
            country_id=county.country_id, type=EntityType.MINISTRY,
            canonical_name=county.canonical_name, slug="nairobi-national-body",
        )
        report = SourceDocument(
            id=seed_source_doc.id + 1,
            country_id=county.country_id, publisher="Office of the Auditor-General",
            title="Audited report", url="https://example.test/report.pdf#page=99",
            fetch_date=datetime(2024, 1, 1, tzinfo=timezone.utc), doc_type=DocumentType.AUDIT,
        )
        db_session.add_all([national, report])
        db_session.flush()

        def finding(entity, year, page, *, auditee=None, extraction_page=None,
                    status="published_report", quarantine_reason=None, string_payload=False,
                    extraction_document_id=None):
            payload = {"auditee": auditee} if auditee else {}
            extraction = Extraction(
                source_document_id=extraction_document_id or report.id,
                page_number=extraction_page or page,
                extracted_json=json.dumps(payload) if string_payload else payload,
                extractor="test",
            )
            db_session.add(extraction)
            db_session.flush()
            row = Audit(
                entity_id=entity.id, period_id=100 if year == 2022 else 101,
                source_document_id=report.id, extraction_id=extraction.id,
                finding_text="A recorded procurement finding.",
                severity=Severity.WARNING, query_type="Exact scope",
                audit_year=year, page_ref=f"p.{page}", status=status,
                publishable=True, quarantine_reason=quarantine_reason,
            )
            db_session.add(row)
            return row

        assembly = "County Assembly of Nairobi"
        finding(county, 2022, 2, auditee=assembly, string_payload=True)
        for page in [3, 3, 4, 5, 6]:
            finding(county, 2023, page, auditee=assembly)
        finding(county, 2023, 7, auditee="Nairobi County Executive", extraction_page=8)
        finding(county, 2023, 8, auditee="Nairobi County Executive")
        finding(county, 2023, 9, auditee="County Executive of Mombasa")
        finding(national, 2022, 10)
        finding(national, 2023, 11, extraction_document_id=seed_source_doc.id)
        draft = finding(county, 2023, 12, auditee=assembly, status="draft")
        held = finding(county, 2023, 13, auditee=assembly, quarantine_reason="review")
        db_session.commit()
        response = client.get("/api/v1/audit/recurring")
        assert response.status_code == 200
        rows = {
            row["entity_id"]: row for row in response.json()["recurring_findings"]
            if row["query_type"] == "Exact scope"
        }
        assert set(rows) == {county.id, national.id}
        assert rows[county.id]["county_name"] == rows[national.id]["entity_name"] == "Nairobi"
        assert draft.id not in rows[county.id]["finding_ids"]
        assert held.id not in rows[county.id]["finding_ids"]
        scopes = {scope["kind"]: scope for scope in rows[county.id]["reporting_scopes"]}
        assert set(scopes) == {"county_assembly", "county_executive", "county"}
        assert scopes["county_assembly"]["years_appeared"] == [2022, 2023]
        assert scopes["county_executive"]["years_appeared"] == [2023]
        assert scopes["county_assembly"]["more_sources"] is True
        assert [source["page"] for source in scopes["county_assembly"]["sources"]] == [3, 2, 4, 5]
        assert scopes["county_executive"]["source_status"] == "partial"
        assert scopes["county_executive"]["sources"] == [{
            "document_id": report.id, "title": "Audited report",
            "publisher": "Office of the Auditor-General", "page": 8,
            "url": "https://example.test/report.pdf#page=8",
        }]
        assert [source["page"] for source in scopes["county"]["sources"]] == [9]
        national_scopes = rows[national.id]["reporting_scopes"]
        assert len(national_scopes) == 1
        assert national_scopes[0]["kind"] == "national"
        assert national_scopes[0]["source_status"] == "partial"
        assert [source["page"] for source in national_scopes[0]["sources"]] == [10]


# ── Findings List ────────────────────────────────────────────────────────


class TestAuditFindings:
    def test_ministry_scope_uses_the_entity_id_and_the_published_evidence_only(
        self, client, db_session, seed_audit_dashboard, seed_source_doc
    ):
        example = seed_audit_dashboard["audits"][0]
        country_id = seed_audit_dashboard["nairobi"].country_id
        ministries = [
            Entity(country_id=country_id, type=EntityType.MINISTRY, canonical_name=name, slug=slug)
            for name, slug in (
                ("Synthetic Ministry of Water", "fixture-ministry-water"),
                ("Synthetic Ministry of Water and Sanitation", "fixture-ministry-sanitation"),
            )
        ]
        db_session.add_all(ministries)
        db_session.flush()
        ids = [entity.id for entity in ministries]
        for index, entity_id in enumerate(ids):
            db_session.add(Audit(
                entity_id=entity_id, period_id=example.period_id,
                source_document_id=seed_source_doc.id, severity=Severity.INFO,
                finding_text=f"Scope-specific ministry evidence {index}", page_ref=f"p.{20 + index}",
                status="published_report", publishable=True, audit_year=2025,
            ))
        db_session.add(Audit(
            entity_id=ids[0], period_id=example.period_id, source_document_id=seed_source_doc.id,
            severity=Severity.INFO, finding_text="A draft ministry finding",
            page_ref="p.37", status="draft", publishable=True, audit_year=2025,
        ))
        db_session.commit()

        for index, entity_id in enumerate(ids):
            profile = client.get(f"/api/v1/entities/{entity_id}").json()["entity"]
            assert profile["canonical_name"] == ministries[index].canonical_name
            assert profile["type"] == "ministry"
            findings = client.get("/api/v1/audit/findings", params={"ministry_id": entity_id}).json()
            assert findings["ministry_id"] == entity_id
            assert findings["total"] == 1
            assert findings["items"][0]["entity_id"] == entity_id
            assert findings["items"][0]["finding_text"] == f"Scope-specific ministry evidence {index}"
        wrong_scope = client.get("/api/v1/audit/findings", params={"ministry_id": example.entity_id}).json()
        assert wrong_scope["total"] == 0

    def test_search_reaches_older_published_findings_and_preserves_the_cited_page(
        self, client, db_session, seed_audit_dashboard, seed_source_doc
    ):
        seed_source_doc.url = "https://www.oagkenya.go.ke/wp-content/uploads/search-fixture.pdf"
        old = seed_audit_dashboard["audits"][0]
        old.finding_text = "Water intake procurement records"
        old.status = "published_report"
        old.publishable = True
        for index in range(104):
            db_session.add(Audit(
                entity_id=old.entity_id,
                source_document_id=seed_source_doc.id,
                period_id=old.period_id,
                audit_year=2024,
                severity=Severity.INFO,
                finding_text=f"Water intake excluded case {index}" if index < 3 else f"Newer finding {index}",
                page_ref=None if index == 1 else "p.25",
                publishable=index != 2,
                status="draft" if index == 0 else "published_report",
            ))
        db_session.commit()

        path = "/api/v1/audit/findings"
        assert old.id not in {row["id"] for row in client.get(path, params={"limit": 100}).json()["items"]}
        response = client.get(path, params={"q": "INTAKE water", "limit": 20})
        assert response.status_code == 200, response.text
        data = response.json()
        assert data["search_query"] == "INTAKE water"
        assert data["total"] == 1
        assert data["items"][0]["id"] == old.id
        assert data["items"][0]["source_document_url"].endswith("#page=409")
        assert client.get(path, params={"q": "newer finding 1", "limit": 1}).json()["total"] > 0
        assert client.get(path, params={"q": "phrase absent from the records"}).json()["total"] == 0
        assert client.get(path, params={"q": "___"}).status_code == 422

    def test_warm_unfiltered_page_does_not_mask_any_filter_or_page(
        self, client, seed_audit_dashboard
    ):
        base = "/api/v1/audit/findings"
        all_rows = client.get(base).json()
        assert all_rows["total"] == 4
        expected = {
            "county_id=101": 1,
            "year=2022": 1,
            "query_type=Governance": 1,
            "severity=INFO": 1,
            "audit_opinion=Qualified": 2,
            "status=Resolved": 1,
        }
        for query, total in expected.items():
            response = client.get(f"{base}?{query}")
            assert response.status_code == 200, query
            assert response.json()["total"] == total, query
        first_page = client.get(f"{base}?page=1&limit=1").json()
        second_page = client.get(f"{base}?page=2&limit=1").json()
        assert first_page["total"] == second_page["total"] == 4
        assert first_page["items"][0]["id"] != second_page["items"][0]["id"]

    @pytest.mark.parametrize(
        "metadata",
        [None, "malformed", {"extraction_stats": {"volume_kind": "county_assembly"}}],
    )
    def test_cached_page_preserves_body_until_invalidation(
        self, client, db_session, seed_audit_dashboard, seed_source_doc, monkeypatch, metadata
    ):
        from cache.invalidation import clear_local_caches
        from cache.redis_cache import cache

        monkeypatch.setattr(cache, "client", None)
        cache._memory_cache.clear()
        seed_source_doc.meta = metadata
        db_session.commit()
        url = "/api/v1/audit/findings?year=2023&page=1&limit=2"
        first = client.get(url)
        assert first.status_code == 200
        assert first.json()["total"] == 3
        assert all(item["source_document_url"] for item in first.json()["items"])
        db_session.query(Audit).delete()
        db_session.commit()
        assert client.get(url).content == first.content
        clear_local_caches()
        refreshed = client.get(url)
        assert refreshed.status_code == 200
        assert refreshed.json()["total"] == 0

    def test_returns_200_empty(self, client):
        resp = client.get("/api/v1/audit/findings")
        assert resp.status_code == 200
        data = resp.json()
        assert data["total"] == 0
        assert data["items"] == []
        assert data["page"] == 1

    def test_returns_all_findings(self, client, seed_audit_dashboard):
        data = client.get("/api/v1/audit/findings").json()
        assert data["total"] == 4
        assert len(data["items"]) == 4

    def test_filter_by_county(self, client, seed_audit_dashboard):
        data = client.get("/api/v1/audit/findings?county_id=101").json()
        assert data["total"] == 1
        assert data["items"][0]["county_name"] == "Mombasa"

    def test_county_audit_tab_exposes_the_actual_findings_filter_id(self, client, seed_audit_dashboard):
        county = client.get("/api/v1/counties/mombasa/comprehensive")
        assert county.status_code == 200, county.text
        entity_id = county.json()["audit"]["entity_id"]
        assert entity_id == 101
        matches = client.get("/api/v1/audit/findings", params={"county_id": entity_id}).json()
        assert matches["total"] == 1
        assert all(item["entity_id"] == entity_id and item["county_name"] == "Mombasa" for item in matches["items"])

    def test_filter_by_year(self, client, seed_audit_dashboard):
        data = client.get("/api/v1/audit/findings?year=2022").json()
        assert data["total"] == 1

    def test_filter_by_query_type(self, client, seed_audit_dashboard):
        data = client.get(
            "/api/v1/audit/findings?query_type=Financial+Irregularity"
        ).json()
        assert data["total"] == 2

    def test_pagination(self, client, seed_audit_dashboard):
        data = client.get("/api/v1/audit/findings?page=1&limit=2").json()
        assert data["total"] == 4
        assert len(data["items"]) == 2
        assert data["page"] == 1
        assert data["limit"] == 2

        data2 = client.get("/api/v1/audit/findings?page=2&limit=2").json()
        assert len(data2["items"]) == 2

    def test_finding_detail_fields(self, client, seed_audit_dashboard):
        data = client.get("/api/v1/audit/findings?county_id=100&year=2022").json()
        item = data["items"][0]
        assert item["county_name"] == "Nairobi"
        assert item["query_type"] == "Financial Irregularity"
        assert item["amount"] == 50_000_000
        assert item["audit_opinion"] == "Adverse"
        assert item["follow_up_status"] == "Recurring"
