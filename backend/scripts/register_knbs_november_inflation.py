"""Preview or register the exact reviewed KNBS November 2026 publication."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory

from sqlalchemy import text

from database import SessionLocal
from seeding.config import SeedingSettings
from seeding.domains.economic_indicators.inflation_admission import lock_monthly_rates
from seeding.http_client import SeedingHttpClient
from seeding.knbs_november_inflation import (
    NOVEMBER_BYTES, NOVEMBER_SHA256, NovemberReleaseRefused, acquire_november_release,
)
from seeding.knbs_november_registration import (
    NovemberRegistrationRefused, persist_november_release, preview_november_release,
)
from seeding.types import DomainRunContext
from services.receipt_store import LocalReceiptStore, configured_receipt_store


def _fingerprint(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _plan(session, settings):
    # Use the connected identity and schema, without emitting DB credentials or
    # a DSN. Include the configured endpoint to separate otherwise identical DBs.
    db_identity = session.execute(text("SELECT current_database(), current_schema(), current_user")).one()
    endpoint = session.get_bind().url
    backend = settings.receipt_storage_backend
    if backend == "r2":
        destination = (settings.receipt_r2_account_id, settings.receipt_r2_bucket, settings.receipt_r2_jurisdiction)
    elif backend == "supabase":
        destination = (settings.receipt_supabase_url, settings.receipt_supabase_bucket)
    else:
        destination = (str(Path(settings.storage_path).resolve()),)
    return {
        "version": 1,
        "database_sha256": _fingerprint([endpoint.host, endpoint.port, *db_identity]),
        "receipt_target": {"backend": backend, "sha256": _fingerprint(destination)},
        **preview_november_release(session),
    }


def _acquire(settings, store):
    with SeedingHttpClient(settings, receipt_store=store) as client:
        return acquire_november_release(client)


def _check_retained_bytes(store):
    try:
        body = store.read(NOVEMBER_SHA256)
    except Exception:
        raise NovemberRegistrationRefused("Retained KNBS November PDF could not be verified") from None
    if len(body) != NOVEMBER_BYTES or sha256(body).hexdigest() != NOVEMBER_SHA256:
        raise NovemberRegistrationRefused("Retained KNBS November PDF differs from the reviewed edition")


def _run(settings, approval):
    with SessionLocal.begin() as session:
        if approval is None:
            session.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
        else:
            lock_monthly_rates(session)
        plan = _plan(session, settings)
        fingerprint = _fingerprint(plan)
        if approval is not None:
            if approval != fingerprint:
                raise NovemberRegistrationRefused("Approval fingerprint differs from the current preview")
            if settings.receipt_storage_backend == "local" and session.get_bind().url.host not in {
                "127.0.0.1", "::1", "localhost",
            }:
                raise NovemberRegistrationRefused("A remote database requires configured durable receipt custody")
            store = configured_receipt_store(settings)
            if plan["created_on_apply"]:
                records = _acquire(settings, store)
                result = persist_november_release(session, records, settings, DomainRunContext(since=None, dry_run=False))
                if result["created"] != plan["created_on_apply"]:
                    raise NovemberRegistrationRefused("Registration write count differs from the approved preview")
            _check_retained_bytes(store)
            readback = preview_november_release(session)
            if readback["created_on_apply"] != 0 or readback["prior_comparator"] != plan["prior_comparator"]:
                raise NovemberRegistrationRefused("Registration readback differs from the approved preview")
            return {"status": "applied" if plan["created_on_apply"] else "unchanged",
                    "approved_preview_sha256": fingerprint, "created": plan["created_on_apply"],
                    "publication": readback["publication"], "observations": readback["observations"]}

    # A preview independently checks the source. Its acquisition can write
    # only into temporary local custody, and never into the configured store.
    with TemporaryDirectory(prefix="knbs-november-preview-") as directory:
        _acquire(settings, LocalReceiptStore(Path(directory)))
    return {"status": "preview", "preview_sha256": fingerprint, "plan": plan}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", metavar="PREVIEW_SHA256",
                        help="Apply only if a new check matches this exact preview fingerprint")
    args = parser.parse_args(argv)
    if args.apply is not None and not re.fullmatch(r"[0-9a-f]{64}", args.apply):
        parser.error("--apply requires a lowercase SHA-256 from the read-only preview")
    try:
        result = _run(SeedingSettings(), args.apply)
    except (NovemberRegistrationRefused, NovemberReleaseRefused) as exc:
        print(json.dumps({"status": "refused", "reason": str(exc)}))
        return 1
    except Exception as exc:
        # Provider and database exceptions may include connection details.
        print(json.dumps({"status": "failed", "error_type": type(exc).__name__}))
        return 1
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
