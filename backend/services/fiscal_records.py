"""Debt, budget and price figures read by hand in the publishers' own reports.

``data/reference/debt_records.json`` holds each figure as printed, with its
document, PDF page and the day it was read. This module refuses the file if its
parts do not add up, converts it to shillings, and works out shares and sums.
Nothing here is estimated: a figure we do not hold is None with a reason.

The nightly checks ``check_newest_edition`` and ``check_one_number`` say when a
publisher has moved on or when a stored figure disagrees with these.
"""
from __future__ import annotations

import json
from decimal import ROUND_HALF_UP, Decimal
from functools import lru_cache
from pathlib import Path

RECORDS_PATH = Path(__file__).resolve().parent.parent / "data" / "reference" / "debt_records.json"

MILLION, BILLION = 10**6, 10**9

#: The day the IMF's list of ratings was last opened in a browser (see services/imf_dsa.py).
_RATING_READ_ON = "2026-09-26"

_HOME_GROUPS = (("banks",), ("other_financial_firms",), ("insurance_companies",), ("pension_funds",),
                ("government_bodies",), ("households",), ("lenders_abroad",))
_ABROAD_GROUPS = (("world_bank",), ("international_bonds",), ("china",), ("african_development_bank",), ("imf",))

_CAME_FROM = {"taxes": "Taxes", "fees": "Fees ministries charge", "other": "Other", "borrowing": "New borrowing"}
_WENT_TO = {"interest": "Interest on debt", "running_costs": "Salaries and running costs",
            "development": "Development", "counties": "Counties", "contingency": "Kept for emergencies"}
_TAXES = {"income": "Income, people and firms", "vat": "VAT when you shop", "excise": "Fuel, alcohol, airtime",
          "imports": "Goods at the border", "other": "Other taxes"}


class RecordsError(ValueError):
    """The reviewed file contradicts itself."""


def _d(value) -> Decimal:
    return Decimal(str(value))


def _kes(value, scale=MILLION) -> int:
    return int((_d(value) * scale).to_integral_value(ROUND_HALF_UP))


def _whole(value: Decimal) -> int:
    return int(value.to_integral_value(ROUND_HALF_UP))


def _pct(part, whole, places="0.1") -> float:
    return float((_d(part) / _d(whole) * 100).quantize(Decimal(places), ROUND_HALF_UP))


def check_records(data: dict) -> None:
    """Raise RecordsError unless every total equals the sum of its printed parts."""
    def same(label, left, right, tolerance):
        if abs(_d(left) - _d(right)) > _d(tolerance):
            raise RecordsError(f"{label}: {left} is not {right}")

    def refs(value):
        if isinstance(value, dict):
            if "doc" in value and "page" in value:
                if value["doc"] not in data["documents"]:
                    raise RecordsError(f"unknown document {value['doc']}")
            for child in value.values():
                refs(child)
        elif isinstance(value, list):
            for child in value:
                refs(child)

    refs(data["debt"])
    refs(data["years"])
    refs(data["population"])
    refs(data["raised_and_borrowed_2022_23"])

    debt = data["debt"]
    total = debt["total"]
    same("debt total", _d(total["domestic_million"]) + _d(total["external_million"]),
         _d(total["total_billion"]) * 1000, 10)
    same("share of the economy", _pct(total["total_billion"], total["economy_billion"]),
         total["nominal_pct_of_economy"], "0.1")
    for side, printed in (("home", total["domestic_million"]), ("abroad", total["external_million"])):
        rows = debt["lenders"][side]
        if len({row["key"] for row in rows}) != len(rows):
            raise RecordsError(f"lenders {side}: a key repeats")
        same(f"lenders {side}", sum(_d(r["million_kes"]) for r in rows), printed, "0.01")
    interest = debt["interest"]
    same("domestic interest", sum(map(_d, interest["other_million"].values()))
         + _d(interest["bonds_million"]) + _d(interest["bills_million"]), interest["total_million"], 2)
    for row in debt["payments"]["years"]:
        parts = sum(row[k] for k in ("external_principal", "external_interest", "domestic_principal",
                                     "domestic_interest"))
        same(f"payments {row['year']}", parts, row["total"], 2)
        same(f"payments {row['year']} of revenue", _pct(row["total"], row["revenue"]), row["printed_pct"], "0.1")
    bonds = debt["bonds"]
    # 63 bonds, and Treasury's own subtotal on PDF p.1199.
    same("bonds", sum(r["amount_kes"] for r in bonds["rows"]), 5_983_234_210_444, 0)
    issues = {r["issue"] for r in bonds["rows"]}
    if any(c["issue"] not in issues for c in bonds["last_payment"]):
        raise RecordsError("a corrected bond is not in the table")
    for row in debt["history"]["stock"]:
        same(f"June {row['year']}", _d(row["domestic_million"]) + _d(row["external_million"]),
             row["total_million"], "0.11")
    for year in data["years"]:
        name = year["year"]
        spent = year["spending_million"]
        # The plan is printed in billions to one decimal, results in millions.
        rounding = 100 if year["status"] == "planned" else 3
        same(f"{name} spending", sum(year["goes_to"].values()), spent, 3)
        same(f"{name} money in", sum(year["comes_from"].values()) + year["timing_million"]
             + year["unexplained_million"], spent, 3)
        same(f"{name} taxes", sum(year["taxes"].values()), year["comes_from"]["taxes"], rounding)
        same(f"{name} borrowing", sum(year["borrowing"].values()), year["comes_from"]["borrowing"], rounding)


