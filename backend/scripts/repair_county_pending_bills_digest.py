"""Preview, or fill in, the missing PDF fingerprint on 46 county unpaid-bills rows.

Why: the rows for 30 June 2026 were stored with ``receipt.digest = null``. The
nightly job replaces a stock for the same date only when the stored fingerprint
equals the new one, so it refuses these rows every night and always will (#1324).

What it does: takes the exact report as a file, checks its SHA-256 and size,
reads Table 2.10 again with the nightly's own parser, and holds every stored row
against it: county, amount, date, table, page, cell, source link and document.
If one row, or one county, does not match, it refuses all of them.

It fills in ``receipt.digest`` and nothing else that is a claim: no download is
invented, ``extraction_id`` and the row's failed checks stay as they are, and
``digest_repair`` says how the fingerprint got there. The next nightly run then
replaces the whole record with one that has its own download receipt.

    python scripts/repair_county_pending_bills_digest.py --pdf report.pdf --preflight
    python scripts/repair_county_pending_bills_digest.py --pdf report.pdf --apply PLAN_SHA256

``--preflight`` runs in a read-only transaction and prints the plan and its
SHA-256. ``--apply`` needs that value, and refuses if anything changed since.
"""

from __future__ import annotations

import argparse
from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal
from hashlib import sha256
import json
from pathlib import Path
import sys

BACKEND = Path(__file__).resolve().parents[1]
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from sqlalchemy import text  # noqa: E402

from models import DebtCategory, Entity, EntityType, Loan, SourceDocument  # noqa: E402
from seeding.domains.pending_bills.fetcher import (  # noqa: E402
    COB_PUBLISHER,
    COB_YEAR_END_PUBLICATION,
    check_county_payables_entries,
    county_payables_payload,
)
from seeding.domains.pending_bills.parser import parse_pending_bills_payload  # noqa: E402
from seeding.domains.pending_bills.stock_publication import (  # noqa: E402
    require_stock_replacement,
    stock_entry,
)
from seeding.domains.pending_bills.writer import _build_lender_name, _lock_pending_rows  # noqa: E402


@dataclass(frozen=True)
class Edition:
    url: str
    sha256: str
    bytes: int
    as_at: str


REPORT = Edition(
    url="https://cob.go.ke/download/county-governments-budget-implementation-review-report-"
        "for-the-financial-year-2025-26/?wpdmdl=16482",
    sha256="919930622bc9fbc0c0b5cdcb566219e4f1432e7c9a3329dfd5bb23616cd33c20",
    bytes=53_561_130,
    as_at="2026-06-30",
)


class RepairRefused(RuntimeError):
    """At least one row could not be proven, so none is touched."""


def verified_entries(path: Path, edition: Edition = REPORT) -> list:
    """The county table of the exact report, read by the nightly's parser."""
    from seeding.pdf_parsers import CbirrYearEndPayablesParser

    require_exact_bytes(path.read_bytes(), edition)
    return CbirrYearEndPayablesParser(path).parse()


def require_exact_bytes(body: bytes, edition: Edition = REPORT) -> None:
    if not body.startswith(b"%PDF-") or len(body) != edition.bytes or sha256(body).hexdigest() != edition.sha256:
        raise RepairRefused("This file is not the report the rows name: its size or SHA-256 differs")


def _fingerprint(value) -> str:
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), default=str).encode()).hexdigest()


def _expected(entries: list, edition: Edition):
    check_county_payables_entries(entries, edition.url)
    payload = county_payables_payload(entries, edition.url)
    if payload["county_table"]["as_at"] != edition.as_at:
        raise RepairRefused(f"The report's table is dated {payload['county_table']['as_at']}")
    records = {_build_lender_name(r): r for r in parse_pending_bills_payload(payload)}
    cells = {f"{e['county']} County": e for e in entries if e.get("status") == "reported"}
    if len(records) != len(cells):
        raise RepairRefused("The report's county table does not give one record per reported county")
    return payload["county_table"], records, cells


