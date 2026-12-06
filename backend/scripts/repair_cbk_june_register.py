"""Preview or restore the three June 2026 CBK register rows affected by #1215."""

import argparse
from collections import defaultdict
from datetime import date, datetime
from decimal import Decimal
from hashlib import sha256
import json
from pathlib import Path

from sqlalchemy import select, text

from models import Country, DocumentType, Entity, EntityType, Loan, SourceDocument
from seeding.domains.national_debt.cbk_bulletin import _TABLE_TITLE_ANCHOR
from seeding.domains.national_debt.domestic_admission import (
    DomesticAdmissionError, DomesticObservation, _COLUMNS,
    qualified_stored_observations, stored_domestic_batch,
)
from seeding.domains.national_debt.interest_terms import TERMS_KEY
from seeding.domains.national_debt.writer import _lock_debt_register


JUNE_DOCUMENT = 2561
DECEMBER_DOCUMENT = 2430
JUNE_DIGEST = "1e813b3a6f0009273a3bd9cf904e2fdf6e91cdd56425d16b2bd0d0cea8c707cd"
JUNE_BYTES = 1457617
JUNE_PAGE = 57
JUNE_PERIOD = date(2026, 6, 1)
REGISTER_FISCAL_START = datetime(2025, 7, 1)
DECEMBER_URL = ("https://www.centralbank.go.ke/uploads/statistical_bulletin/"
                "107371226_Statistical%20Bulletin%20-%20December%202025.pdf")

# The left column in BEFORE is the known substituted amount. These are register
# values, independently identified by loan ID and the Table 4.1.4 cell below.
BEFORE = {
    381: (Decimal("4564000000000"), datetime(2000, 1, 1), None),
    383: (Decimal("1050000000000"), datetime(2024, 1, 1), datetime(2025, 12, 31)),
    384: (Decimal("250000000000"), datetime(2024, 7, 1), datetime(2025, 6, 30)),
}
JUNE_ROWS = {
    381: ("Domestic Treasury Bonds", Decimal("6021154100000")),
    383: ("Domestic Treasury Bills (91-day, 182-day, 364-day)", Decimal("1133165100000")),
    384: ("CBK Overdraft Facility", Decimal("90992700000")),
    439: ("Advances from Commercial Banks", Decimal("3558300000")),
    568: ("Other Domestic Debt", Decimal("78331900000")),
}


def _fingerprint(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":"),
                             default=str).encode()).hexdigest()


def _verified_bytes(store):
    try:
        body = store.read(JUNE_DIGEST)
    except (OSError, RuntimeError, TypeError, ValueError):
        raise DomesticAdmissionError("The enrolled June bulletin could not be read from the receipt store") from None
    if len(body) != JUNE_BYTES or not body.startswith(b"%PDF-") or sha256(body).hexdigest() != JUNE_DIGEST:
        raise DomesticAdmissionError("Retained bytes do not match the enrolled June bulletin")


