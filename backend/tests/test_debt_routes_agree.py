"""Today's debt routes say the same thing as the records: one total, one limit, no unnamed lender."""
from datetime import datetime, timezone

import pytest

from models import DebtCategory, Entity, EntityType, FiscalSummary, Loan, SourceDocument

IDS_URL = ("https://api.worldbank.org/v2/sources/6/country/KEN/series/DT.DOD.DECT.CD/"
           "counterpart-area/all/time/YR2025")


@pytest.fixture()
def register(db_session, seed_country, seed_source_doc):
    from main import clear_all_caches

    clear_all_caches()
    entity = Entity(country_id=seed_country.id, type=EntityType.NATIONAL, canonical_name="Kenya", slug="kenya")
    ids = SourceDocument(country_id=seed_country.id, publisher="World Bank", title="International Debt Statistics",
                         url=IDS_URL, doc_type=seed_source_doc.doc_type,
                         fetch_date=datetime(2026, 12, 1, tzinfo=timezone.utc))
    db_session.add_all([entity, ids])
    db_session.flush()

    def loan(lender, category, amount, doc, issued):
        return Loan(entity_id=entity.id, lender=lender, debt_category=category, principal=amount, outstanding=amount,
                    issue_date=issued, currency="KES", source_document_id=doc.id)

    year_end = datetime(2025, 12, 31, tzinfo=timezone.utc)
    july = datetime(2025, 7, 1, tzinfo=timezone.utc)
    db_session.add_all([
        loan("Domestic Treasury Bonds", DebtCategory.DOMESTIC_BONDS, 600, seed_source_doc, july),
        loan("Other Domestic Debt", DebtCategory.OTHER, 100, seed_source_doc, july),
        loan("Bilateral (China)", DebtCategory.EXTERNAL_BILATERAL, 300, ids, year_end),
    ])
    db_session.commit()
    return db_session


def test_other_domestic_debt_counts_as_domestic(client, register):
    """The Central Bank's own list of domestic debt has the KES 78.3B (Statistical Bulletin, June 2026, PDF p.57)."""
    data = client.get("/api/v1/debt/national").json()["data"]
    assert data["summary"]["domestic_debt"] == 700
    assert data["summary"]["domestic_percentage"] == 70.0
    assert data["categories"]["other"]["side"] == "domestic"
    assert data["categories"]["external_bilateral"]["side"] == "external"


def test_each_loan_names_its_side_and_balance_date(client, register):
    loans = {row["lender"]: row for row in client.get("/api/v1/debt/loans").json()["loans"]}
    assert loans["Other Domestic Debt"]["side"] == "domestic"
    assert loans["Bilateral (China)"]["side"] == "external"
    assert loans["Bilateral (China)"]["reporting_date"] == "2025-12-31"
    # A loan whose source gives no balance date says nothing about one.
    assert "reporting_date" not in loans["Domestic Treasury Bonds"]


def test_an_unknown_lender_is_not_given_a_side():
    from services.debt_side import loan_side

    assert loan_side("Someone new", "other") is None
    assert loan_side("Someone new", None) is None


def test_the_legal_limit_is_compared_in_present_value(client, db_session, seed_country, seed_source_doc, monkeypatch):
    import main

    main.clear_all_caches()
    db_session.add(FiscalSummary(fiscal_year="FY2026/27", unit="billion_kes", appropriated_budget=5485.7,
                                 source_document_id=seed_source_doc.id, page_ref="PDF p.11"))
    db_session.commit()
    anchor = client.get("/api/v1/fiscal/summary").json()["debt_anchor"]
    assert anchor["above_anchor"] is True and anchor["comparison_absent_reason"] is None
    assert anchor["present_value_pct_gdp"] == 66.9 and anchor["present_value_as_of"] == "2026-09-30"
    assert anchor["anchor_with_margin_pct_gdp"] == 60
    assert anchor["present_value_source"]["page"] == 1
    # The IMF's nominal ratio still is not the thing compared.
    assert "not comparable" in anchor["debt_to_gdp_basis"]


def test_learn_shows_the_same_debt_total_as_every_page(client, register, monkeypatch):
    import services.national_debt_headline as headline

    monkeypatch.setattr(headline, "national_debt_headline", lambda db: {
        "as_of": "2026-09-30", "total_debt_kes": 13_532_780_000_000, "source": {"publisher": "The National Treasury"}})
    figure = client.get("/api/v1/learn/civic-figures").json()["figures"]["public_debt"]
    assert (figure["value"], figure["as_of"], figure["source"]) == (
        13_532_780_000_000, "2026-09-30", "The National Treasury")
