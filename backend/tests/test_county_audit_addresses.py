"""County answers send readers to an audit report that opens.

The auditor replaced their website in December 2026. The stored address still
names the report, so it is kept for matching and changed only on the way out.
"""
from types import SimpleNamespace

import pytest
from services import county_financial_health
from services.audit_report_links import reports
from services.stalled_projects import stalled_oag_findings

ELSEWHERE = "https://www.oagkenya.go.ke/wp-content/uploads/not-one-of-ours.pdf"
MOVED = next(r for r in reports() if r.site_url)
GONE = next(r for r in reports() if not r.site_url)
ADDRESSES = [
    (MOVED.old_url, MOVED.site_url),
    (GONE.old_url, f"/{GONE.key}/open"),
    (ELSEWHERE, ELSEWHERE),
]


@pytest.mark.parametrize("stored, sent", ADDRESSES)
def test_a_stalled_project_finding_opens_its_report(stored, sent):
    finding = SimpleNamespace(
        id=1, source_document_id=5, extraction_id=None, page_ref="31", audit_year=2025, period=None,
        provenance=[{}], finding_text="The project had stalled and the contractor was not on site.",
        source_document=SimpleNamespace(url=stored, title="A report"),
    )
    [row] = stalled_oag_findings([finding], {1: {"title": "Stalled Construction Project"}})
    assert row["source_url"].endswith(sent)
    assert row["source_url"].startswith("https://")


@pytest.mark.parametrize("stored, sent", ADDRESSES)
def test_the_executive_opinion_opens_its_report(stored, sent):
    row = SimpleNamespace(
        publishable=True, quarantine_reason=None, extraction_source_document_id=5, source_document_id=5,
        url=stored, audit_opinion=None, extracted_opinion="Qualified", extracted_heading=None,
    )
    found = county_financial_health._published_executive_opinion([(row, None, None)], "FY2024/25")
    assert found["code"] == "qualified"
    [address] = found["sources"]
    assert address.endswith(sent)