def _plan(session, *, mutate):
    entity_id, country_id = session.execute(select(Entity.id, Country.id).join(Country, Entity.country_id == Country.id)
        .where(Country.iso_code == "KEN", Entity.type == EntityType.NATIONAL,
               Entity.canonical_name == "National Government")).one()
    if any(isinstance(row, Loan) and row.id in JUNE_ROWS
           for row in session.dirty.union(session.deleted).union(session.new)):
        raise DomesticAdmissionError("Pending changes overlap the reviewed CBK repair rows")
    statement = (select(Loan).where(Loan.entity_id == entity_id, Loan.lender.in_(_COLUMNS))
                 .order_by(Loan.id).execution_options(populate_existing=True))
    if mutate:
        statement = statement.with_for_update(nowait=True)
    rows = session.scalars(statement).all()
    if {row.id: row.lender for row in rows} != {key: value[0] for key, value in JUNE_ROWS.items()}:
        raise DomesticAdmissionError("Stored national instrument identities differ from the reviewed repair")
    documents = {doc.id: doc for doc in session.execute(
        select(SourceDocument.id, SourceDocument.country_id, SourceDocument.publisher,
               SourceDocument.doc_type, SourceDocument.url)
        .where(SourceDocument.id.in_((DECEMBER_DOCUMENT, JUNE_DOCUMENT))))}
    december, june = documents.get(DECEMBER_DOCUMENT), documents.get(JUNE_DOCUMENT)
    if (any(doc is None or doc.country_id != country_id or doc.publisher != "Central Bank of Kenya"
            or doc.doc_type != DocumentType.LOAN for doc in (december, june))
            or not isinstance(december.url, str) or december.url.replace(" ", "%20") != DECEMBER_URL):
        raise DomesticAdmissionError("Existing CBK source-document identities differ")

    expected = {name: DomesticObservation(JUNE_PERIOD, JUNE_DIGEST, amount) for name, amount in JUNE_ROWS.values()}
    if stored_domestic_batch(session) != expected:
        raise DomesticAdmissionError("Stored CBK history is incomplete, newer, or conflicts with the enrolled June bulletin")
    active = stored_domestic_batch(session, head_only=True)

    candidates = defaultdict(list)
    for row, evidence, receipt, observation in qualified_stored_observations(session, rows):
        column, _ = _COLUMNS[row.lender]
        locator = {"page": JUNE_PAGE, "table": _TABLE_TITLE_ANCHOR,
                   "cell": f"2026-06 / column {column + 1}: {row.lender}"}
        if (observation == expected[row.lender] and evidence["receipt"]["source_document_id"] == JUNE_DOCUMENT
                and evidence["locator"] == locator and receipt.get("storage_key") == JUNE_DIGEST
                and receipt.get("byte_size") == JUNE_BYTES):
            candidates[row.id].append(evidence)

    result, updates, fingerprints = [], [], []
    for row in rows:
        _, june_amount = JUNE_ROWS[row.id]
        if (not candidates[row.id] or row.currency != "KES" or row.principal != row.outstanding
                or row.debt_category is None or row.debt_category.value != _COLUMNS[row.lender][1]
                or not isinstance(row.provenance, list) or not row.provenance
                or not isinstance(row.provenance[-1], dict)):
            raise DomesticAdmissionError(f"Loan {row.id} lacks the expected June evidence or stored identity")
        before = (row.outstanding, row.issue_date, row.maturity_date)
        after = (june_amount, REGISTER_FISCAL_START, None)
        if before == after and row.source_document_id == JUNE_DOCUMENT:
            if row.id in BEFORE and active.get(row.lender) != expected[row.lender]:
                raise DomesticAdmissionError(f"Loan {row.id} has the June balance but lacks active June evidence")
            disposition = "unchanged"
        elif (row.id in BEFORE and before == BEFORE[row.id] and row.source_document_id == DECEMBER_DOCUMENT
                and row.interest_rate is None and row.extraction_id is None and row.page_ref is None
                and row.source_hash is None):
            disposition = "would_update"
            updates.append((row, candidates[row.id][-1], june_amount))
        else:
            raise DomesticAdmissionError(f"Loan {row.id} differs from the reviewed before and after states")
        observation = candidates[row.id][-1]
        result.append({"loan_id": row.id, "lender": row.lender, "disposition": disposition,
                       "before_kes_each_principal_and_outstanding": format(row.outstanding, ".2f"),
                       "after_kes_each_principal_and_outstanding": format(june_amount, ".2f"),
                       "issue_date_before": row.issue_date.date().isoformat(),
                       "issue_date_after": REGISTER_FISCAL_START.date().isoformat(),
                       "maturity_date_before": row.maturity_date.date().isoformat() if row.maturity_date else None,
                       "maturity_date_after": None, "source_before": row.source_document_id,
                       "source_after": JUNE_DOCUMENT, "existing_extraction_id": observation["receipt"]["extraction_id"],
                       "locator": observation["locator"]})
        fingerprints.append(_fingerprint({"provenance": row.provenance, "updated_at": row.updated_at,
                                          "evidence": observation, "basis": row.basis}))
    token = _fingerprint({"edition": JUNE_DIGEST, "source_url": june.url, "rows": result, "proof": fingerprints})
    delta = sum((amount - row.outstanding for row, _, amount in updates), Decimal(0))
    return {"reporting_month_end": "2026-06-30", "verified_sha256": JUNE_DIGEST,
            "existing_source_url": june.url, "plan_sha256": token,
            "register_outstanding_delta_kes": format(delta, ".2f"), "loans": result}, updates


def repair(session, store, *, approved_plan=None):
    """Use existing verified evidence. The caller controls the transaction."""
    _verified_bytes(store)
    with session.no_autoflush:
        if approved_plan is not None:
            _lock_debt_register(session)
        report, updates = _plan(session, mutate=approved_plan is not None)
    if approved_plan is None or not updates:
        return report
    if approved_plan != report["plan_sha256"]:
        raise DomesticAdmissionError("The current register differs from the approved preflight")
    with session.begin_nested():
        for row, evidence, amount in updates:
            row.principal = row.outstanding = amount
            row.issue_date, row.maturity_date = REGISTER_FISCAL_START, None
            row.source_document_id = JUNE_DOCUMENT
            latest = row.provenance[-1]
            entry = {"dataset_id": "cbk-june-register-repair-1215", "measurement_period": "2026-06",
                     "source_evidence": [evidence]}
            if TERMS_KEY in latest:
                entry[TERMS_KEY] = latest[TERMS_KEY]
            row.provenance = [*row.provenance, entry]
        session.flush()
        _, remaining = _plan(session, mutate=False)
        if remaining:
            raise DomesticAdmissionError("Restored CBK rows did not retain the reviewed June evidence")
    for row in report["loans"]:
        if row["disposition"] == "would_update":
            row["disposition"] = "updated"
    return report


def main(argv=None):
    from database import SessionLocal
    from seeding.config import get_settings
    from services.receipt_store import LocalReceiptStore, configured_receipt_store

    parser = argparse.ArgumentParser(description=__doc__)
    storage = parser.add_mutually_exclusive_group(required=True)
    storage.add_argument("--receipt-dir", type=Path)
    storage.add_argument("--configured-receipt-store", action="store_true")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--preflight", action="store_true")
    mode.add_argument("--apply", metavar="APPROVED_PLAN_SHA256")
    args = parser.parse_args(argv)
    store = (configured_receipt_store(get_settings()) if args.configured_receipt_store
             else LocalReceiptStore(args.receipt_dir))
    with SessionLocal.begin() as session:
        if args.preflight:
            session.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
        report = repair(session, store, approved_plan=args.apply)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