@lru_cache(maxsize=1)
def records() -> dict:
    data = json.loads(RECORDS_PATH.read_text(encoding="utf-8"), parse_float=Decimal)
    check_records(data)
    return data


def _source(ref: dict) -> dict:
    document = records()["documents"][ref["doc"]]
    page = ref["page"]
    return {
        "publisher": document["publisher"], "title": document["title"], "page": page, "url": document["url"],
        "link": document["url"] + (f"#page={page}" if page else ""), "as_of": ref.get("as_of"),
        "last_read_on": document["last_read_on"], "kept_because": document["kept_because"],
    }


def _sources(refs: dict) -> dict:
    return {name: _source(ref) for name, ref in refs.items()}


def _share(amount_kes: int) -> dict:
    """An amount split equally, with the two official counts and their years."""
    population = records()["population"]
    person = _d(amount_kes) / population["people"]
    return {
        "per_person_kes": _whole(person),
        "per_household_kes": _whole(person * _d(population["household_size"])),
        "population": population["people"], "population_year": population["year"],
        "household_size": float(population["household_size"]),
        "household_size_year": population["household_size_year"],
        "sources": _sources(population["sources"]),
    }


def _limit() -> dict:
    limit = records()["debt"]["limit"]
    top = limit["limit_pct"] + limit["margin_pct"]
    return {
        "kenya_pct": float(limit["kenya_pct"]), "limit_pct": limit["limit_pct"], "limit_with_margin_pct": top,
        "above_limit": limit["kenya_pct"] > limit["limit_pct"], "above_margin": limit["kenya_pct"] > top,
        "basis": "present_value", "as_of": limit["as_of"], "status": "early",
        "sources": _sources(limit["sources"]),
    }


def debt_limit() -> dict:
    """Kenya's debt beside the legal limit, both in present value."""
    return _limit()


def headline_total_kes() -> int:
    return _kes(records()["debt"]["total"]["total_billion"], BILLION)


