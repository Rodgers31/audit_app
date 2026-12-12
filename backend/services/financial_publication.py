"""Nullable financial fields at publishing boundaries; zero requires a value."""
from services.entity_financials import _amount


def monetary_fields(row, fields, *, scale=1, unit_valid=True):
    """Preserve measured zero and explain missing, malformed or unsupported units."""
    values, reasons = {}, {}
    for field in fields:
        raw = getattr(row, field, None)
        amount = _amount(raw) if unit_valid else None
        values[field] = amount / scale if amount is not None else None
        if amount is None:
            reasons[field] = (
                "unsupported_unit"
                if not unit_valid
                else "not_reported"
                if raw is None
                else "invalid_amount"
            )
    return {**values, "absent_reasons": reasons}


FISCAL_MONEY_FIELDS = (
    "appropriated_budget",
    "total_revenue",
    "tax_revenue",
    "non_tax_revenue",
    "total_borrowing",
    "debt_service_cost",
    "development_spending",
    "recurrent_spending",
    "county_allocation",
)


def fiscal_history_entry(row):
    """Convert a raw-KES account independently; never fill gaps from another year."""
    from services.fiscal_qualification import fiscal_values
    qualified = fiscal_values(row)
    money = {field: qualified[field] / 1e9 if qualified[field] is not None else None
             for field in FISCAL_MONEY_FIELDS}
    money["absent_reasons"] = qualified["absent_reasons"]
    ratio = {"borrowing_pct_of_budget": qualified["borrowing_pct_of_budget"],
             "absent_reasons": {}}
    meta = row.meta if isinstance(row.meta, dict) else {}
    return {
        "fiscal_year": row.fiscal_year,
        "measure_qualifications": qualified["measure_qualifications"],
        "unit": "billion_kes",
        **money,
        "borrowing_pct_of_budget": ratio["borrowing_pct_of_budget"],
        "absent_reasons": {**money["absent_reasons"], **ratio["absent_reasons"]},
        "budget_basis": meta.get("budget_basis"),
        "budget_basis_source": qualified["measure_qualifications"].get("appropriated_budget", {}).get("source"),
        "metadata_absent_reason": "invalid_metadata"
        if row.meta is not None and not isinstance(row.meta, dict)
        else None,
        "source_document_id": row.source_document_id,
        "page_ref": row.page_ref,
    }


def _debt_reporting_date(loan):
    from datetime import date

    provenance = getattr(loan, "provenance", None)
    entries = provenance if isinstance(provenance, list) else [provenance]
    dates = set()
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        for key in ("as_at", "as_of"):
            if key not in entry:
                continue
            try:
                dates.add(date.fromisoformat(entry[key]).isoformat())
            except (TypeError, ValueError):
                return None, "invalid_reporting_date"
    if len(dates) > 1:
        return None, "conflicting_reporting_dates"
    return next(iter(dates), None), None


def _loan_unreported(loan):
    from services.entity_financials import budget_evidence_is_unreported

    basis = getattr(loan, "basis", None)
    basis_value = getattr(basis, "value", basis)
    return basis_value not in (None, "actual") or budget_evidence_is_unreported(
        getattr(loan, "quarantine_reason", None),
        basis,
        getattr(loan, "provenance", None),
        getattr(getattr(loan, "source_document", None), "meta", None),
    )


def county_debt_instrument_fields(loan):
    fields = monetary_fields(
        loan,
        ("principal", "outstanding"),
        unit_valid=getattr(loan, "currency", None) == "KES",
    )
    rate = monetary_fields(loan, ("interest_rate",))
    fields["interest_rate"] = rate["interest_rate"]
    fields["absent_reasons"].update(rate["absent_reasons"])
    failure = getattr(loan, "observation_failure", None)
    if failure or _loan_unreported(loan):
        reason = failure or "unreported_accounting_basis"
        fields.update(
            principal=None,
            outstanding=None,
            interest_rate=None,
            absent_reasons={
                "principal": reason,
                "outstanding": reason,
                "interest_rate": reason,
            },
        )
    if getattr(loan, "county_instrument", False):
        fields.update(
            instrument_namespace=loan.identity_namespace,
            instrument_reference=loan.instrument_reference,
            observation_id=loan.observation_id,
            observation_revision=loan.observation_revision,
        )
    return fields


