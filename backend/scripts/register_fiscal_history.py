"""Preview or register reviewed CoB original estimates and APDMR paid service."""

import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from seeding.config import get_settings
from seeding.domains.fiscal_summary.history_measures import acquire_history
from seeding.http_client import SeedingHttpClient
from services.receipt_store import LocalReceiptStore, configured_receipt_store


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    store = parser.add_mutually_exclusive_group(required=True)
    store.add_argument("--receipt-dir", type=Path, help="Retain matched source PDFs in this local directory")
    store.add_argument("--configured-receipt-store", action="store_true", help="Use configured receipt storage")
    parser.add_argument("--apply", action="store_true", help="Commit qualified observations to the configured database")
    args = parser.parse_args(argv)
    settings = get_settings()
    receipt_store = (configured_receipt_store(settings) if args.configured_receipt_store
                     else LocalReceiptStore(args.receipt_dir))
    with TemporaryDirectory() as directory, SeedingHttpClient(settings, receipt_store=receipt_store) as client:
        entries = list(acquire_history(client, Path(directory)))

    result = {
        "mode": "apply" if args.apply else "preview",
        "sources": [
            {
                "title": edition.title, "publisher": edition.publisher, "url": edition.url,
                "sha256": edition.sha256, "http_status": receipt["status"],
                "observations": receipt["observations"],
            }
            for edition, receipt in entries
        ],
    }
    if args.apply:
        from database import SessionLocal
        from seeding.domains.fiscal_summary.history_measure_writer import register_history

        with SessionLocal.begin() as session:
            result["registration"] = register_history(session, entries)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
