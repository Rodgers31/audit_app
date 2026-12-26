"""Compare scores with the same scope and report the counties that qualify."""

from collections import defaultdict

from services import grades
from services.county_identity import OFFICIAL_COUNTY_CODES


def _evidence_scope(scorecard):
    return (
        tuple(scorecard["flagged_periods"]),
        tuple(item["year"] for item in scorecard["audit_opinion_history"]),
        scorecard["budget_period"] or "",
        scorecard["absorption_rate"] is not None,
        scorecard["flagged_budget_period"] is not None,
    )


def _groups(rows):
    """Counties by letter, worst findings first inside each letter.

    Twelve counties shared "rank 1". A rank says one county did better than
    another when only the letter is known, so pages should show these groups.
    """
    groups = []
    for _floor, letter in grades.BANDS:
        members = [row for row in rows if row["rank"] is not None and row["grade"] == letter]
        if members:
            members.sort(key=lambda row: (-row["serious_findings"], row["county_name"]))
            groups.append({
                "grade": letter,
                "label": grades.LABELS[letter],
                "count": len(members),
                "county_codes": [row["county_code"] for row in members],
            })
    return groups


def county_accountability_comparison(scorecards):
    """Rank the largest group with matching audit and budget evidence.

    A single score does not establish a standing. Equal scores share a rank.
    On equally sized groups, the latest audit period takes precedence.
    """
    cohorts = defaultdict(list)
    rows = {}
    for code, name in OFFICIAL_COUNTY_CODES.items():
        scorecard = scorecards.get(code)
        row = {
            "county_code": code,
            "county_name": name,
            "grade": None,
            "score": None,
            "serious_findings": None,
            "audit_periods": [],
            "budget_period": None,
            "rank": None,
            "exclusion_reason": "county_identity_unavailable",
        }
        rows[code] = row
        if scorecard is None:
            continue
        row.update(
            grade=scorecard["accountability_grade"],
            score=scorecard["accountability_score"],
            serious_findings=scorecard["critical_findings"],
            audit_periods=scorecard["flagged_periods"],
            budget_period=scorecard["budget_period"],
        )
        if row["score"] is None:
            row["exclusion_reason"] = scorecard["accountability_reason"]
        elif scorecard["withheld"]["count"]:
            row["exclusion_reason"] = "withheld_audit_evidence"
        elif not row["audit_periods"]:
            row["exclusion_reason"] = "audit_period_unavailable"
        else:
            cohorts[_evidence_scope(scorecard)].append(code)
            row["exclusion_reason"] = "different_evidence_scope"

    selected = max(
        (scope for scope, codes in cohorts.items() if len(codes) >= 2),
        key=lambda scope: (len(cohorts[scope]), scope[0][-1], scope),
        default=None,
    )
    comparison_scope = None
    ranked = []
    if selected is None:
        for codes in cohorts.values():
            for code in codes:
                rows[code]["exclusion_reason"] = "no_matching_counties"
    else:
        audit_periods, opinion_years, budget_period, absorption, flagged_share = selected
        comparison_scope = {
            "audit_periods": list(audit_periods),
            "opinion_years": list(opinion_years),
            "budget_period": budget_period or None,
            "includes_absorption": absorption,
            "includes_flagged_share": flagged_share,
        }
        ranked = sorted(cohorts[selected], key=lambda code: (-rows[code]["score"], code))
        prior_score = None
        for position, code in enumerate(ranked, start=1):
            row = rows[code]
            if row["score"] != prior_score:
                rank = position
            row.update(rank=rank, exclusion_reason=None)
            prior_score = row["score"]

    return {
        "comparison_scope": comparison_scope,
        "counties_ranked": len(ranked),
        "county_count": len(OFFICIAL_COUNTY_CODES),
        "groups": _groups(rows.values()),
        "counties": [*map(rows.get, ranked), *(row for row in rows.values() if row["rank"] is None)],
    }
