"""Which sources the owner told the night to leave out.

A fault must never switch a source off quietly. So anything that can't be read,
isn't a known source, or would leave the night with next to nothing counts as on.
"""
from __future__ import annotations

import logging
import re
import sys
from datetime import datetime, timezone

logger = logging.getLogger("seeding.night_switches")

#: A night of one source would look like a run of that source on its own.
FEWEST = 2


def switched_off(session) -> tuple[str, ...]:
    from .run_records import off_at, read_switches
    from .source_plan import LEGACY_DOMAINS

    try:
        with session.begin_nested():  # a missing table must not undo what the caller was writing
            changes = read_switches(session)
        off = off_at(changes, datetime.now(timezone.utc))
    except Exception as error:
        logger.warning("The night switches could not be read, so every source counts as on: %s", type(error).__name__)
        return ()
    return understood(",".join(sorted(off & set(LEGACY_DOMAINS))))


def understood(value: str) -> tuple[str, ...]:
    """The plan's own reading of the list, the same in every job: all of it, or none of it."""
    from .source_plan import LEGACY_DOMAINS

    if not re.fullmatch(r"[a-z_]{1,40}(?:,[a-z_]{1,40})*", value or ""):
        return ()
    names = value.split(",")
    if (len(set(names)) != len(names) or not set(names) <= set(LEGACY_DOMAINS)
            or len(LEGACY_DOMAINS) - len(names) < FEWEST):
        return ()
    return tuple(sorted(names))


def main() -> int:
    """Print the list for the workflow. Nothing at all when it can't be read."""
    try:
        from database import SessionLocal

        with SessionLocal() as session:
            off = switched_off(session)
    except Exception as error:
        print(f"The night switches could not be read: {type(error).__name__}. Every source is read.", file=sys.stderr)
        off = ()
    print("switched_off=" + ",".join(off))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
