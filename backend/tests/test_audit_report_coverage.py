"""Public report denominators come from reviewed editions and completed reads."""

from datetime import datetime, timezone

import pytest

from models import Audit, DocumentStatus, DocumentType, Extraction, FiscalPeriod, Severity, SourceDocument
from seeding.pdf_artifact import BINDING_KEY
from services.audit_report_coverage import reviewed_inventory

TREND_URL = "/api/v1/audit/trends"


def report_doc(session, country, report, finding_count):
    meta = {
        "dataset_id": "oag_national_audits" if report.kind == "national" else "oag_county_audits",
        "extracted_md5": report.md5,
        "extractor_version": 3 if report.kind != "national" else 6,
        "extraction_stats": {
            "fiscal_year": report.fiscal_year, "findings": finding_count,
            "votes_seen": 47, "rejected_cid": 0,
        },
        "last_extraction_attempt": {"status": "complete"},
    }
    if report.pages is not None:
        meta["oag_discovery"] = {
            "fiscal_year": report.fiscal_year, "kind": report.kind,
            "listed_at": f"https://www.oagkenya.go.ke/{report.fiscal_year.replace('/', '-')}-county-government-audit-reports/",
        }
        meta["extraction_stats"].update(
            extractor=report.extractor, volume_kind=report.kind, partial=False, pages=report.pages,
            contents_entries=47, chapters_attributed=47, refused=[], missing_counties=[], unreadable_chapter_pages=[],
        )
    doc = SourceDocument(
        country_id=country.id, publisher="Office of the Auditor-General",
        title=f"Reviewed test report {report.kind} {report.fiscal_year}", url=report.url,
        fetch_date=datetime.now(timezone.utc), md5=report.md5,
        doc_type=DocumentType.AUDIT, status=DocumentStatus.AVAILABLE, meta=meta,
    )
    session.add(doc)
    session.flush()
    return doc


def add_finding(session, document, report, entity, *, published=True, publish_year=None):
    fy = report.fiscal_year
    period = session.query(FiscalPeriod).filter_by(country_id=entity.country_id, label=fy).first()
    if period is None:
        period = FiscalPeriod(
            country_id=entity.country_id, label=fy,
            start_date=datetime(report.audit_year - 1, 7, 1), end_date=datetime(report.audit_year, 6, 30),
        )
        session.add(period)
        session.flush()
    ext = Extraction(
        source_document_id=document.id, page_number=2, extractor=report.extractor,
        extracted_json={"fiscal_year": fy, "volume_kind": report.kind},
    )
    session.add(ext)
    session.flush()
    finding = Audit(
        entity_id=entity.id, period_id=period.id, source_document_id=document.id, extraction_id=ext.id,
        audit_year=publish_year if publish_year is not None else report.audit_year,
        query_type="Governance", severity=Severity.WARNING, finding_text="A synthetic finding",
        page_ref="p.2" if published else None,
    )
    session.add(finding)
    session.flush()
    return finding, ext


def read_trends(client, params=None):
    resp = client.get(TREND_URL, params=params)
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_reviewed_manifest_counts_publisher_volumes_once():
    inventory = reviewed_inventory()
    assert {year: len(editions) for year, editions in inventory.items()} == {
        2021: 2, 2022: 2, 2023: 2, 2024: 2, 2025: 3,
    }
    assert len({edition.sha256 for editions in inventory.values() for edition in editions}) == 11


def test_reports_read_includes_zero_publishable_and_zero_extracted_years(client, db_session, seed_country, seed_entity):
    inventory = reviewed_inventory()
    for report in inventory[2023]:
        report_doc(db_session, seed_country, report, 0)
    for report in inventory[2024]:
        doc = report_doc(db_session, seed_country, report, 1)
        add_finding(db_session, doc, report, seed_entity, published=report.kind == "executives")
    db_session.commit()

    result = read_trends(client)
    assert result["years"] == [2023, 2024]
    assert result["findings_per_year"] == {"2023": 0, "2024": 1}
    for year in (2023, 2024):
        coverage = result["report_coverage_per_year"][str(year)]
        assert coverage["reports_read"] == 2
        assert coverage["basis"] == "reviewed_oag_report_editions"
        assert coverage["reason"] is None
        assert {public["url"]: public["sha256"] for public in coverage["reports"]} == {
            report.url: report.sha256 for report in inventory[year]
        }
    assert "2023" not in result["amount_per_year"]


def test_explicit_old_and_national_report_read_proofs_can_qualify(client, db_session, seed_country, seed_entity):
    inventory = reviewed_inventory()
    for report in (*inventory[2021], *inventory[2025]):
        doc = report_doc(db_session, seed_country, report, 1)
        add_finding(db_session, doc, report, seed_entity)
    db_session.commit()
    result = read_trends(client)
    assert result["years"] == [2021, 2025]
    assert result["findings_per_year"] == {"2021": 2, "2025": 3}
    assert result["report_coverage_per_year"]["2021"]["reports_read"] == 2
    assert result["report_coverage_per_year"]["2025"]["reports_read"] == 3