def debt_overview() -> dict:
    from services.imf_dsa import kenya_dsa_rating

    data = records()
    debt, population = data["debt"], data["population"]
    total = debt["total"]
    amount = headline_total_kes()
    domestic, external = _kes(total["domestic_million"]), _kes(total["external_million"])

    share = _share(amount)
    stock = {row["year"]: row for row in debt["history"]["stock"]}
    first, june = stock[2013], stock[max(stock)]
    then = _whole(_d(_kes(first["total_million"])) / population["then_people"])
    share["then"] = {"per_person_kes": then, "as_of": f"{first['year']}-06-30",
                     "population": population["then_people"], "population_year": population["then_year"],
                     "source": _source(first["source"])}
    share["times_then"] = float((_d(share["per_person_kes"]) / then).quantize(Decimal("0.1"), ROUND_HALF_UP))

    month = total["previous_month"]
    days = int(total["as_of"][-2:])
    rise = debt["growth_year"]
    added = _kes(rise["after"]["total_million"]) - _kes(rise["before"]["total_million"])
    interest = debt["interest"]
    rating = kenya_dsa_rating()
    rating_source = rating["source"]
    return {
        "total": {
            "amount_kes": amount, "domestic_kes": domestic, "external_kes": external,
            "domestic_pct": _pct(domestic, domestic + external), "external_pct": _pct(external, domestic + external),
            "nominal_pct_of_economy": float(total["nominal_pct_of_economy"]),
            "as_of": total["as_of"], "status": total["status"], "source": _source(total["source"]),
        },
        "limit": _limit(),
        "risk": {
            "level": rating["overall_risk_of_debt_distress"].lower().replace(" ", "_"),
            "assessed_on": rating_source["dsa_date"],
            "source": {
                "publisher": "IMF and World Bank", "title": rating_source["title"], "page": rating_source["page"],
                "url": rating_source["url"], "link": f"{rating_source['url']}#page={rating_source['page']}",
                "as_of": rating_source["dsa_date"], "last_read_on": _RATING_READ_ON,
                "kept_because": "The IMF's website turns automated visits away, so this is the last rating we checked.",
            },
        },
        "share": share,
        "growth": {
            "per_person_added_kes": _whole(_d(added) / population["people"]),
            "from": rise["before"]["as_of"], "to": rise["after"]["as_of"],
            "per_day_kes": _whole((_d(total["total_billion"]) - _d(month["total_billion"])) * BILLION / days),
            "month": total["as_of"][:7],
            "months_of_economy": _pct(_d(total["total_billion"]) * 12, _d(total["economy_billion"]) * 100),
            "sources": {"month": _source(total["source"]), "year": _source(rise["source"])},
        },
        "interest": {
            "year": interest["year"], "status": interest["status"], "bonds_kes": _kes(interest["bonds_million"]),
            "bills_kes": _kes(interest["bills_million"]), "source": _source(interest["source"]),
        },
        "other_totals": [
            {"key": "central_bank_june", "amount_kes": _kes(june["total_million"]),
             "as_of": f"{june['year']}-06-30", "why": "Three months older, and counted by the Central Bank.", "source": _source(june["source"])},
            {"key": "loan_list", "amount_kes": None,
             "amount_kes_absent_reason": "Read total_outstanding from /api/v1/debt/loans. It moves when a loan is updated.",
             "as_of": None,
             "why": "The list of loans and bonds mixes dates: June 2026 for debt at home, the end of 2025 for debt abroad.",
             "source": None},
        ],
    }


def _lender_side(side: str, groups, printed_million) -> dict:
    lenders = [{"key": r["key"], "name": r["name"], "kind": r["kind"], "amount_kes": _kes(r["million_kes"]),
                "guaranteed": r["guaranteed"]} for r in records()["debt"]["lenders"][side]]
    amounts = {row["key"]: row["amount_kes"] for row in lenders}
    grouped = [list(keys) for keys in groups]
    used = {key for keys in grouped for key in keys}
    blocks = [{"key": keys[0], "amount_kes": sum(amounts[k] for k in keys), "lenders": keys} for keys in grouped]
    rest = [key for key in amounts if key not in used]
    blocks.append({"key": "all_others", "amount_kes": sum(amounts[k] for k in rest), "lenders": rest})
    # Treasury prints two decimals of a million, so its rows can miss its own total by KES 10,000.
    return {"total_kes": _kes(printed_million), "groups": blocks, "lenders": lenders}


def debt_lenders() -> dict:
    total = records()["debt"]["total"]
    home = _lender_side("home", _HOME_GROUPS, total["domestic_million"])
    abroad = _lender_side("abroad", _ABROAD_GROUPS, total["external_million"])
    return {"total_kes": home["total_kes"] + abroad["total_kes"], "as_of": total["as_of"], "status": total["status"],
            "home": home, "abroad": abroad, "source": _source(total["lenders_source"])}


