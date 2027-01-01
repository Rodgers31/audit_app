"""The figures a source holds, one row at a time, and what a read changes.

One figure is one row of ours: one line of a county's budget, one month of
inflation. Every reader asks the database for its columns, never for the objects
the writers hold, so a figure is compared as it is stored and not as it was typed.
"""
from __future__ import annotations

import hashlib
import json
import re
from collections import Counter
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Callable, NamedTuple, Optional

from sqlalchemy import func, select

from models import (
    BudgetLine, DebtCategory, DebtTimeline, EconomicIndicator, Entity, EntityType, FiscalPeriod, FiscalSummary, GDPData,
    ImfWeoObservation, Loan, PopulationData, PovertyIndex, QuickQuestion, RevenueBySource,
)

#: How many changes travel with a result. The counts always cover all of them.
MOST_SHOWN = 200
KES, BILLIONS, PERCENT, PEOPLE = "KES", "KES billion", "percent", "people"


class Part(NamedTuple):
    label: str
    unit: Optional[str]
    value: Optional[str]


class Figure(NamedTuple):
    place: str
    what: str
    period: Optional[str]
    parts: tuple[Part, ...]


Figures = dict[tuple, Figure]


def _plain(value: Any) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, (Decimal, int, float)) and not isinstance(value, bool):
        number = Decimal(str(value))
        return format(number, "f") if number.is_finite() else None
    return str(value)


def _parts(*given: tuple[str, Optional[str], Any]) -> tuple[Part, ...]:
    return tuple(Part(label, unit_in_words(unit), _plain(value)) for label, unit, value in given)


def _year(label: Optional[str]) -> Optional[str]:
    """``FY2025/26 Q1`` is "2025/26 Q1": the way the pages write a year."""
    return re.sub(r"^FY\s*", "", label.strip()) if label else None


#: Units are stored under several names. A price index has none worth saying.
_UNITS = {"index_2010_100": None, "KES_millions": "KES million", "KES_million": "KES million", "billion_KES": BILLIONS,
          "persons": PEOPLE}


def unit_in_words(unit: Optional[str]) -> Optional[str]:
    return None if unit is None else _UNITS.get(unit, unit.replace("_", " "))


def _words(name: str) -> str:
    """A stored name as words: ``govt_revenue`` is "Govt revenue"."""
    return name.replace("_", " ").strip().capitalize() if name.islower() else name


def _month(day: Any) -> Optional[str]:
    return f"{day:%B %Y}" if isinstance(day, (date, datetime)) else None


# ── One reader for each source ───────────────────────────────────────────────

def _budget_lines(session, where) -> Figures:
    found = session.execute(
        select(Entity.slug, Entity.canonical_name, FiscalPeriod.label, BudgetLine.category, BudgetLine.subcategory,
               BudgetLine.allocated_amount, BudgetLine.actual_spent, BudgetLine.committed_amount, BudgetLine.currency)
        .join(Entity, BudgetLine.entity_id == Entity.id).join(FiscalPeriod, BudgetLine.period_id == FiscalPeriod.id)
        .where(where))
    return {
        (slug, period, category, subcategory or ""): Figure(
            place, f"{category}: {subcategory}" if subcategory else category, _year(period),
            _parts(("Budget", money, budget), ("Spent", money, spent), ("Promised", money, promised)))
        for slug, place, period, category, subcategory, budget, spent, promised, money in found
    }


def _county_budgets(session) -> Figures:
    return _budget_lines(session, Entity.type == EntityType.COUNTY)


def _national_spending(session) -> Figures:
    return _budget_lines(session, Entity.type != EntityType.COUNTY)


_INDICATORS = {
    "inflation_rate_12m": "Inflation over 12 months", "inflation_rate": "Inflation over the year",
    "unemployment_rate": "People without work", "gdp_growth_rate": "Growth of the economy",
    "total_national_gdp": "Size of the economy", "cpi_index": "Price index",
    "govt_revenue_pct_gdp": "Government income, share of the economy",
    "govt_expenditure_pct_gdp": "Government spending, share of the economy",
}


