"""Each nightly check passes on sound records and names the problem on broken ones."""
import importlib
import json

import pytest

from models import Audit
from services import audit_accounts, audit_plain_words
from test_audit_records import records  # noqa: F401  (a fixture)


def run(name, session):
    return importlib.import_module(f"seeding.nightly_checks.check_{name}").run(session)


def test_a_report_read_halfway_is_named(db_session, records):  # noqa: F811
    assert not any("national" in p for p in run("audit_reports_read_to_the_end", db_session))
    records["docs"]["nat"].meta = {"extraction_stats": {"last_paragraph": 999, "missing_paragraphs": 0}}
    db_session.commit()
    assert any("paragraph 999 of 2819" in p for p in run("audit_reports_read_to_the_end", db_session))


def test_a_county_with_no_findings_read_is_named(db_session, records):  # noqa: F811
    problems = run("audit_reports_read_to_the_end", db_session)
    assert any(p.startswith("The 2024/25 report on county executive offices") and "45 of 47" in p
               for p in problems)


def test_a_verdict_its_chapter_does_not_support_is_named(db_session, records, monkeypatch):  # noqa: F811
    check = "audit_verdicts_match_findings"
    # Tana River's accounts were rejected and it has a serious finding; Kericho has none here.
    county = next(p for p in run(check, db_session) if p.startswith("2024/25: "))
    assert "kericho" in county and "tana-river" not in county
    national = next(p for p in run(check, db_session) if "national accounts" in p)
    assert "their own chapter doesn't support" in national


def test_a_county_missing_from_a_years_list_is_named(db_session, records, monkeypatch):  # noqa: F811
    assert not any("kisii" in p for p in run("one_county_one_verdict", db_session))
    years = json.loads(json.dumps(audit_accounts.county_years()))
    years[3]["counties"]["kisiii"] = years[3]["counties"].pop("kisii")  # as the 2021/22 report prints it
    monkeypatch.setattr(audit_accounts, "county_years", lambda: years)
    assert "kisii has verdicts for 4 of 5 years." in run("one_county_one_verdict", db_session)


def test_new_findings_without_the_new_verdicts_are_named(db_session, records, monkeypatch):  # noqa: F811
    monkeypatch.setattr(audit_accounts, "county_years", lambda held=audit_accounts.county_years(): held[1:])
    assert any("would use the old verdict" in p for p in run("one_county_one_verdict", db_session))


@pytest.mark.parametrize("title,text,why", [
    ("Pending Bills", "", "only a heading"),
    ("Basis for Conclusion", "There were no material issues raised.", "no problem"),
    ("Unresolved Prior Year Matters", "Several issues were raised.", "last year's issues"),
])
def test_a_record_that_is_not_a_finding_is_named(db_session, records, title, text, why):  # noqa: F811
    assert run("every_finding_is_a_finding", db_session) == []
    records["add"]("State Department for Basic Education", "nat", "OAG-BB-2024/2025-V1066-P718", 246, title, text)
    problem, = run("every_finding_is_a_finding", db_session)
    assert why in problem and "oag:d8c72b4fbda2:p246:718" in problem


def test_a_background_amount_is_named(db_session, records):  # noqa: F811
    for row in db_session.query(Audit):
        row.amount = None
    db_session.commit()
    check = "audit_amounts_are_disputed_sums"
    # What the loader stores when it runs: the rule's own amount.
    amounts = {"OAG-CV-2024/2025-E4-P377": 20_000_000, "OAG-CV-2024/2025-E47-P1286": 40_000_000,
               "OAG-BB-2024/2025-V1066-P717": 7_000_000}
    for reference, amount in amounts.items():
        db_session.query(Audit).filter_by(external_reference=reference).one().amount = amount
    db_session.commit()
    assert run(check, db_session) == []
    db_session.query(Audit).filter_by(
        external_reference="OAG-CV-2024/2025-E4-P377").one().amount = 900_000_000  # the whole year's payments
    db_session.commit()
    problem, = run(check, db_session)
    assert "stored amount that is not the sum in question" in problem


def test_an_amount_nobody_printed_is_named(db_session, records):  # noqa: F811
    folder = records["words"] / "2024-25"
    folder.mkdir()
    (folder / "tana-river.json").write_text(json.dumps({"findings": {
        "oag:033e2aa26aa7:p377:377": {"amount": 920_000_000}}}))  # two sums added together
    audit_plain_words._entries.cache_clear()
    assert any("isn't in the auditor's words" in p for p in run("audit_amounts_are_disputed_sums", db_session))


def test_an_amount_above_the_whole_budget_is_named(db_session, records):  # noqa: F811
    from models import BudgetLine

    db_session.add(BudgetLine(
        entity_id=records["entities"]["Nairobi City County"].id, category="Total Budget",
        period_id=db_session.query(Audit).first().period_id, allocated_amount=1_000_000, currency="KES",
        source_document_id=records["docs"]["exec"].id))
    db_session.commit()
    assert any("above the county's whole yearly budget" in p
               for p in run("audit_amounts_are_disputed_sums", db_session))