def _row_problems(row, entry, record, cell, document, edition) -> list:
    """Everything about one stored row that the report does not bear out."""
    county = record.entity_name
    evidence = entry.get("source_evidence")
    if not isinstance(evidence, list) or len(evidence) != 1 or not isinstance(evidence[0], dict):
        return ["does not hold exactly one observation"]
    seen = evidence[0]
    receipt = seen.get("receipt") if isinstance(seen.get("receipt"), dict) else {}
    identity = seen.get("identity") if isinstance(seen.get("identity"), dict) else {}
    amount = record.total_pending
    checks = {
        "county": row.entity is not None and row.entity.type == EntityType.COUNTY
        and row.entity.canonical_name == county and identity.get("geography") == county,
        "amount": row.outstanding == amount and row.principal == amount and row.currency == "KES"
        and str(seen.get("value")) == str(amount) and seen.get("unit") == "KES",
        "printed amount": str(seen.get("raw_value")) == str(cell["total_millions"])
        and seen.get("raw_unit") == "million_KES"
        and Decimal(str(cell["total_millions"])) * 1_000_000 == amount,
        "date": entry.get("as_at") == edition.as_at and identity.get("period") == edition.as_at,
        "table and page": entry.get("table") == cell["table"] and entry.get("page") == cell["page"]
        and seen.get("locator") == {"page": cell["page"], "table": cell["table"],
                                    "cell": f"{cell['county']} / Grand Total"},
        "source link": entry.get("source_url") == edition.url,
        "document": row.source_document_id == document.id,
        "what is measured": identity.get("measure") == "outstanding" and seen.get("source_kind") == "pdf"
        and (identity.get("dimensions") or {}).get("lender") == row.lender,
        "reader notes": (entry.get("reader_notes") or []) == record.reader_notes,
        "fingerprint": receipt.get("digest") in (None, edition.sha256),
        # A row with a download of its own has a fingerprint already. One that
        # claims a download and has none is not the defect this repairs.
        "download": receipt.get("digest") is not None or receipt.get("extraction_id") is None,
    }
    return [name for name, held in checks.items() if not held]


def plan(session, entries: list, edition: Edition = REPORT, *, lock: bool = False):
    """Prove every row. Returns the printable plan and the rows to fill."""
    county_table, records, cells = _expected(entries, edition)
    documents = session.query(SourceDocument).filter(
        SourceDocument.url == edition.url, SourceDocument.publisher == COB_PUBLISHER).all()
    held = {d.id: d for d in documents if (d.meta or {}).get("county_payables") is not None}
    if not held:
        raise RepairRefused("No stored document holds this report's county table")
    if any(d.meta["county_payables"] != county_table for d in held.values()):
        raise RepairRefused("The stored list of counties that did not report differs from the report")

    rows = _lock_pending_rows(session, EntityType.COUNTY) if lock else (
        session.query(Loan).populate_existing().join(Entity, Entity.id == Loan.entity_id)
        .filter(Entity.type == EntityType.COUNTY, Loan.debt_category == DebtCategory.PENDING_BILLS).all())
    dated = []
    for row in rows:
        entry = stock_entry(row.provenance, COB_YEAR_END_PUBLICATION)
        if entry is not None and entry.get("as_at") == edition.as_at:
            dated.append((row, entry))
    lenders = [row.lender for row, _ in dated]
    if len(set(lenders)) != len(lenders) or set(lenders) != set(records):
        missing, extra = sorted(set(records) - set(lenders)), sorted(set(lenders) - set(records))
        raise RepairRefused(f"Stored rows are not the report's counties. Missing: {missing}. "
                            f"Not in the report: {extra}. Stored: {len(lenders)}, printed: {len(records)}")

    # The report can be stored more than once. The rows say which copy is theirs.
    named = {row.source_document_id for row, _ in dated}
    if len(named) != 1 or not named <= held.keys():
        raise RepairRefused("The stored rows do not all name one stored document of this report")
    document = held[named.pop()]

    problems, listed, fill, state = {}, [], [], []
    for row, entry in sorted(dated, key=lambda pair: pair[0].lender):
        record = records[row.lender]
        wrong = _row_problems(row, entry, record, cells[record.entity_name], document, edition)
        if wrong:
            problems[record.entity_name] = wrong
            continue
        needs = entry["source_evidence"][0]["receipt"].get("digest") is None
        if needs:
            fill.append(row)
        listed.append({"loan_id": row.id, "county": record.entity_name, "amount_kes": format(row.outstanding, ".2f"),
                       "page": entry["page"], "digest": "would_fill" if needs else "already_there"})
        state.append({"id": row.id, "provenance": row.provenance, "updated_at": row.updated_at,
                      "outstanding": format(row.outstanding, ".2f")})
    if problems:
        raise RepairRefused("Not proven against the report, so nothing is changed: "
                            + "; ".join(f"{name}: {', '.join(wrong)}" for name, wrong in problems.items()))
    report = {
        "report_url": edition.url, "report_sha256": edition.sha256, "as_at": edition.as_at,
        "source_document_id": document.id, "rows_proven": len(listed), "rows_to_fill": len(fill),
        "counties_the_report_has_no_figure_for": county_table["not_reported"],
        "plan_sha256": _fingerprint({"edition": edition.sha256, "document": document.id, "rows": state}),
        "rows": listed,
    }
    return report, fill, (records, county_table)


