"""Do the rows we publish add up to the total the publisher prints?

The Controller of Budget's own tables sometimes miss their own total by a
little. Those gaps are recorded beside each table, and only a new one is a
problem. Debt lists mix dates, so they get room, and the reason is said here.
"""
from __future__ import annotations

from seeding.cob_report_tables import ROW_ROUNDING
from services import budget_records

NAME = "Tables add up to the total the publisher prints."

#: The sector tables print billions to two decimals.
_SECTOR_ROUNDING = 100_000_000
#: The creditor list is for December 2025 and the total for the latest month.
_LOANS_ROOM = 0.05
_BONDS_AT_LEAST = 0.95


def _say(amount) -> str:
    return f"KES {float(amount) / 1e9:,.2f}B"


def _cells(row: dict, prefix: str = ""):
    for key, value in row.items():
        if key in ("page", "absent") or key.endswith("_page"):
            continue
        if isinstance(value, dict):
            yield from _cells(value, f"{prefix}{key}.")
        elif isinstance(value, (int, float)) and not isinstance(value, bool):
            yield prefix + key, value


def reviewed_tables() -> list[str]:
    problems = []
    for report in map(budget_records.load, budget_records.COUNTY_REPORTS):
        for table in report["tables"].values():
            sums: dict = {}
            for row in table["rows"].values():
                for column, value in _cells(row):
                    sums[column] = sums.get(column, 0) + value
            known = table["rows_differ_from_printed_total"]
            for column, total in _cells(table["printed_total"]):
                gap = sums.get(column, 0) - total
                counted = column in ("projects",)
                if column.endswith("rate") or gap == known.get(column, 0):
                    continue
                if column in known or counted or abs(gap) > ROW_ROUNDING:
                    problems.append(f"{report['title']}, {table['table']}: the counties' {column.replace('_', ' ')} "
                                    f"add up to {sums.get(column, 0):,}, and the report's total is {total:,}.")
    for report in map(budget_records.load, budget_records.NATIONAL_REPORTS):
        for side in ("given", "spent"):
            added = sum(sector[side] for sector in report["sectors"])
            if abs(added - report["total"][side]) > len(report["sectors"]):
                problems.append(f"{report['title']}: the sectors' money {side} adds up to {added:,}, "
                                f"and the report's total is {report['total'][side]:,}.")
    return problems


def _newest(keys):
    return max((r for r in map(budget_records.load, keys) if r["part"] is None), key=lambda r: r["covers_to"])


def _year_lines(session, entity_type, year: str):
    from models import BudgetLine, Entity, FiscalPeriod

    rows = (session.query(BudgetLine, FiscalPeriod.label).join(Entity, Entity.id == BudgetLine.entity_id)
            .join(FiscalPeriod, FiscalPeriod.id == BudgetLine.period_id).filter(Entity.type == entity_type))
    return [line for line, label in rows if budget_records.year_key(label) == year]


def _compare(problems, what, rows, printed, room):
    if rows and abs(sum(rows) - printed) > room:
        problems.append(f"{what}: our rows add up to {_say(sum(rows))}, and the report's total is {_say(printed)}.")


def stored_budgets(session) -> list[str]:
    from models import EntityType

    problems: list[str] = []
    county, national = _newest(budget_records.COUNTY_REPORTS), _newest(budget_records.NATIONAL_REPORTS)
    totals = [line for line in _year_lines(session, EntityType.COUNTY, county["year"])
              if (line.category or "").strip().lower() == "total" and not line.subcategory]
    printed = county["tables"]["budget"]["printed_total"]
    sectors = [line for line in _year_lines(session, EntityType.NATIONAL, national["year"])
               if line.subcategory == "Recurrent & Development"]
    for field, words, column, side in (("allocated_amount", "given", "budget", "given"),
                                       ("actual_spent", "spent", "spent", "spent")):
        def amounts(lines):
            return [float(value) for value in (getattr(line, field) for line in lines) if value is not None]

        _compare(problems, f"Money {words} for counties, {county['year']}", amounts(totals), printed[column], ROW_ROUNDING)
        _compare(problems, f"Money {words} by sector, {national['year']}", amounts(sectors),
                 national["total"][side], _SECTOR_ROUNDING)
    return problems


def stored_unpaid_bills(session) -> list[str]:
    from models import DebtCategory, Entity, EntityType, Loan
    from services.publication_gate import select_county_pending_bills

    report = _newest(budget_records.COUNTY_REPORTS)
    by_county: dict = {}
    for loan in (session.query(Loan).join(Entity, Entity.id == Loan.entity_id)
                 .filter(Entity.type == EntityType.COUNTY, Loan.debt_category == DebtCategory.PENDING_BILLS)):
        by_county.setdefault(loan.entity_id, []).append(loan)
    amounts = [select_county_pending_bills(loans, as_at=report["covers_to"])["amount"] for loans in by_county.values()]
    problems: list[str] = []
    _compare(problems, f"County unpaid bills on {report['covers_to']}", [float(a) for a in amounts if a is not None],
             report["tables"]["unpaid_bills"]["printed_total"]["total"], ROW_ROUNDING)
    return problems


def _bond_list(session):
    """The bonds the site lists: the reviewed list when it is there, else the stored one."""
    try:
        from services.fiscal_records import bond_repayments
    except ImportError:
        from models import DebtInstrument

        return [float(face) for (face,) in session.query(DebtInstrument.face_value) if face is not None]
    return [float(bond_repayments()["total_kes"])]


def stored_debt(session) -> list[str]:
    from models import DebtCategory, Entity, EntityType, Loan
    from services.national_debt_headline import national_debt_headline

    rows = (session.query(Loan.debt_category, Loan.outstanding).join(Entity, Entity.id == Loan.entity_id)
            .filter(Entity.type == EntityType.NATIONAL, Loan.outstanding.isnot(None)).all())
    abroad = [float(amount) for kind, amount in rows if kind is not None and kind.value.startswith("external")]
    stock = sum(float(amount) for kind, amount in rows if kind == DebtCategory.DOMESTIC_BONDS)
    problems = []
    printed = (national_debt_headline(session) or {}).get("external_debt_kes")
    if abroad and printed and abs(sum(abroad) - float(printed)) > _LOANS_ROOM * float(printed):
        problems.append(f"Loans from abroad: our list adds up to {_say(sum(abroad))}, and the published total is {_say(printed)}.")
    bonds = _bond_list(session)
    if bonds and stock and sum(bonds) < _BONDS_AT_LEAST * stock:
        problems.append(f"Bonds: our list covers {_say(sum(bonds))} of the {_say(stock)} the Central Bank prints, "
                        f"which is {sum(bonds) / stock:.0%}. It should be at least {_BONDS_AT_LEAST:.0%}.")
    return problems


def run(session) -> list[str]:
    return reviewed_tables() + stored_budgets(session) + stored_unpaid_bills(session) + stored_debt(session)
