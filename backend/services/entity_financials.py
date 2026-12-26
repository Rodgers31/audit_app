"""Dated expenditure summaries. Ambiguous accounting is withheld, never added up."""
from collections import defaultdict
import math
from decimal import Decimal, InvalidOperation
from types import SimpleNamespace

if __package__.startswith('backend.'):
    from backend.models import BudgetLine, FiscalPeriod, SourceDocument
    from backend.services.county_budget import (
        CLASSIFICATION_CATEGORIES, BUDGET_PROVENANCE_LABELS, MODELLED_SECTOR_SPLIT_NOTE,
    )
    from backend.services.publication_gate import _has_page_locator, pending_period_compatible
    from backend.services.publishers import is_controller_of_budget, published_name
else:
    from models import BudgetLine, FiscalPeriod, SourceDocument
    from services.county_budget import (
        CLASSIFICATION_CATEGORIES, BUDGET_PROVENANCE_LABELS, MODELLED_SECTOR_SPLIT_NOTE,
    )
    from services.publication_gate import _has_page_locator, pending_period_compatible
    from services.publishers import is_controller_of_budget, published_name


def _budget_quality_label(value):
    """Normalize string labels only; unknown JSON shapes remain unclassified."""
    return value.strip().lower() if isinstance(value, str) else None


def _amount(value):
    if value is None or isinstance(value, bool):
        return None
    try:
        number = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None
    return (
        float(number)
        if number.is_finite() and number >= 0 and math.isfinite(float(number))
        else None
    )


def budget_evidence_is_unreported(quarantine_reason, basis, provenance, source_meta):
    """Reject explicit unreported evidence, without certifying unknown quality.

    Missing, unrecognized and non-string quality labels retain their existing
    unclassified behavior. This negative filter does not establish provenance;
    the summary's separate source, period and accounting checks still apply.
    """
    if quarantine_reason or getattr(basis, "value", basis) in {
        "modelled",
        "projected",
    }:
        return True
    entries = provenance if isinstance(provenance, list) else [provenance]
    entries = [*entries, source_meta]
    return any(
        isinstance(entry, dict)
        and (
            _budget_quality_label(entry.get("data_quality"))
            in {"modelled", "modeled", "estimated", "projected", "synthetic", "fixture"}
            or str(entry.get("dataset_id", "")).startswith(
                ("bootstrap", "enhanced_county_data")
            )
            or entry.get("source") == "bootstrap"
        )
        for entry in entries
    )


def budget_line_is_unreported(line):
    provenance = getattr(line, "provenance", None)
    if budget_evidence_is_unreported(line.quarantine_reason, line.basis, provenance, None):
        return True
    return budget_evidence_is_unreported(
        line.quarantine_reason,
        line.basis,
        provenance,
        getattr(line.source_document, "meta", None),
    )


