"""County audit grades count the auditor's newest verdict, on one A to F scale."""
import pytest

import main
from services import grades
from services.audit_accounts import county_verdicts, newest_county_verdict
from services.entity_financials import financial_summary


@pytest.mark.parametrize("score,letter", [
    (100, "A"), (85, "A"), (84.9, "B"), (70, "B"), (69.9, "C"), (55, "C"), (54.9, "D"), (40, "D"),
    (39.9, "F"), (0, "F"), (None, None), (float("nan"), None), (101, None), (True, None)])
def test_one_scale_of_letters(score, letter):
    assert grades.letter(score) == letter


def score(verdicts, findings=()):
    return main._score_county_accountability(list(findings), 0, None, financial_summary([], None), verdicts)


def finding():
    from datetime import datetime
    from types import SimpleNamespace
    from models import Severity

    period = SimpleNamespace(id=1, label="FY2024/25", start_date=datetime(2024, 7, 1), end_date=datetime(2025, 6, 30))
    return SimpleNamespace(
        id=1, severity=Severity.WARNING, audit_opinion="Unqualified", audit_year=2025, amount=5, period_id=1,
        period=period, query_type="x", finding_text="t", status="published_report", page_ref="p.1",
        external_reference="r", provenance=[], source_document=None, follow_up_status=None)


@pytest.mark.parametrize("county,points,letter", [
    ("Makueni", 0, "A"), ("Nairobi", -15, "A"), ("Tana River", -40, "C"), ("Kericho", -40, "C")])
def test_the_verdict_takes_its_points_whatever_the_rows_say(county, points, letter):
    """The row says "Unqualified", as an assembly's does. The executive's verdict counts."""
    card = score(county_verdicts(county), [finding()])
    assert card["accountability_score"] == 100 + points
    assert card["accountability_grade"] == letter


def test_an_older_rejection_is_shown_and_not_scored():
    held = county_verdicts("Kisii")
    assert [v["year"] for v in held] == ["2024/25", "2023/24", "2022/23", "2021/22", "2020/21"]
    older = [{**v, "verdict": "parts" if v["newest"] else "wrong"} for v in held]
    card = score(older, [finding()])
    assert card["accountability_score"] == 85
    assert [h["opinion"] for h in card["audit_opinion_history"]].count("Adverse") == 4


def test_a_county_missing_from_the_newest_list_has_no_newest_verdict():
    assert newest_county_verdict("Atlantis") is None
    assert newest_county_verdict("Murang’a County")["verdict"] == "parts"