def _prices_and_jobs(session) -> Figures:
    found = session.execute(
        select(EconomicIndicator.indicator_type, EconomicIndicator.indicator_date, EconomicIndicator.value,
               EconomicIndicator.unit, Entity.slug, Entity.canonical_name)
        .outerjoin(Entity, EconomicIndicator.entity_id == Entity.id))
    return {
        (kind, day.isoformat(), slug or ""): Figure(
            place or "Kenya", _INDICATORS.get(kind, _words(kind)), _month(day), _parts(("Figure", unit, value)))
        for kind, day, value, unit, slug, place in found
    }


def _population(session) -> Figures:
    found = session.execute(
        select(Entity.slug, Entity.canonical_name, PopulationData.year, PopulationData.total_population,
               PopulationData.male_population, PopulationData.female_population)
        .outerjoin(Entity, PopulationData.entity_id == Entity.id))
    return {
        (slug or "", year): Figure(place or "Kenya", "People", str(year), _parts(
            ("All", PEOPLE, everyone), ("Men", PEOPLE, men), ("Women", PEOPLE, women)))
        for slug, place, year, everyone, men, women in found
    }


def _governors(session) -> Figures:
    found = session.execute(
        select(Entity.slug, Entity.canonical_name, Entity.meta["governor"].as_string(),
               Entity.meta["deputy_governor"].as_string()).where(Entity.type == EntityType.COUNTY))
    return {
        (slug,): Figure(place, "Governor", None, _parts(("Governor", None, governor), ("Deputy governor", None, deputy)))
        for slug, place, governor, deputy in found if governor or deputy
    }


def _loans(session, where, *, bills: bool) -> Figures:
    found = session.execute(
        select(Entity.slug, Entity.canonical_name, Loan.lender, Loan.issue_date, Loan.principal, Loan.outstanding,
               Loan.interest_rate, Loan.currency)
        .join(Entity, Loan.entity_id == Entity.id).where(where).order_by(Loan.issue_date, Loan.id))
    figures: Figures = {}
    seen: Counter = Counter()
    for slug, place, lender, day, borrowed, owed, rate, money in found:
        parts = (("Owed", money, owed),) if bills else (
            ("Owed", money, owed), ("Borrowed", money, borrowed), ("Interest rate", PERCENT, rate))
        seen[slug, lender] += 1
        figures[slug, lender, seen[slug, lender]] = Figure(place, lender, None if bills else _month(day), _parts(*parts))
    return figures


def _who_kenya_owes(session) -> Figures:
    return _loans(session, (Entity.type == EntityType.NATIONAL)
                  & Loan.debt_category.is_distinct_from(DebtCategory.PENDING_BILLS), bills=False)


def _unpaid_bills(session) -> Figures:
    return _loans(session, Loan.debt_category == DebtCategory.PENDING_BILLS, bills=True)


def _debt_over_the_years(session) -> Figures:
    found = session.execute(select(DebtTimeline.year, DebtTimeline.external, DebtTimeline.domestic, DebtTimeline.total,
                                   DebtTimeline.gdp, DebtTimeline.gdp_ratio, DebtTimeline.unit))
    return {
        (year,): Figure("Kenya", "Debt", str(year), _parts(
            ("Owed abroad", money, abroad), ("Owed at home", money, home), ("Owed in all", money, everything),
            ("Size of the economy", money, economy), ("Debt, share of the economy", PERCENT, share)))
        for year, abroad, home, everything, economy, share, money in found
    }


_TOTALS = (
    ("Budget", "appropriated_budget", KES), ("Income", "total_revenue", KES), ("Taxes", "tax_revenue", KES),
    ("Other income", "non_tax_revenue", KES), ("Borrowing", "total_borrowing", KES),
    ("Borrowing, share of the budget", "borrowing_pct_of_budget", PERCENT), ("Paid on debt", "debt_service_cost", KES),
    ("Paid on debt, from each shilling", "debt_service_per_shilling", None), ("Debt limit", "debt_ceiling", KES),
    ("Debt", "actual_debt", KES), ("Debt limit used", "debt_ceiling_usage_pct", PERCENT),
    ("Spent on building", "development_spending", KES), ("Spent on running costs", "recurrent_spending", KES),
    ("Sent to counties", "county_allocation", KES),
)


def _yearly_budget_totals(session) -> Figures:
    columns = [getattr(FiscalSummary, name) for _, name, _ in _TOTALS]
    return {
        (year,): Figure("Kenya", "Budget totals", _year(year), _parts(
            *((label, unit, value) for (label, _, unit), value in zip(_TOTALS, values))))
        for year, *values in session.execute(select(FiscalSummary.fiscal_year, *columns))
    }