def financial_summary(lines, period=None):
    """One entity, period, document and currency; Total takes precedence over parts.

    Sector rows lack a completeness contract, so cannot stand in for the whole
    budget. Two documents are competing accounts, not additive components.
    Source/page presence establishes traceability, not independent verification.
    """
    classified = defaultdict(list)
    for line in lines:
        category = (line.category or "").strip().lower()
        if category in CLASSIFICATION_CATEGORIES and not line.subcategory:
            classified[category].append(line)
    selected = classified.get("total", [])
    basis = "reported_total" if selected else "recurrent_plus_development"
    reason = None
    if not selected:
        selected = classified.get("recurrent", []) + classified.get("development", [])
        if not all(classified.get(cat) for cat in ("recurrent", "development")):
            reason = "incomplete_classification" if selected else "no_reported_total"
    source_ids = {line.source_document_id for line in selected}
    currencies = {line.currency for line in selected}
    sources = []
    for doc_id in sorted(source_ids, key=str):
        rows = [line for line in selected if line.source_document_id == doc_id]
        doc = rows[0].source_document
        sources.append(
            {
                "id": doc_id,
                "title": doc.title if doc else None,
                "publisher": published_name(doc.publisher) if doc else None,
                "url": doc.url if doc else None,
                "page_refs": sorted(
                    {
                        str(line.page_ref).strip()
                        for line in rows
                        if line.page_ref and str(line.page_ref).strip()
                    }
                ),
            }
        )
    if (
        period is None
        or not period.start_date
        or not period.end_date
        or period.end_date < period.start_date
    ):
        reason = "no_valid_period"
    elif any(line.period_id != period.id for line in selected):
        reason = "mixed_periods"
    elif len(source_ids) > 1:
        reason = "multiple_sources"
    elif len(currencies) > 1 or (selected and not all(currencies)):
        reason = "incompatible_currencies"
    elif any(
        len(classified[cat]) > 1
        for cat in (
            {"total"} if classified.get("total") else {"recurrent", "development"}
        )
    ):
        reason = "duplicate_classification"
    elif any(not (source["url"] or "").strip() for source in sources):
        reason = "source_document_has_no_url"
    elif any(
        line.page_ref
        and str(line.page_ref).strip()
        and not _has_page_locator(line.page_ref, allow_descriptive=True)
        for line in selected
    ):
        reason = "no_page_reference"
    elif any(budget_line_is_unreported(line) for line in selected):
        reason = "not_reported_actuals"

    def total(field):
        values = [_amount(getattr(line, field)) for line in selected]
        return (
            _amount(sum(values))
            if values and all(value is not None for value in values)
            else None
        )

    allocation = None if reason else total("allocated_amount")
    spent = None if reason else total("actual_spent")
    execution = (
        _amount(spent / allocation * 100) if allocation and spent is not None else None
    )
    absent = {}
    if allocation is None:
        absent["total_allocation"] = reason or "allocation_not_reported"
    if spent is None:
        absent["total_spent"] = reason or "spending_not_reported"
    if execution is None:
        absent["execution_rate"] = reason or (
            "spending_not_reported" if spent is None else "no_positive_allocation"
        )
    return {
        "fiscal_period": (
            {
                "id": period.id,
                "label": period.label,
                "start_date": period.start_date.isoformat()
                if period.start_date
                else None,
                "end_date": period.end_date.isoformat() if period.end_date else None,
            }
            if period
            else None
        ),
        "total_allocation": allocation,
        "total_spent": spent,
        "execution_rate": execution,
        "accounting_basis": basis if selected else None,
        "currency": next(iter(currencies)) if len(currencies) == 1 else None,
        "sources": sources,
        "absent_reasons": absent,
        "budget_lines_count": len(selected),
    }


def entity_financial_series(db, entity_ids):
    """One-snapshot summary inputs, without unrelated metadata or row notes.

    Only three source metadata members participate in the negative evidence
    filter. Keep their JSON types intact, including malformed values, so this
    projection cannot turn withheld figures into reported actuals.
    """
    if not entity_ids:
        return {}
    rows = (
        db.query(
            BudgetLine.entity_id, BudgetLine.period_id, BudgetLine.category,
            BudgetLine.subcategory, BudgetLine.source_document_id,
            BudgetLine.currency, BudgetLine.page_ref, BudgetLine.allocated_amount,
            BudgetLine.actual_spent, BudgetLine.quarantine_reason, BudgetLine.basis,
            BudgetLine.provenance,
            FiscalPeriod.id.label("fiscal_id"), FiscalPeriod.label,
            FiscalPeriod.start_date, FiscalPeriod.end_date,
            SourceDocument.id.label("document_id"), SourceDocument.title,
            SourceDocument.publisher, SourceDocument.url,
            SourceDocument.meta["data_quality"].label("source_quality"),
            SourceDocument.meta["dataset_id"].label("source_dataset"),
            SourceDocument.meta["source"].label("source_origin"),
        )
        .outerjoin(FiscalPeriod, BudgetLine.period_id == FiscalPeriod.id)
        .outerjoin(SourceDocument, BudgetLine.source_document_id == SourceDocument.id)
        .filter(BudgetLine.entity_id.in_(entity_ids))
        .all()
    )
    lines = []
    for row in rows:
        fields = dict(row._mapping)
        fields["period"] = SimpleNamespace(
            id=row.fiscal_id, label=row.label,
            start_date=row.start_date, end_date=row.end_date,
        ) if row.fiscal_id is not None else None
        fields["source_document"] = SimpleNamespace(
            title=row.title, publisher=row.publisher, url=row.url,
            meta={"data_quality": row.source_quality,
                  "dataset_id": row.source_dataset, "source": row.source_origin},
        ) if row.document_id is not None else None
        lines.append(SimpleNamespace(**fields))
    grouped = defaultdict(lambda: defaultdict(list))
    for line in lines:
        grouped[line.entity_id][line.period_id].append(line)
    result = {}
    for entity_id, periods in grouped.items():
        ordered = sorted(
            periods.values(),
            key=lambda rows: (
                rows[0].period.start_date,
                rows[0].period.end_date,
                rows[0].period_id,
            ),
            reverse=True,
        )
        result[entity_id] = [
            financial_summary(rows, rows[0].period) for rows in ordered
        ]
    return result


