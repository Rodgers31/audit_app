"""Run an explicitly authorized corrections maintenance operation."""

import argparse
from collections.abc import Callable
from datetime import datetime, timezone
import os
import sys

from pydantic import EmailStr, TypeAdapter, ValidationError
from sqlalchemy import select

from config.settings import settings
from database import SessionLocal
from services.corrections import deliver_next_notification, expire_private_corrections, notifications


def parse_cutoff(value: str) -> datetime:
    try:
        cutoff = datetime.fromisoformat(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("Use an ISO timestamp with a time zone.") from exc
    if cutoff.tzinfo is None:
        raise argparse.ArgumentTypeError("Use an ISO timestamp with a time zone.")
    return cutoff.astimezone(timezone.utc)


def load_mail_sender():
    if not (settings.SMTP_HOST and settings.SMTP_USER and settings.SMTP_PASSWORD):
        raise ValueError("Transactional email is unavailable.")
    from services.email_service import send_transactional_email

    return send_transactional_email


def main(
    argv: list[str] | None = None, *, session_factory=SessionLocal,
    send: Callable[[str, str, str], bool] | None = None, clock=lambda: datetime.now(timezone.utc),
) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="operation", required=True)
    delivery = commands.add_parser("deliver")
    delivery.add_argument("--limit", type=int, default=20)
    delivery.add_argument("--continue-after-review", action="store_true")
    expiry = commands.add_parser("expire-private")
    expiry.add_argument("--received-before", type=parse_cutoff, required=True)
    expiry.add_argument("--buckets-before", type=parse_cutoff, required=True)
    for command in (delivery, expiry):
        command.add_argument("--apply", action="store_true", required=True)
    args = parser.parse_args(argv)
    now = clock()

    if args.operation == "expire-private":
        window = now.replace(minute=0, second=0, microsecond=0)
        if args.received_before >= now or args.buckets_before > window:
            parser.error("Use past cutoffs and preserve the active intake quota window.")
        try:
            with session_factory() as session, session.begin():
                expire_private_corrections(session, received_before=args.received_before,
                                           buckets_before=args.buckets_before, now=now)
        except Exception:
            print("Corrections expiry could not be confirmed.", file=sys.stderr)
            return 1
        print("Corrections expiry completed.")
        return 0

    if not 1 <= args.limit <= 100:
        parser.error("Choose a delivery limit between 1 and 100.")
    if os.getenv("AUDITGAVA_CORRECTIONS_ENABLED") != "true":
        parser.error("Corrections intake is unavailable.")
    try:
        maintainer = TypeAdapter(EmailStr).validate_python(os.getenv("AUDITGAVA_CORRECTIONS_MAINTAINER_EMAIL"))
    except ValidationError:
        parser.error("Configure an approved corrections maintainer mailbox.")
    try:
        adapter = send if send is not None else load_mail_sender()
        with session_factory() as session:
            with session.begin():
                pending_review = session.scalar(
                    select(notifications.c.outcome).where(notifications.c.outcome == "unconfirmed").limit(1)
                )
            if pending_review and not args.continue_after_review:
                print("Review the prior unconfirmed delivery before continuing.", file=sys.stderr)
                return 2
            delivered = 0
            for _ in range(args.limit):
                outcome = deliver_next_notification(session, clock(), maintainer, adapter)
                if outcome == "unconfirmed":
                    print("Delivery could not be confirmed. Review before continuing.", file=sys.stderr)
                    return 2
                if outcome == "empty":
                    break
                delivered += 1
    except Exception:
        print("Corrections delivery could not be confirmed.", file=sys.stderr)
        return 1
    print(f"Confirmed corrections deliveries: {delivered}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
