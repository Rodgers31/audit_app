"""Private operator entry point for reviewed OAG questioned amounts (#939)."""

import argparse
import json
import os
from pathlib import Path

import sqlalchemy as sa
from sqlalchemy.orm import Session

from db_url import with_explicit_driver
from services.reviewed_questioned_amounts import (
    ReviewCommand, WithdrawalCommand, record_review, review_locator, withdraw_review,
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    inspect = actions.add_parser("inspect", help="Read the current finding and review before-image.")
    inspect.add_argument("finding_id", type=int)
    review = actions.add_parser("review", help="Record a human review from a private JSON file.")
    review.add_argument("decision_file", type=Path)
    review.add_argument("reviewed_pdf", type=Path)
    withdraw = actions.add_parser("withdraw", help="Record a withdrawal from a private JSON file.")
    withdraw.add_argument("decision_file", type=Path)
    args = parser.parse_args()

    database_url = os.environ.get("DATABASE_URL")
    if not database_url or sa.engine.make_url(database_url).get_backend_name() != "postgresql":
        parser.error("Set DATABASE_URL explicitly to the authorized PostgreSQL database.")
    engine = sa.create_engine(with_explicit_driver(database_url))
    try:
        with Session(engine) as db, db.begin():
            if args.action == "inspect":
                result = review_locator(db, args.finding_id)
            elif args.action == "review":
                command = ReviewCommand.model_validate_json(args.decision_file.read_bytes())
                result = {"event_id": record_review(db, command, args.reviewed_pdf)}
            else:
                command = WithdrawalCommand.model_validate_json(args.decision_file.read_bytes())
                result = {"event_id": withdraw_review(db, command)}
        print(json.dumps(result))
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
