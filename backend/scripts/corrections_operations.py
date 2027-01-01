"""Delete old reports by hand. The server does this by itself every six hours (``services/mistake_keeper.py``)."""

import argparse
import sys

from database import SessionLocal
from services.corrections import DAYS_WE_KEEP_DETAILS
from services.mistake_keeper import delete_old_details


def main(argv: list[str] | None = None, *, session_factory=SessionLocal) -> int:
    parser = argparse.ArgumentParser(description=f"Delete what readers sent more than {DAYS_WE_KEEP_DETAILS} days ago.")
    parser.add_argument("--apply", action="store_true", required=True)
    parser.parse_args(argv)
    try:
        with session_factory() as session:
            gone = delete_old_details(session)
    except Exception:
        print("The old reports could not be deleted.", file=sys.stderr)
        return 1
    print("The tables aren't there yet, so there is nothing to delete." if gone is None
          else f"Details deleted from {gone} report{'' if gone == 1 else 's'}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