@pytest.mark.parametrize("case", [
    "missing", "duplicate_url", "changed_md5", "changed_publisher", "wrong_year",
    "partial", "unattested_zero", "missing_extraction", "missing_adoption", "wrong_bound_edition", "wrong_volume",
    "unknown_report_in_numerator", "duplicate_published_finding", "unlinked_finding", "foreign_published_year",
])
def test_year_denominator_withholds_when_inventory_or_numerator_disagrees(
    client, db_session, seed_country, seed_entity, case,
):
    executive, assembly = reviewed_inventory()[2023]
    first = report_doc(db_session, seed_country, executive, 1)
    add_finding(db_session, first, executive, seed_entity)
    if case != "missing":
        positive = case != "unattested_zero"
        second = report_doc(db_session, seed_country, assembly, 1 if positive else 0)
        if positive and case != "missing_extraction":
            finding, ext = add_finding(db_session, second, assembly, seed_entity)
        if case == "duplicate_url":
            report_doc(db_session, seed_country, assembly, 0)
        elif case == "changed_md5":
            second.md5 = "b" * 32
        elif case == "changed_publisher":
            second.publisher = "Other publisher"
        elif case == "wrong_year":
            second.meta = dict(second.meta, extraction_stats={**second.meta["extraction_stats"], "fiscal_year": "2023/2024"})
        elif case == "partial":
            second.meta = dict(second.meta, last_extraction_attempt={"status": "partial"})
        elif case == "unattested_zero":
            second.meta = {k: v for k, v in second.meta.items() if k != "last_extraction_attempt"}
        elif case == "wrong_bound_edition":
            ext.extracted_json = dict(ext.extracted_json, **{BINDING_KEY: {"artifact": {"sha256": "b" * 64}}})
        elif case == "wrong_volume":
            ext.extracted_json = dict(ext.extracted_json, volume_kind="executives")
        elif case == "unknown_report_in_numerator":
            unreviewed = report_doc(db_session, seed_country, assembly, 1)
            unreviewed.url += ".unreviewed.pdf"
            add_finding(db_session, unreviewed, assembly, seed_entity)
        elif case == "duplicate_published_finding":
            db_session.add(Audit(
                entity_id=finding.entity_id, period_id=finding.period_id, source_document_id=second.id,
                extraction_id=ext.id, finding_text=finding.finding_text,
                audit_year=finding.audit_year, page_ref=finding.page_ref, severity=finding.severity,
            ))
        elif case == "unlinked_finding":
            finding.extraction_id = None
        elif case == "missing_adoption":
            db_session.delete(finding)
        elif case == "foreign_published_year":
            other = report_doc(db_session, seed_country, reviewed_inventory()[2024][0], 1)
            add_finding(db_session, other, reviewed_inventory()[2024][0], seed_entity, publish_year=2023)
    db_session.commit()
    body = read_trends(client)
    coverage = body["report_coverage_per_year"]["2023"]
    assert body["findings_per_year"]["2023"] >= 1
    assert coverage["reports_read"] is None
    assert coverage["reports"] == []


def test_held_national_report_cannot_be_replaced_with_the_county_only_total(client, db_session, seed_country, seed_entity):
    for report in reviewed_inventory()[2025]:
        document = report_doc(db_session, seed_country, report, 1)
        add_finding(db_session, document, report, seed_entity)
        if report.kind == "national":
            document.meta = dict(document.meta, last_extraction_attempt={"status": "partial"})
    db_session.commit()

    body = read_trends(client)
    assert body["findings_per_year"] == {"2025": 3}
    assert body["report_coverage_per_year"]["2025"]["reports_read"] is None


def test_filtered_series_cannot_inherit_the_national_reports_denominator(client, db_session, seed_country, seed_entity):
    for report in reviewed_inventory()[2023]:
        document = report_doc(db_session, seed_country, report, 1)
        add_finding(db_session, document, report, seed_entity)
    db_session.commit()
    for params in ({"county_id": seed_entity.id}, {"query_type": "Governance"}):
        body = read_trends(client, params)
        assert body["report_coverage_per_year"]["2023"]["reason"] == "filtered_findings_scope"
        assert body["report_coverage_per_year"]["2023"]["reports_read"] is None


def test_a_registered_mirror_without_publishable_findings_does_not_count_twice(
    client, db_session, seed_country, seed_entity,
):
    reports = reviewed_inventory()[2024]
    for report in reports:
        document = report_doc(db_session, seed_country, report, 1)
        add_finding(db_session, document, report, seed_entity)
    mirror = report_doc(db_session, seed_country, reports[0], 0)
    mirror.url = "https://www.oagkenya.go.ke/wp-content/uploads/mirror-of-existing-edition.pdf"
    db_session.commit()

    body = read_trends(client)
    assert body["report_coverage_per_year"]["2024"]["reports_read"] == 2
    assert mirror.url not in [row["url"] for row in body["report_coverage_per_year"]["2024"]["reports"]]