def repair(session, entries: list, edition: Edition = REPORT, *, approved_plan: str | None = None) -> dict:
    """The caller owns the transaction. Without ``approved_plan``, only reads."""
    with session.no_autoflush:
        report, fill, (records, county_table) = plan(session, entries, edition, lock=approved_plan is not None)
    report["applied"] = False
    if approved_plan is None:
        return report
    if approved_plan != report["plan_sha256"]:
        raise RepairRefused("The stored rows differ from the plan that was approved. Run --preflight again")
    now = datetime.now(timezone.utc).isoformat()
    with session.begin_nested():
        for row in fill:
            provenance = deepcopy(row.provenance)
            entry = stock_entry(provenance, COB_YEAR_END_PUBLICATION)
            entry["source_evidence"][0]["receipt"]["digest"] = edition.sha256
            entry["digest_repair"] = {
                "issue": 1324, "repaired_at": now, "sha256": edition.sha256, "bytes": edition.bytes,
                "proof": "row held against a re-read of the exact report; no download is claimed",
            }
            row.provenance = provenance
        session.flush()
        session.expire_all()
        # The nightly's own check, on what is now stored.
        rows = [r for r in _lock_pending_rows(session, EntityType.COUNTY)]
        accepted = require_stock_replacement(rows, records, COB_YEAR_END_PUBLICATION, edition.as_at,
                                             edition.sha256, edition.url, county_table)
        if set(accepted) != set(records):
            raise RepairRefused("The nightly check would still refuse these rows")
    report["applied"] = True
    for listed in report["rows"]:
        if listed["digest"] == "would_fill":
            listed["digest"] = "filled"
    return report


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--pdf", type=Path, required=True, help="the exact report, downloaded from its own page")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--preflight", action="store_true", help="print the plan and change nothing")
    mode.add_argument("--apply", metavar="PLAN_SHA256", help="the plan_sha256 that --preflight printed")
    args = parser.parse_args(argv)
    try:
        entries = verified_entries(args.pdf)
        from database import SessionLocal

        with SessionLocal.begin() as session:
            if args.preflight:
                session.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
            report = repair(session, entries, approved_plan=args.apply)
    except RepairRefused as refused:
        print(f"REFUSED. Nothing was changed. {refused}", file=sys.stderr)
        return 2
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