def debt_payments() -> dict:
    debt = records()["debt"]
    payments, plan = debt["payments"], debt["planned_payments"]
    years = []
    for row in payments["years"]:
        interest = row["external_interest"] + row["domestic_interest"]
        principal = row["external_principal"] + row["domestic_principal"]
        years.append({
            "year": row["year"], "status": row["status"], "total_kes": _kes(row["total"]),
            "interest_kes": _kes(interest), "principal_kes": _kes(principal),
            "domestic_interest_kes": _kes(row["domestic_interest"]),
            "domestic_principal_kes": _kes(row["domestic_principal"]),
            "external_interest_kes": _kes(row["external_interest"]),
            "external_principal_kes": _kes(row["external_principal"]),
            "revenue_kes": _kes(row["revenue"]), "pct_of_revenue": float(row["printed_pct"]),
            "left_of_100": 100 - _whole(_d(row["printed_pct"])),
        })
    return {
        "years": years, "note": payments["note"], "revenue_basis": "ordinary_revenue_same_year",
        "sources": _sources(payments["sources"]),
        "planned": {
            "year": plan["year"], "status": "planned", "total_kes": _kes(plan["total_billion"], BILLION),
            "interest_kes": _kes(plan["interest_billion"], BILLION),
            "principal_kes": _kes(plan["principal_billion"], BILLION),
            "comparable_with_years": False,
            "why_not_comparable": "The plan counts KES 200 billion of Treasury bills. The yearly figures leave Treasury bills out.",
            "sources": [_source(ref) for ref in plan["sources"]],
        },
    }


def _by_year(rows) -> list[dict]:
    totals: dict[int, list] = {}
    for year, amount in rows:
        entry = totals.setdefault(year, [0, 0])
        entry[0] += amount
        entry[1] += 1
    return [{"year": y, "amount_kes": totals[y][0], "bonds": totals[y][1]} for y in sorted(totals)]


def _largest(rows) -> list[int]:
    return [r["year"] for r in sorted(rows, key=lambda r: -r["amount_kes"])[:3]]


def bond_repayments() -> dict:
    bonds = records()["debt"]["bonds"]
    final = {c["issue"]: c["year"] for c in bonds["last_payment"]}
    rows = [(r["issue"], int(r["printed_due"][:4]), r["amount_kes"]) for r in bonds["rows"]]
    printed = _by_year((year, amount) for _, year, amount in rows)
    years = _by_year((final.get(issue, year), amount) for issue, year, amount in rows)
    register = _source(bonds["last_payment_source"])
    return {
        "years": years, "largest_years": _largest(years),
        "printed_years": printed, "printed_largest_years": _largest(printed),
        "total_kes": sum(r["amount_kes"] for r in years), "bond_count": len(rows),
        "corrections": [{
            "issue": issue, "amount_kes": amount, "printed_year": year, "last_payment_year": final[issue],
            "why": "Treasury's table gives the year of the first part-payment. The Central Bank's list gives the last.",
            "source": register,
        } for issue, year, amount in rows if issue in final],
        "planned_by_budget_year": [{"year": y, "amount_kes": a} for y, a in bonds["repaid_by_year"]],
        "table_date": None,
        "table_date_absent_reason": "Treasury's table has no date. It is in the approved 2026/27 budget book of June 2026.",
        "coverage_note": "Bonds sold after the table was made are not in it. Some bonds repay part of the money earlier.",
        "sources": [_source(ref) for ref in bonds["sources"]],
    }


def debt_history() -> dict:
    history = records()["debt"]["history"]
    points = [{"year": r["year"], "as_of": f"{r['year']}-06-30", "status": r["status"],
               "domestic_kes": _kes(r["domestic_million"]), "external_kes": _kes(r["external_million"]),
               "total_kes": _kes(r["total_million"]), "source": _source(r["source"])} for r in history["stock"]]
    last, before, first = points[-1], points[-2], points[0]
    change = last["total_kes"] - before["total_kes"]
    ratio = history["economy_share"]
    return {
        "points": points,
        "change": {"from_year": before["year"], "to_year": last["year"], "amount_kes": change,
                   "pct": _pct(change, before["total_kes"])},
        "times_first": float((_d(last["total_kes"]) / first["total_kes"]).quantize(Decimal("0.1"), ROUND_HALF_UP)),
        "economy_share": {
            "points": [{"year": year, "pct": float(pct)} for year, pct in ratio["points"]],
            "basis": "central_government_debt_pct_of_gdp",
            "note": ("The IMF counts central government debt and averages two budget years. Treasury's 72.7% is for "
                     "30 September 2026 and also counts loans it has promised to cover. They are different measures."),
            "source": _source(ratio["source"]),
        },
    }


