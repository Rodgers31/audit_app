"""Inspect newsletter retention or explicitly apply one bounded batch."""

import argparse
from importlib.util import module_from_spec, spec_from_file_location
import json
import os
from pathlib import Path

from sqlalchemy import create_engine, func, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool

from db_url import with_explicit_driver
from github_database_tls import connection_args
from services.newsletter_receipt_store import (
    MAX_EXPIRY_BATCH, expire_pending_confirmations, has_expired_confirmations, requests,
)

LOOPBACK = {"127.0.0.1", "::1", "localhost"}
LIBPQ_REDIRECT = {
    "PGHOSTADDR", "PGSERVICE", "PGSERVICEFILE", "PGOPTIONS", "PGPASSFILE", "PGPASSWORD",
    "PGSSLCERT", "PGSSLKEY", "PGTARGETSESSIONATTRS",
}


def open_target():
    raw = os.environ.get("DATABASE_URL", "")
    if not raw or any(os.environ.get(name) for name in LIBPQ_REDIRECT):
        raise ValueError("An explicit PostgreSQL target is required")
    url = make_url(with_explicit_driver(raw))
    if (url.drivername != "postgresql+psycopg2" or not url.host or not url.username
            or not url.database or url.normalized_query.keys() - {"sslmode", "sslrootcert"}
            or any(len(values) != 1 for values in url.normalized_query.values())):
        raise ValueError("PostgreSQL connection options refused")

    tls = connection_args()
    cluster = None
    if os.environ.get("GITHUB_ACTIONS") == "true":
        # Reuse the approved, project-bound endpoint and TLS qualification
        # without bringing the seeding workflow or its schema head into this job.
        path = Path(__file__).resolve().parents[2] / "scripts/verification/github_database_qualify.py"
        spec = spec_from_file_location("newsletter_github_target", path)
        qualification = module_from_spec(spec)
        spec.loader.exec_module(qualification)
        qualification.connection_options(raw)
        if tls.get("sslmode") != "verify-full":
            raise ValueError("Hosted database TLS is unavailable")
        cluster = qualification.CLUSTER
    elif url.host not in LOOPBACK and url.query.get("sslmode") != "verify-full":
        raise ValueError("Remote PostgreSQL requires verify-full")
    return create_engine(
        url, poolclass=NullPool, hide_parameters=True,
        connect_args={"connect_timeout": 5, "hostaddr": "", "gssencmode": "disable", **tls},
    ), cluster, bool(tls or url.host not in LOOPBACK or url.query.get("sslmode") == "verify-full")


def run_batch(engine, args, cluster, tls_required):
    with engine.begin() as connection:
        if not args.apply:
            connection.exec_driver_sql("SET TRANSACTION READ ONLY")
        connection.exec_driver_sql("SET LOCAL statement_timeout = '5s'")
        connection.exec_driver_sql("SET LOCAL lock_timeout = '1s'")
        connection.exec_driver_sql("SET LOCAL idle_in_transaction_session_timeout = '5s'")
        connection.exec_driver_sql("SET LOCAL search_path = pg_catalog")
        info = connection.connection.driver_connection.info
        if tls_required and (not info.ssl_in_use or info.dsn_parameters.get("sslmode") != "verify-full"):
            raise ValueError("PostgreSQL transport was not verified")
        identity = connection.execute(text("SELECT current_database(), current_user, session_user")).one()
        if tuple(identity) != (args.expected_database, args.expected_role, args.expected_role):
            raise ValueError("PostgreSQL target identity refused")
        if cluster is not None and connection.scalar(text(
            "SELECT system_identifier::text FROM pg_catalog.pg_control_system()"
        )) != cluster:
            raise ValueError("PostgreSQL cluster identity refused")
        if connection.scalar(select(func.to_regclass(requests.fullname))) is None:
            return {"status": "not_migrated", "deleted": 0, "remaining": None}, 1
        now = connection.scalar(select(func.clock_timestamp()))
        with Session(bind=connection) as db:
            deleted = expire_pending_confirmations(db, now, limit=args.limit) if args.apply else 0
            remaining = has_expired_confirmations(db, now)

    if not args.apply:
        return {"status": "observed", "deleted": deleted, "remaining": remaining}, 0
    return {"status": "partial" if remaining else "complete", "deleted": deleted, "remaining": remaining}, 2 if remaining else 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--expected-database", required=True)
    parser.add_argument("--expected-role", required=True)
    parser.add_argument("--limit", type=int, default=MAX_EXPIRY_BATCH)
    parser.add_argument("--apply", action="store_true", help="Apply one batch rather than inspecting backlog.")
    args = parser.parse_args(argv)
    if not 1 <= args.limit <= MAX_EXPIRY_BATCH:
        parser.error(f"Choose a batch size from 1 to {MAX_EXPIRY_BATCH}.")

    try:
        engine, cluster, tls_required = open_target()
        try:
            result, exit_code = run_batch(engine, args, cluster, tls_required)
        finally:
            engine.dispose()
    except Exception:
        # Connection, SQL and driver errors can embed a URI or row value.
        result, exit_code = {"status": "unconfirmed", "deleted": None, "remaining": None}, 1
    print(json.dumps({"operation": "newsletter_expiry", "apply": args.apply, **result}, sort_keys=True))
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
