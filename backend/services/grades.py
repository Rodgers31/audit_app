"""One scale of letters for every score out of 100 on the site.

A county has two scores, one for money and one for its audits. Both use these
letters. They are AuditGava's own and are not official ratings.
"""

from __future__ import annotations

import math
from typing import Optional

#: Lowest score for each letter, best first.
BANDS = ((85, "A"), (70, "B"), (55, "C"), (40, "D"), (0, "F"))

LABELS = {"A": "Strong", "B": "Good", "C": "Fair", "D": "Needs work", "F": "Poor"}

#: Points the auditor's verdict takes off the audit score. It is counted once,
#: for the newest audited year only: an older verdict is shown, never scored.
VERDICT_POINTS = {"clean": 0, "parts": 15, "wrong": 40, "unjudged": 40}


def letter(score: Optional[float]) -> Optional[str]:
    """The letter for a score, or None when there is no score to grade."""
    if isinstance(score, bool) or not isinstance(score, (int, float)):
        return None
    if not math.isfinite(score) or not 0 <= score <= 100:
        return None
    return next(name for floor, name in BANDS if score >= floor)