def _slug(year: str) -> str:
    return year.replace("/", "-")


def _parts(values: dict, names: dict) -> list[dict]:
    whole = sum(values.values())
    return [{"key": k, "name": names[k], "amount_kes": _kes(v), "of_100": _pct(v, whole)} for k, v in values.items()]


def fiscal_years() -> dict:
    data = records()
    first = data["raised_and_borrowed_2022_23"]
    series = [{"year": first["year"], "status": first["status"], "raised_kes": _kes(first["raised_million"]),
               "borrowed_kes": _kes(first["borrowed_million"]), "sources": [_source(first["source"])]}]
    for year in reversed(data["years"]):
        refs = year["sources"]
        used = [refs["main"]] if "main" in refs else [refs["income"], refs["borrowing"]]
        series.append({"year": year["year"], "status": year["status"],
                       "raised_kes": _kes(year["ordinary_revenue_million"]),
                       "borrowed_kes": _kes(year["comes_from"]["borrowing"]), "sources": [_source(r) for r in used]})
    return {
        "years": [{"year": y["year"], "path": _slug(y["year"]), "status": y["status"]} for y in data["years"]],
        "raised_and_borrowed": series,
        "raised_basis": "ordinary_revenue_without_ministry_fees_or_grants",
    }


def fiscal_year(slug: str) -> dict | None:
    year = next((y for y in records()["years"] if _slug(y["year"]) == slug), None)
    if year is None:
        return None
    spent, target = _kes(year["spending_million"]), year["target_million"]
    old, prices, growth = year["with_old_loans"], year["prices"], year["growth"]
    return {
        "year": year["year"], "status": year["status"],
        "spending": {
            "amount_kes": spent, "basis": "without_old_loans",
            "target_kes": _kes(target) if target else None,
            "target_kes_absent_reason": None if target else "This is the plan itself.",
            "below_target_kes": _kes(target) - spent if target else None,
            # None where Treasury's table prints none.
            "unexplained_kes": _kes(year["unexplained_million"]) or None, "timing_kes": _kes(year["timing_million"]) or None,
        },
        "with_old_loans": {
            "amount_kes": old["ministries_kes"] + old["debt_and_other_fixed_kes"], "basis": "with_old_loans",
            "sources": [_source(ref) for ref in old["sources"]],
        } if old else None,
        "with_old_loans_absent_reason": year["with_old_loans_absent_reason"],
        "comes_from": _parts(year["comes_from"], _CAME_FROM),
        # "Other" above includes grants; Home shows them on their own line.
        "fees_and_other_income_kes": _kes(year["comes_from"]["fees"] + year["comes_from"]["other"]
                                          - year["grants_million"]),
        "grants_kes": _kes(year["grants_million"]),
        "goes_to": _parts(year["goes_to"], _WENT_TO),
        "borrowing": {k + "_kes": _kes(v) for k, v in year["borrowing"].items()},
        "share": _share(spent),
        "taxes": {
            "status": year["status"], "rows": _parts(year["taxes"], _TAXES),
            "total_kes": _kes(year["comes_from"]["taxes"]),
            "paye_kes": _kes(year["paye_million"]) if year["paye_million"] else None,
            "paye_kes_absent_reason": None if year["paye_million"] else "The plan does not split income tax into pay and other income.",
        },
        "prices": {
            "rate_pct": float(prices["rate_pct"]), "from_month": prices["from_month"], "to_month": prices["to_month"],
            "thousand_becomes": _whole(1000 + _d(prices["rate_pct"]) * 10), "source": _source(prices["source"]),
        },
        "growth": {"pct": float(growth["pct"]), "year": growth["year"], "source": _source(growth["source"])},
        "sources": _sources(year["sources"]),
    }
