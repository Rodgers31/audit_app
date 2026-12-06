"""Expire abandoned newsletter requests on a migrated application database."""

from datetime import datetime, timezone

from sqlalchemy import func, select

from database import SessionLocal
from services.newsletter_consent import expire_pending_confirmations, requests


def main() -> None:
    with SessionLocal.begin() as db:
        # Retention continues if intake is paused. A code-first deployment has
        # nothing to expire until the separate private migration is applied.
        if db.get_bind().dialect.name != "postgresql" or db.scalar(
            select(func.to_regclass(requests.fullname))
        ) is None:
            print("Newsletter receipt storage is unavailable. No requests were expired.")
            return
        expired = expire_pending_confirmations(db, datetime.now(timezone.utc))
    print(f"Expired {expired} unconfirmed newsletter requests.")


if __name__ == "__main__":
    main()
