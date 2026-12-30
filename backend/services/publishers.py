"""One answer to "is this the Controller of Budget?".

The same office is stored as "Controller of Budget", "Office of the Controller
of Budget (OCOB)" and other spellings, depending on which writer registered the
report. Filters that compared the text by hand disagreed, and one of them left
all 47 counties without a spending rate (#1324). Ask here instead, and send
``published_name`` to the pages.
"""

from __future__ import annotations

import re
from typing import Any, Optional

from sqlalchemy import func

CONTROLLER_OF_BUDGET = "Controller of Budget"

_SPELLINGS = tuple(
    f"{article}{office}{short}"
    for article in ("", "the ")
    for office in ("controller of budget", "office of the controller of budget",
                   "office of controller of budget")
    for short in ("", " (ocob)", " (cob)", " ocob", " cob")
) + ("cob", "ocob")


def is_controller_of_budget(name: Any) -> bool:
    """Whether a stored publisher name is this office, however it is spelled."""
    return isinstance(name, str) and re.sub(r"\s+", " ", name).strip().lower() in _SPELLINGS


def controller_of_budget_criterion(column):
    """The same test as a database filter."""
    return func.lower(func.trim(column)).in_(_SPELLINGS)


def published_name(name: Optional[str]) -> Optional[str]:
    """The name readers see: one per publisher, and any other left as it is."""
    return CONTROLLER_OF_BUDGET if is_controller_of_budget(name) else name