def _taxes_by_type(session) -> Figures:
    found = session.execute(select(
        RevenueBySource.fiscal_year, RevenueBySource.revenue_type, RevenueBySource.amount_billion_kes,
        RevenueBySource.target_billion_kes, RevenueBySource.performance_pct, RevenueBySource.share_of_total_pct,
        RevenueBySource.yoy_growth_pct))
    return {
        (year, kind): Figure("Kenya", kind, _year(year), _parts(
            ("Collected", BILLIONS, collected), ("Target", BILLIONS, target), ("Share of the target", PERCENT, reached),
            ("Share of all", PERCENT, share), ("Change in a year", PERCENT, growth)))
        for year, kind, collected, target, reached, share, growth in found
    }


def _learn_pages(session) -> Figures:
    found = session.execute(select(
        QuickQuestion.question_text, QuickQuestion.correct_answer, QuickQuestion.option_a, QuickQuestion.option_b,
        QuickQuestion.option_c, QuickQuestion.option_d, QuickQuestion.explanation, QuickQuestion.is_active)
        .order_by(QuickQuestion.id))
    figures: Figures = {}
    for question, right, a, b, c, d, why, shown in found:
        figures.setdefault((question,), Figure("Learn", question, None, _parts(
            ("Right answer", None, right), ("Answer A", None, a), ("Answer B", None, b), ("Answer C", None, c),
            ("Answer D", None, d), ("Why", None, why), ("On the site", None, "Yes" if shown else "No"))))
    return figures


def _size_of_the_economy(session) -> Figures:
    figures: Figures = {
        ("economy", year, quarter or ""): Figure("Kenya", "Size of the economy", f"{year} {quarter}" if quarter else str(year),
                                                 _parts(("Size", money, size), ("Growth", PERCENT, growth)))
        for year, quarter, size, growth, money in session.execute(
            select(GDPData.year, GDPData.quarter, GDPData.gdp_value, GDPData.gdp_growth_rate, GDPData.currency)
            .where(GDPData.entity_id.is_(None)))
    }
    for year, poor, very_poor, gap in session.execute(
            select(PovertyIndex.year, PovertyIndex.poverty_headcount_rate, PovertyIndex.extreme_poverty_rate,
                   PovertyIndex.gini_coefficient).where(PovertyIndex.entity_id.is_(None))):
        figures["poverty", year, ""] = Figure("Kenya", "Poverty", str(year), _parts(
            ("Poor people", PERCENT, poor), ("Very poor people", PERCENT, very_poor), ("Income gap, 0 to 1", None, gap)))
    return figures


_FORECASTS = {
    "GGXWDG_NGDP": ("Debt, share of the economy", PERCENT), "GGXCNL_NGDP": ("Budget gap, share of the economy", PERCENT),
    "NGDPD": ("Size of the economy", "USD billion"), "NGDP_RPCH": ("Growth of the economy", PERCENT),
}


def _forecasts(session) -> Figures:
    row = ImfWeoObservation
    newest = select(row.country_code, func.max(row.vintage).label("vintage")).group_by(row.country_code).subquery()
    found = session.execute(select(row.country_code, row.indicator, row.year, row.value, row.is_projection).join(
        newest, (row.country_code == newest.c.country_code) & (row.vintage == newest.c.vintage)))
    figures: Figures = {}
    for country, code, year, value, forecast in found:
        what, unit = _FORECASTS.get(code, (code, None))
        figures[country, code, year] = Figure("Kenya" if country == "KEN" else country, what, str(year), _parts(
            ("Figure", unit, value), ("Kind", None, "Forecast" if forecast else "Result")))
    return figures


def stalled_rows(blocks) -> Figures:
    """``blocks``: (slug, county, what we hold for it or would hold), in any order."""
    figures: Figures = {}
    for slug, place, block in blocks:
        if not isinstance(block, dict):
            continue
        source = block.get("source") if isinstance(block.get("source"), dict) else {}
        seen: Counter = Counter()
        for row in block.get("rows") or []:
            name = str(row.get("project_name") or "A project with no name")
            seen[name] += 1
            figures[slug, name, seen[name]] = Figure(place, name, _month(_day(source.get("as_of"))), _parts(
                ("Cost", KES, row.get("estimated_value_kes")), ("Paid", KES, row.get("amount_paid_kes")),
                ("Done", PERCENT, row.get("completion_pct")), ("Why it stopped", None, row.get("reason"))))
    return figures


