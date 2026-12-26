"""Does every place that states a debt, budget or population figure state the same one?

The database feeds today's routes and ``services/fiscal_records.py`` feeds the
new ones. Two figures may differ only where the site prints why: a plan beside
a result, or the list of loans, which mixes dates.
"""
from __future__ import annotations

from services import fiscal_records

NAME = "One measure, one number."

#: Rounding between two Treasury tables of the same figure.
_ROUNDING = 0.005
#: The list of loans mixes June 2026 and December 2025 balances (printed beside it).
_MIXED_DATES = 0.10


def _stored_headline(session):
    from services.national_debt_headline import national_debt_headline

    return national_debt_headline(session)


def _stored_june(session):
    from models import DebtTimeline
    from seeding.domains.debt_timeline.publication import public_debt_rows

    row = session.query(DebtTimeline).filter(DebtTimeline.year == 2026).one_or_none()
    return public_debt_rows(session, [row])[row.id]["total"] if row is not None else None


def _stored_loans(session):
    from models import DebtCategory, Entity, EntityType, Loan

    rows = (session.query(Loan.outstanding, Loan.debt_category).join(Entity, Loan.entity_id == Entity.id)
            .filter(Entity.type == EntityType.NATIONAL).all())
    amounts = [float(amount or 0) for amount, category in rows if category != DebtCategory.PENDING_BILLS]
    return sum(amounts) if amounts else None


def _stored_population(session):
    from services.population import latest_national_population

    return latest_national_population(session)


def _stored_ratios(session):
    from services.weo_debt_history import reviewed_weo_snapshot

    snapshot = reviewed_weo_snapshot(session)
    return {row.year: round(float(row.value), 1) for row in snapshot[1] if row.value is not None} if snapshot else {}


def _stored_fiscal(session):
    from models import FiscalSummary
    from services.fiscal_qualification import fiscal_values

    found = []
    for row in session.query(FiscalSummary).all():
        for measure, proof in fiscal_values(row)["measure_qualifications"].items():
            found.append((row.fiscal_year.replace("FY", "").strip(), proof.get("vintage"), measure, proof["value_kes"]))
    return found


def _differs(left, right, share) -> bool:
    return abs(float(left) - float(right)) > share * abs(float(right))


def _say(amount) -> str:
    return f"KES {float(amount) / 1e9:,.1f}B"


def _fiscal_records():
    payments = {row["year"]: row["total_kes"] for row in fiscal_records.debt_payments()["years"]}
    for row in fiscal_records.fiscal_years()["raised_and_borrowed"]:
        year, planned = row["year"], row["status"] == "planned"
        vintages = {"Approved"} if planned else {"Actual", "Preliminary"}
        yield year, vintages, "total_revenue", row["raised_kes"]
        yield year, vintages, "total_borrowing", row["borrowed_kes"]
        if year in payments:
            yield year, vintages, "debt_service_cost", payments[year]


def run(session) -> list[str]:
    problems = []
    total = fiscal_records.debt_overview()["total"]
    headline = _stored_headline(session)
    if headline is None:
        problems.append("The database has no published debt total, so Home and Debt can't show one.")
    elif headline["as_of"] == total["as_of"]:
        if _differs(headline["total_debt_kes"], total["amount_kes"], 0.0001):
            problems.append(f"The debt total is {_say(headline['total_debt_kes'])} in one place and "
                            f"{_say(total['amount_kes'])} in another, both for {total['as_of']}.")
        domestic = headline.get("domestic_debt_kes")
        if domestic is not None and _differs(domestic, total["domestic_kes"], 0.0001):
            problems.append(f"Debt owed at home is {_say(domestic)} in one place and "
                            f"{_say(total['domestic_kes'])} in another.")
    else:
        problems.append(f"The debt total is for {headline['as_of']} in one place and {total['as_of']} in another.")

    june, reviewed = _stored_june(session), fiscal_records.debt_history()["points"][-1]
    if june is not None and _differs(june, reviewed["total_kes"], 0.0001):
        problems.append(f"The yearly chart has {_say(june)} for June 2026. The Central Bank printed {_say(reviewed['total_kes'])}.")

    loans = _stored_loans(session)
    if loans is not None and _differs(loans, total["amount_kes"], _MIXED_DATES):
        problems.append(f"The list of loans adds up to {_say(loans)}, too far from {_say(total['amount_kes'])} "
                        "for its mixed dates to explain.")

    ratios = _stored_ratios(session)
    for point in fiscal_records.debt_history()["economy_share"]["points"]:
        other = ratios.get(point["year"])
        if other is not None and abs(other - point["pct"]) > 0.05:
            problems.append(f"Debt as a share of the economy in {point['year']} is {other}% in one place and {point['pct']}% in another.")

    people, year = _stored_population(session)
    share = fiscal_records.debt_overview()["share"]
    if people is not None and (people, year) != (share["population"], share["population_year"]):
        problems.append(f"The population is {people:,} ({year}) in one place and "
                        f"{share['population']:,} ({share['population_year']}) in another.")

    stored = {(y, measure): (vintage, value) for y, vintage, measure, value in _stored_fiscal(session)}
    for year, vintages, measure, value in _fiscal_records():
        vintage, other = stored.get((year, measure), (None, None))
        if vintage in vintages and other is not None and _differs(other, value, _ROUNDING):
            problems.append(f"{measure.replace('_', ' ').capitalize()} for {year} is {_say(other)} in one place and "
                            f"{_say(value)} in another.")
    return problems
