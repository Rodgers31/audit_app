"""Expire unconfirmed newsletter requests after the consent rollout is active."""

from datetime import datetime, timezone

from database import SessionLocal
from services.newsletter_consent import expire_pending_confirmations, reviewed_newsletter_notices


def main() -> None:
    if not reviewed_newsletter_notices():
        print("Newsletter consent is inactive. No requests were expired.")
        return

    with SessionLocal.begin() as db:
        expired = expire_pending_confirmations(db, datetime.now(timezone.utc))
    print(f"Expired {expired} unconfirmed newsletter requests.")


if __name__ == "__main__":
    main()