def _day(value: Any) -> Optional[date]:
    try:
        return date.fromisoformat(value) if isinstance(value, str) else None
    except ValueError:
        return None


def _stalled_projects(session) -> Figures:
    return stalled_rows(session.execute(select(Entity.slug, Entity.canonical_name, Entity.meta["stalled_projects"])
                                        .where(Entity.type == EntityType.COUNTY)).all())


def cra_rows(stored: Any) -> Figures:
    amounts = stored.get("amounts_kes") if isinstance(stored, dict) else None
    return {(place,): Figure(place, "Recommended share", _year(stored.get("fiscal_year")), _parts(("Share", KES, amount)))
            for place, amount in (amounts or {}).items()}


def opendata_rows(stored: Any) -> Figures:
    if not isinstance(stored, dict):
        return {}
    columns = {column["column"]: column for column in stored.get("columns") or []}
    return {
        # By its heading, not its letter: a new edition's extra column moves the letters.
        (row["county_label"], columns[name]["heading"], columns[name]["period_label"]): Figure(
            row["county_label"], columns[name]["heading"], columns[name]["period_label"],
            _parts(("Amount", "KES million", cell["amount_million_2dp"])))
        for row in stored.get("rows") or [] for name, cell in row["cells"].items() if cell.get("missing") is None
    }


#: What the database holds now. The other sources are compared where they write: see ``admin_run``.
READERS: dict[str, Callable[[Any], Figures]] = {
    "counties_budget": _county_budgets, "national_budget": _national_spending, "economic_indicators": _prices_and_jobs,
    "population": _population, "county_officials": _governors, "national_debt": _who_kenya_owes,
    "pending_bills": _unpaid_bills, "debt_timeline": _debt_over_the_years, "fiscal_summary": _yearly_budget_totals,
    "revenue_by_source": _taxes_by_type, "learning_hub": _learn_pages, "national_gdp": _size_of_the_economy,
    "imf_weo": _forecasts, "stalled_projects": _stalled_projects,
}


# ── What a read changes ──────────────────────────────────────────────────────

class Changes(NamedTuple):
    changed: int
    added: int
    gone: int
    rows: list[dict]
    sha256: str

    @property
    def total(self) -> int:
        return self.changed + self.added + self.gone


def _sorted(keys) -> list[tuple]:
    return sorted(keys, key=lambda key: [str(part) for part in key])


def _entry(kind: str, old: Optional[Figure], new: Optional[Figure]) -> dict:
    figure = new or old
    before = {part.label: part for part in old.parts} if old else {}
    after = {part.label: part for part in new.parts} if new else {}
    parts = [{"label": label, "unit": (after.get(label) or before[label]).unit,
              "old": before[label].value if label in before else None, "new": after[label].value if label in after else None}
             for label in (part.label for part in figure.parts)]
    return {"kind": kind, "place": figure.place, "what": figure.what, "period": figure.period,
            "parts": [part for part in parts if part["old"] != part["new"]]}


def compare(before: Figures, after: Figures) -> Changes:
    """Every figure that isn't as it was, and one fingerprint for all of them together."""
    both = before.keys() & after.keys()
    rows = [_entry("changed", before[key], after[key]) for key in _sorted(both)
            if [part[1:] for part in before[key].parts] != [part[1:] for part in after[key].parts]]
    changed = len(rows)
    added = _sorted(after.keys() - before.keys())
    gone = _sorted(before.keys() - after.keys())
    rows += [_entry("added", None, after[key]) for key in added] + [_entry("gone", before[key], None) for key in gone]
    text = json.dumps(rows, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return Changes(changed, len(added), len(gone), rows, hashlib.sha256(text.encode()).hexdigest())


def newest_period(figures: Figures) -> Optional[str]:
    """The newest year or month in these figures, as the slip's "Report"."""
    def order(period: str) -> tuple:
        year = re.search(r"\b(?:19|20)\d{2}\b", period)
        try:
            month = datetime.strptime(period.split(" ")[0], "%B").month
        except ValueError:
            month = 0
        return (int(year[0]) if year else 0, month, period)
    return max((figure.period for figure in figures.values() if figure.period), key=order, default=None)
