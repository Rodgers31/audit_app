"""Preview or register reviewed CoB original estimates and APDMR paid service."""

import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from seeding.config import get_settings
from seeding.domains.fiscal_summary.history_measures import (
    REVIEWED_COB_COPIES, acquire_history, capture_reviewed_cob_copy, retained_cob_copy,
)
from seeding.http_client import SeedingHttpClient
from services.receipt_store import LocalReceiptStore, configured_receipt_store
from services.response_receipts import retain_sealed_response


def _retain_entries(entries, staging, target):
    return [
        (edition, retain_sealed_response(receipt, staging.read(edition.sha256), target))
        for edition, receipt in entries
    ]


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    store = parser.add_mutually_exclusive_group(required=True)
    store.add_argument("--receipt-dir", type=Path, help="Retain matched source PDFs in this local directory")
    store.add_argument("--configured-receipt-store", action="store_true",
                       help="Use configured receipt storage on apply")
    parser.add_argument(
        "--reviewed-cabri-copy", action="store_true",
        help="Acquire only the enrolled FY 2022/23 CoB report from its exact reviewed CABRI distribution URL",
    )
    for copy in REVIEWED_COB_COPIES:
        parser.add_argument(
            f"--reviewed-retained-cob-{copy.number}", type=Path, nargs=2, metavar=("PDF", "ACQUISITION_RECORD"),
            help=f"Use the exact retained CoB {copy.number} original and reviewed acquisition record",
        )
    parser.add_argument("--apply", action="store_true", help="Commit qualified observations to the configured database")
    args = parser.parse_args(argv)
    settings = get_settings()

    with TemporaryDirectory(prefix="fiscal-history-") as directory:
        staging = LocalReceiptStore(Path(directory) / "receipts")
        retained = {}
        for copy in REVIEWED_COB_COPIES:
            files = getattr(args, f"reviewed_retained_cob_{copy.number}")
            if files is not None:
                path = Path(directory) / f"retained-{copy.number}.pdf"
                receipt = capture_reviewed_cob_copy(copy.edition, *files, path, staging)
                retained[copy.edition] = path, receipt
        with SeedingHttpClient(settings, receipt_store=staging) as client:
            entries = list(acquire_history(
                client, Path(directory), reviewed_cabri_copy=args.reviewed_cabri_copy, retained_cob=retained,
            ))

        result = {
            "mode": "apply" if args.apply else "preview",
            "sources": [
                {
                    "title": edition.title, "publisher": edition.publisher, "url": edition.url,
                    "acquisition_url": receipt["request_url"], "http_status": receipt["status"],
                    "sha256": edition.sha256, "observations": receipt["observations"],
                    **({
                        "acquisition_kind": receipt["acquisition_kind"],
                        "historical_acquisition": copy.historical_acquisition(),
                    } if (copy := retained_cob_copy(edition, receipt)) else {}),
                }
                for edition, receipt in entries
            ],
        }

        if args.apply:
            from database import SessionLocal
            from seeding.domains.fiscal_summary.history_measure_writer import register_history

            with SessionLocal.begin() as session:
                if (session.get_bind().url.host not in {"127.0.0.1", "::1", "localhost"}
                        and (args.receipt_dir is not None or settings.receipt_storage_backend == "local")):
                    raise ValueError("A remote database requires configured durable fiscal history custody")
                target = (configured_receipt_store(settings) if args.configured_receipt_store
                          else LocalReceiptStore(args.receipt_dir))
                result["registration"] = register_history(session, _retain_entries(entries, staging, target))
        elif args.receipt_dir is not None:
            _retain_entries(entries, staging, LocalReceiptStore(args.receipt_dir))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
