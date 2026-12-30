"""Coverage for counts from the county list's accepted findings."""

from datetime import date

from sqlalchemy import func

from models import Audit, Severity
from services.publication_gate import (
    annual_fiscal_year,
    publishable_audit_criterion,
    retired_audit_fixture_criterion,
)


def withheld_findings_by_entity(db, entity_scope):
    """Count source-gate exclusions in one batch, including withheld-only counties."""
    return dict(
        db.query(Audit.entity_id, func.count(Audit.id))
        .filter(entity_scope, ~publishable_audit_criterion(), ~retired_audit_fixture_criterion())
        .group_by(Audit.entity_id)
        .all()
    )


def county_finding_coverage(findings, withheld):
    """Summarize admitted rows before the preview limit, independent of budget FY."""
    periods = set()
    unassigned = 0
    for finding in findings:
        fy = annual_fiscal_year(finding.audit_period)
        if (
            fy is None
            or not finding.audit_period_start
            or not finding.audit_period_end
            or finding.audit_period_start.date() != date(fy[0], 7, 1)
            or finding.audit_period_end.date() != date(fy[1], 6, 30)
            or finding.audit_year not in (None, fy[1])
        ):
            unassigned += 1
        else:
            periods.add(f"FY{fy[0]:04d}/{fy[1] % 100:02d}")

    return {
        "critical_count": sum(finding.severity == Severity.CRITICAL for finding in findings) if findings else None,
        "audit_periods": sorted(periods),
        "findings_without_period": unassigned,
        "withheld_findings": withheld,
    }
