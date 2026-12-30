"""One name check for the Controller of Budget (#1324, B1, N3, E12).

The Counties page said "No published rate" for all 47 counties. Every rate was
there and checked. The report's document was stored as "Office of the
Controller of Budget (OCOB)", and the page accepts "Controller of Budget".
"""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest
from models import SourceDocument
from services.figure_qualification import ObservationIdentity, evaluate_qualification

REPORT = ("https://cob.go.ke/download/county-governments-budget-implementation-review-report-"
          "for-the-financial-year-2025-26/?wpdmdl=16482")
SPELLINGS = ("Controller of Budget", "Office of the Controller of Budget", " controller of budget ",
             "Office of the Controller of Budget (OCOB)", "Office of The Controller of Budget (OCoB)",
             "The Controller of Budget", "COB", "OCOB")
OTHERS = ("National Treasury", "Government of Kenya", "Office of the Auditor-General", "Not the Controller of Budget",
          "Controller of Budget fan page", "", None, 7)


@pytest.mark.parametrize("stored", SPELLINGS[:4])
def test_a_checked_figure_is_sent_with_the_name_the_pages_accept(stored):
    identity = ObservationIdentity(measure="allocated_amount", entity_id=1, geography="Baringo County",
                                   period="FY2025/26", unit="KES", basis="actual",
                                   dimensions={"category": "Total", "subcategory": None, "line_type": None})
    source = SimpleNamespace(id=2566, publisher=stored, url=REPORT, content_type="application/pdf", meta={})
    assert evaluate_qualification(identity, 1, source=source).publisher == "Controller of Budget"


def test_another_publisher_keeps_its_own_name():
    from services.publishers import published_name

    assert published_name("National Treasury") == "National Treasury"
    assert published_name(None) is None


def test_every_spelling_is_the_same_publisher_and_no_other_name_is():
    from services.publishers import is_controller_of_budget

    assert all(is_controller_of_budget(name) for name in SPELLINGS)
    assert not any(is_controller_of_budget(name) for name in OTHERS)


def test_the_database_filter_finds_the_same_names(db_session, seed_country):
    from services.publishers import controller_of_budget_criterion, is_controller_of_budget

    names = [n for n in SPELLINGS + OTHERS if isinstance(n, str) and n]
    for name in names:
        db_session.add(SourceDocument(country_id=seed_country.id, publisher=name, title=name, url=f"{REPORT}&n={name}",
                                      fetch_date=datetime.now(timezone.utc), doc_type="BUDGET"))
    db_session.commit()
    found = {p for (p,) in db_session.query(SourceDocument.publisher)
             .filter(controller_of_budget_criterion(SourceDocument.publisher))}
    assert found == {n for n in names if is_controller_of_budget(n)}


@pytest.mark.parametrize("stored", SPELLINGS[:4])
def test_a_county_budget_from_the_report_says_so_whatever_the_spelling(stored):
    """All 47 counties also came back with ``budget_source: null``, for the same reason."""
    from services.entity_financials import summary_budget_source

    summary = {"total_allocation": 10_075_960_000, "sources": [
        {"publisher": stored, "title": "Controller of Budget County BIRR FY2025/26", "url": REPORT}]}
    assert summary_budget_source(summary) == "cob_cbirr"
    assert summary_budget_source({**summary, "sources": [{**summary["sources"][0], "publisher": "National Treasury"}]}) is None


def test_no_filter_spells_the_name_out_for_itself():
    """The next filter that compares the name by hand fails here, not on a page."""
    import re

    root = Path(__file__).resolve().parents[1]
    by_hand = re.compile(r"""(?:==|!=|\bin)\s*[({\[]?\s*["'](?:the )?(?:office of (?:the )?)?controller of budget\b""", re.I)
    found = []
    files = [root / "main.py", *(root / "scripts").glob("*cob*.py")]
    files += [p for folder in ("services", "routers", "seeding") for p in (root / folder).rglob("*.py")]
    for path in files:
        if path.name == "publishers.py":
            continue
        text = path.read_text(encoding="utf-8")
        found += [f"{path.relative_to(root)}:{text[:hit.start()].count(chr(10)) + 1}" for hit in by_hand.finditer(text)]
    assert found == []