def summary_budget_source(summary):
    """A classification row cannot establish who published its report.

    Keep the existing CBIRR code only when the selected document identifies
    both the publisher and report series. Other publishers retain their exact
    document metadata in ``sources`` without inheriting a CoB attribution.
    """
    if summary["total_allocation"] is None or not summary["sources"]:
        return None
    for source in summary["sources"]:
        title = " ".join((source.get("title") or "").casefold().split())
        if not is_controller_of_budget(source.get("publisher")):
            return None
        # The nightly registers it as "Controller of Budget County BIRR FY2025/26".
        if (
            not ("county" in title and "budget implementation review" in title)
            and "cbirr" not in title and "county birr" not in title
        ):
            return None
    return "cob_cbirr"


def publish_county_budget(payload, summary, *, comprehensive=False):
    """Use the same accounting contract for county map, list and detail figures."""
    allocation, spent, rate = (
        summary[key] for key in ("total_allocation", "total_spent", "execution_rate")
    )
    valid = allocation is not None
    source_code = summary_budget_source(summary)
    published = {
        "total_allocated": allocation,
        "total_spent": spent,
        "utilization_rate": rate,
        "fiscal_period": summary["fiscal_period"],
        "sources": summary["sources"],
        "accounting_basis": summary["accounting_basis"],
        "absent_reasons": summary["absent_reasons"],
    }
    if comprehensive:
        payload["budget"].update(published)
        payload["budget"]["source"] = source_code
        payload["data_sources"]["budget"] = (
            BUDGET_PROVENANCE_LABELS.get(source_code) or "; ".join(
                " — ".join(value for value in (source.get("publisher"), source.get("title")) if value)
                for source in summary["sources"]
            ) or None
        ) if valid else None
        if valid and source_code == "cob_cbirr" and payload["budget"].get("sector_breakdown"):
            payload["data_sources"]["budget"] += MODELLED_SECTOR_SPLIT_NOTE
        payload["budget"]["per_capita_budget"] = (
            round(allocation / payload["demographics"]["population"], 2)
            if allocation is not None and payload["demographics"].get("population")
            and payload["demographics"].get("population_source")
            else None
        )
        payload["financial_summary"]["budget_execution_rate"] = rate
        for section, key, amount in [
            ("debt", "debt_to_budget_ratio", payload["debt"].get("total_debt")),
            (
                "financial_summary",
                "pending_bills_ratio",
                payload["debt"].get("pending_bills"),
            ),
        ]:
            if key == "pending_bills_ratio":
                selection = payload["debt"].get("pending_bills_selection") or {}
                sources = selection.get("sources") or []
                if len(sources) != 1 or not pending_period_compatible(
                    selection.get("as_at"),
                    sources[0].get("fiscal_year"),
                    summary["fiscal_period"],
                    budget_currency=summary["currency"],
                ):
                    amount = None
            if key == "debt_to_budget_ratio":
                from services.financial_publication import county_debt_budget_ratio

                payload["debt"].update(county_debt_budget_ratio(payload["debt"], summary))
            else:
                payload[section][key] = (
                    amount / allocation * 100 if allocation and amount is not None else None
                )
        if not allocation or spent is None:
            for key in ("health_score", "grade", "debt_sustainability"):
                payload["financial_summary"][key] = None
            for key in ("health_score", "grade"):
                payload["audit"][key] = None
        if not valid:
            payload["budget"].update(
                source=None,
                development_budget=None,
                recurrent_budget=None,
                sector_breakdown={},
            )
            payload["data_sources"]["budget"] = None
    else:
        payload.update(
            budget_source=source_code,
            financial_summary=summary,
            total_budget=allocation,
            budget_2025=allocation,
            total_spent=spent,
            budget_utilization=rate,
        )
        if not allocation or spent is None:
            payload.update(financial_health=None, financial_health_score=None)
        if not valid:
            payload.update(
                budget_source=None,
                development_budget=None,
                recurrent_budget=None,
                sector_breakdown={},
            )
    return payload
