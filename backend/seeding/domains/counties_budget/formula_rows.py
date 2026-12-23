"""County "sector budgets" that no report prints, and how they are recognised.

For four years every county had a health budget, an education budget and eight
others. All were one guessed total split the same way for all 47 counties:
25, 20, 15, 10, 8, 7, 5, 4, 3 and 3 per cent (#1324, E9). They sat in the same
table as the Controller of Budget's figures, under its name.

A group is removed only when it is exactly that split: one county, one period
and one document, these ten categories and no eleventh, each within one
shilling of its share. Figures a county reported cannot land there by chance.
"""

from __future__ import annotations

from collections import defaultdict
from decimal import Decimal
import logging
from typing import Dict, Iterable, List, Mapping, Optional

logger = logging.getLogger("seeding.counties_budget.formula_rows")

SHARES: Mapping[str, Decimal] = {name: Decimal(share) / 100 for name, share in {
    "Health Services": 25, "Education": 20, "Roads and Public Works": 15, "Water and Sanitation": 10,
    "Agriculture": 8, "Administration": 7, "Trade and Industry": 5, "Environment": 4,
    "Social Services": 3, "Other": 3,
}.items()}
_TOLERANCE = Decimal(1)


def is_formula_split(amounts: Iterable[tuple]) -> bool:
    """Whether ``(category, allocated)`` pairs are the split, and nothing else."""
    pairs = list(amounts)
    by_category: Dict[str, Optional[Decimal]] = dict(pairs)
    if len(pairs) != len(SHARES) or set(by_category) != set(SHARES) or None in by_category.values():
        return False
    values = {name: Decimal(str(amount)) for name, amount in by_category.items()}
    total = sum(values.values())
    return total > 1000 and all(
        abs(values[name] - total * share) <= _TOLERANCE for name, share in SHARES.items()
    )


def refuse_formula_records(records: Iterable) -> None:
    """Stop the split from being written again, whatever dataset it arrives in."""
    groups = defaultdict(list)
    for record in records:
        if record.category in SHARES and not record.subcategory:
            groups[(record.entity_slug, record.period_label, record.source_url)].append(
                (record.category, record.allocated_amount))
    made_up = sorted({key[0] for key, rows in groups.items() if is_formula_split(rows)})
    if made_up:
        raise ValueError(
            f"Refused: the sector budgets of {len(made_up)} counties are one total split by a fixed formula, "
            f"not figures from a report (first: {made_up[0]})")


def remove_formula_rows(session, *, dry_run: bool = False) -> dict:
    """Delete every stored group that is exactly the split. Safe to run nightly."""
    from models import BudgetLine, Entity, EntityType

    rows = (
        session.query(BudgetLine.id, BudgetLine.entity_id, BudgetLine.period_id, BudgetLine.source_document_id,
                      BudgetLine.category, BudgetLine.allocated_amount)
        .join(Entity, Entity.id == BudgetLine.entity_id)
        .filter(Entity.type == EntityType.COUNTY, BudgetLine.category.in_(tuple(SHARES)),
                BudgetLine.subcategory.is_(None))
        .all()
    )
    groups: Dict[tuple, List] = defaultdict(list)
    for row in rows:
        groups[(row.entity_id, row.period_id, row.source_document_id)].append(row)
    made_up = {key: found for key, found in groups.items()
               if is_formula_split((r.category, r.allocated_amount) for r in found)}
    ids = sorted(r.id for found in made_up.values() for r in found)
    result = {"rows": len(ids), "counties": len({key[0] for key in made_up}),
              "periods": len({key[1] for key in made_up}), "dry_run": dry_run}
    if ids and not dry_run:
        for start in range(0, len(ids), 500):
            batch = ids[start:start + 500]
            session.query(BudgetLine).filter(BudgetLine.id.in_(batch)).delete(synchronize_session=False)
        session.flush()
    if ids:
        logger.warning("%s %d formula-made county budget rows (%d counties, %d years)",
                       "Would delete" if dry_run else "Deleted", result["rows"], result["counties"], result["periods"])
    return result