def _instrument_identity(loan):
    if getattr(loan, "county_instrument", False):
        namespace = getattr(loan, "identity_namespace", None)
        reference = getattr(loan, "instrument_reference", None)
        if not all(isinstance(v, str) and v.strip() for v in (namespace, reference)):
            return None, "ambiguous_instrument_identity"
        return ("county_identifier", namespace, reference), None
    provenance = getattr(loan, "provenance", None)
    entries = provenance if isinstance(provenance, list) else [provenance]
    identifiers = set()
    for entry in entries:
        if isinstance(entry, dict):
            for key in ("source_instrument_id", "instrument_id", "loan_reference"):
                raw = entry.get(key)
                if isinstance(raw, str) and raw.strip():
                    identifiers.add(raw.strip())
    if len(identifiers) > 1:
        return None, "conflicting_instrument_identity"
    if identifiers:
        return ("source_identifier", next(iter(identifiers))), None
    # Lender/date can establish ambiguity, never proven duplicate borrowing.
    return (
        "lender_date",
        " ".join(str(loan.lender).casefold().split()),
        getattr(loan, "issue_date", None),
    ), None


def eligible_county_debt_rows(loans):
    """One eligibility cohort shared by totals and their breakdowns."""
    from models import DebtCategory
    from services.publication_gate import (
        county_debt_instrument_failure,
        loan_is_modelled_fixture,
    )

    return [
        loan
        for loan in loans or []
        if getattr(loan, "debt_category", None) != DebtCategory.PENDING_BILLS
        and not loan_is_modelled_fixture(loan)
        and not county_debt_instrument_failure(loan)
    ]


def county_debt_summary(loans, *, source_coverage=None):
    """Selected eligible instruments' outstanding balances, excluding arrears.

    This is a sum of the selected instrument rows, not proof of complete county
    liability coverage. One balance may stand alone without a reporting date;
    addition requires a common explicit reporting date, entity and actual basis.
    Original principal never substitutes for outstanding, even at zero.
    """
    rows = eligible_county_debt_rows(loans)
    reason = "no_eligible_instruments" if not rows else None
    amounts, dates, bases, entities = [], set(), set(), set()
    for loan in rows:
        amount = _amount(getattr(loan, "outstanding", None))
        amounts.append(amount)
        day, date_reason = _debt_reporting_date(loan)
        dates.add(day)
        basis = getattr(loan, "basis", None)
        basis_value = getattr(basis, "value", basis)
        bases.add(
            basis_value
            if isinstance(basis_value, (str, type(None)))
            else "invalid_basis"
        )
        entities.add(getattr(loan, "entity_id", None))
        if reason is None:
            if getattr(loan, "observation_failure", None):
                reason = loan.observation_failure
            elif getattr(loan, "source_document", None) is None:
                reason = "no_source_document"
            elif getattr(loan, "currency", None) != "KES":
                reason = "unsupported_currency"
            elif amount is None:
                reason = "outstanding_not_reported_or_invalid"
            elif _loan_unreported(loan):
                reason = "unreported_accounting_basis"
            elif date_reason:
                reason = date_reason
    if reason is None and len(rows) > 1:
        if len(entities) != 1 or None in entities:
            reason = "incompatible_entities"
        elif len(dates) != 1 or None in dates:
            reason = "incompatible_or_missing_reporting_dates"
        elif bases != {"actual"}:
            reason = "incompatible_or_missing_accounting_basis"
        else:
            identities = [_instrument_identity(loan) for loan in rows]
            identity_reasons = [failure for _, failure in identities if failure]
            if identity_reasons:
                reason = identity_reasons[0]
            elif len({identity for identity, _ in identities}) != len(rows):
                reason = (
                    "ambiguous_instrument_identity"
                    if any(identity[0] == "lender_date" for identity, _ in identities)
                    else "duplicate_instrument_observations"
                )
    # No automatic backfill or equivalence assertion for historical Loan JSON.
    # An old account may describe the same borrowing as an explicit instrument.
    if reason is None and {
        bool(getattr(row, "county_instrument", False)) for row in rows
    } == {True, False}:
        reason = "mixed_instrument_representations"
    total = sum(amounts) if reason is None else None
    total = _amount(total)
    if total is None and reason is None:
        reason = "invalid_total"
    return {
        "total_debt": total,
        "total_debt_absent_reason": reason,
        "debt_currency": "KES"
        if rows and all(getattr(loan, "currency", None) == "KES" for loan in rows)
        else None,
        "debt_accounting_basis": "selected_instrument_outstanding",
        "debt_as_at": next(iter(dates)) if len(dates) == 1 else None,
        "debt_basis": "actual" if bases == {"actual"} else None,
        "debt_coverage": "selected_eligible_instruments_only",
        "debt_source_coverage": _county_source_coverage(source_coverage, rows, total, dates, bases),
    }


