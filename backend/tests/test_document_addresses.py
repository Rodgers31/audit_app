"""A report's dead address is swapped before a reader gets it.

``report_page_url`` knows which addresses are dead. These tests give it one
made-up swap, so they check the answers and not that list.
"""
from datetime import datetime

import main
import pytest
from models import BudgetLine, DocumentStatus, DocumentType, Entity, EntityType, FiscalPeriod, SourceDocument
from services.audit_citations import report_page_url

DEAD = "https://www.oagkenya.go.ke/wp-content/uploads/2026/05/A-REPORT.pdf"
WORKS = "https://oagkenya.go.ke/audit-reports/a-report/view"
OTHERS = [
    "https://www.treasury.go.ke/wp-content/uploads/2026/03/BROP%202026.pdf",
    "https://cob.go.ke/download/a-report/?wpdmdl=2566#page=4",
    "https://www.treasury.go.ke/uploads/Budget Statement.pdf",  # report_page_url gives None for a space
    None,
]


@pytest.fixture()
def answers(client, db_session, seed_country, monkeypatch):
    monkeypatch.setattr(main, "report_page_url", lambda url, page, **kw: (
        WORKS if url == DEAD else report_page_url(url, page, **kw)))
    office = Entity(country_id=seed_country.id, type=EntityType.MINISTRY,
                    canonical_name="State Department for Tests", slug="tests")
    period = FiscalPeriod(country_id=seed_country.id, label="FY2024/25",
                          start_date=datetime(2024, 7, 1), end_date=datetime(2025, 6, 30))
    db_session.add_all([office, period])
    db_session.flush()
    office_id, period_id, country_id = office.id, period.id, seed_country.id

    def ask(url):
        doc = SourceDocument(country_id=country_id, publisher="A publisher", title="Zebra report", url=url,
                             fetch_date=datetime(2026, 12, 1), doc_type=DocumentType.AUDIT,
                             status=DocumentStatus.AVAILABLE)
        db_session.add(doc)
        db_session.flush()
        doc_id = doc.id
        db_session.add(BudgetLine(entity_id=office_id, period_id=period_id, source_document_id=doc_id,
                                  category="Total Budget", allocated_amount=1_000_000, currency="KES"))
        db_session.commit()

        def get(path):
            response = client.get("/api/v1" + path)
            assert response.status_code == 200, response.text
            return response.json()

        documents = {
            "source document": get(f"/source-documents/{doc_id}"),
            "entity": get(f"/entities/{office_id}")["source_documents"][0],
            "search": get("/search?q=zebra")["results"]["documents"][0],
        }
        assert {d["id"] for d in documents.values()} == {doc_id}
        return {name: d["url"] for name, d in documents.items()}
    return ask


def test_a_dead_report_address_is_swapped(answers):
    assert answers(DEAD) == {"source document": WORKS, "entity": WORKS, "search": WORKS}


@pytest.mark.parametrize("url", OTHERS)
def test_every_other_address_comes_back_unchanged(answers, url):
    assert set(answers(url).values()) == {url}
