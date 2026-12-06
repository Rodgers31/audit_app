"""County report notification operations for an authorized existing worker host."""

import argparse
import json
from uuid import UUID

from database import SessionLocal
from seeding.source_observations import SourceObservationUnavailable
from services.county_follow_delivery import deliver_next
from services.county_follow_erasure import resume_confirmed_erasure
from services.county_follow_publications import accept_publication
from supabase_admin import get_user


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="operation", required=True)
    accept = commands.add_parser("accept", help="Verify and enqueue one exact public county report")
    accept.add_argument("--county-id", type=int, required=True, help="Canonical county entity database ID")
    accept.add_argument("--domain", choices=("audits", "counties_budget"), required=True)
    accept.add_argument("--document-id", type=int, required=True)
    accept.add_argument("--record-id", type=int, help="Required budget-line ID for counties_budget")
    commands.add_parser("deliver", help="Process one durable recipient claim")
    erase = commands.add_parser("resume-erasure", help="Finish a held county erasure after confirmed Auth deletion")
    erase.add_argument("--account-id", type=UUID, required=True)
    args = parser.parse_args(argv)
    if args.operation == "deliver":
        print(json.dumps({"status": deliver_next(SessionLocal)}))
        return 0
    if args.operation == "resume-erasure":
        with SessionLocal() as db:
            status = resume_confirmed_erasure(db, args.account_id, lookup_auth=get_user)
        print(json.dumps({"status": status}))
        return 0 if status == "erased" else 1
    try:
        with SessionLocal.begin() as db:
            status, queued = accept_publication(
                db, county_id=args.county_id, domain=args.domain,
                document_id=args.document_id, record_id=args.record_id,
            )
    except (SourceObservationUnavailable, ValueError, IndexError, KeyError, TypeError):
        print(json.dumps({"status": "publication_evidence_refused", "queued": 0}))
        return 1
    print(json.dumps({"status": status, "queued": queued}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