def _county_source_coverage(coverage, rows, total, dates, bases):
    """Source absence cannot create stock or a zero observation."""
    from dataclasses import asdict
    from datetime import datetime, timezone
    from services.audit_citations import safe_source_url
    from services.county_borrowing_scope_reviews import CountyBorrowingScopeReview
    status, sources = 'not_integrated', []
    if coverage is not None:
        if type(coverage) is not dict:
            raise ValueError('County borrowing coverage must be a metadata object')
        status, sources = coverage.get('status'), coverage.get('sources')
        valid = (status in ('not_integrated', 'not_reported_in_checked_source',
                            'withheld_or_conflicting', 'selected_instrument_stock',
                            'dated_explicit_zero')
                 and coverage.get('complete_liability_coverage') is False
                 and type(sources) is list and len(sources) <= 8 and all(
            type(s) is dict and safe_source_url(s.get('url'))
            and all(type(s.get(k)) is int and s[k] > 0 for k in ('source_document_id', 'extraction_id'))
            and type(s.get('scope')) is str and 0 < len(s['scope']) <= 200
            and type(s.get('pdf_pages')) is list and 1 <= len(s['pdf_pages']) <= 4
            and all(type(p) is int and 0 < p <= 5000 for p in s['pdf_pages'])
            for s in sources))
        if status == 'not_reported_in_checked_source' and not sources:
            valid = False
        if not valid:
            status, sources = 'withheld_or_conflicting', []
    # A valid independently selected balance cannot erase conflicting or
    # malformed source-coverage evidence. The amount and coverage are separate.
    if total is not None and status != 'withheld_or_conflicting':
        status = ('dated_explicit_zero' if total == 0 and len(dates) == 1 and None not in dates
                  and bases == {'actual'} else 'selected_instrument_stock')
    elif total is None and (rows or status not in ('not_integrated', 'not_reported_in_checked_source', 'withheld_or_conflicting')):
        status = 'withheld_or_conflicting'
    elif status == 'not_reported_in_checked_source' and not sources:
        status = 'withheld_or_conflicting'
    result = {'status': status, 'sources': sources, 'complete_liability_coverage': False}
    review = coverage.get('reviewed_scope') if coverage is not None else None
    if (isinstance(review, CountyBorrowingScopeReview)
            and review.scope_reviewed_on <= datetime.now(timezone.utc).date()
            and review.sources and all(safe_source_url(source.url) for source in review.sources)):
        result['reviewed_scope'] = {**asdict(review), 'scope_reviewed_on': review.scope_reviewed_on.isoformat()}
    return result


def county_debt_budget_ratio(debt, budget):
    """Stock at the budget period's exact closing day / that period's allocation.

    Issue dates are never stock dates. A missing as-of date cannot borrow the
    selected budget year. Zero debt is a ratio of zero only over a positive,
    compatible allocation; a zero/missing denominator is an absent ratio.
    """
    from datetime import date

    amount = _amount(debt.get("total_debt"))
    allocation = _amount(budget.get("total_allocation"))
    budget_reasons = budget.get("absent_reasons")
    allocation_reason = (
        budget_reasons.get("total_allocation")
        if isinstance(budget_reasons, dict)
        else None
    )
    reason = debt.get("total_debt_absent_reason") or allocation_reason
    if reason:
        pass  # Explicit rejection always outranks a contradictory numeric value.
    elif amount is None:
        reason = reason or "debt_not_reported_or_invalid"
    elif allocation is None:
        reason = "budget_not_reported_or_invalid"
    elif allocation == 0:
        reason = "zero_budget_denominator"
    elif debt.get("debt_basis") != "actual":
        reason = "incompatible_or_missing_accounting_basis"
    elif debt.get("debt_currency") != "KES" or budget.get("currency") != "KES":
        reason = "incompatible_or_missing_currency"
    else:
        period = budget.get("fiscal_period")
        try:
            if not isinstance(period, dict) or not period.get("start_date"):
                raise ValueError("No dated period")
            day = date.fromisoformat(debt.get("debt_as_at"))
            start = date.fromisoformat(period["start_date"][:10])
            end = date.fromisoformat(period["end_date"][:10])
            if start > end or day != end:
                raise ValueError("Incompatible stock date")
        except (TypeError, ValueError, KeyError):
            reason = "incompatible_or_missing_budget_period"
    value = amount / allocation * 100 if reason is None else None
    value = _amount(value)
    if value is None and reason is None:
        reason = "invalid_ratio"
    return {"debt_to_budget_ratio": value, "debt_to_budget_ratio_absent_reason": reason}
