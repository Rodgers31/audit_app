"""Writer for pending bills data to database.

Persists parsed PendingBillRecord objects to the loans table using
the PENDING_BILLS debt category, following the same pattern as
the national_debt writer.
"""

from __future__ import annotations

import hashlib
import json
import logging
import math
from dataclasses import replace
from functools import wraps
from datetime import date, datetime, timezone
from decimal import Decimal

from models import Country, DebtCategory, DocumentType, Entity, EntityType, Loan, SourceDocument
from services.publication_gate import (
    COUNTY_PENDING_BILLS_PUBLICATION,
    NATIONAL_PENDING_BILLS_PUBLICATION,
)
from sqlalchemy import text
from sqlalchemy.orm import Session, joinedload
from .parser import PendingBillRecord, require_pending_amount
from .stock_publication import require_stock_acquisition, require_stock_replacement, stock_entry

logger = logging.getLogger("seeding.pending_bills.writer")


def _write_pending_bills(
    session: Session,
    records: list[PendingBillRecord],
    source_url: str | None = None,
    source_title: str | None = None,
    dry_run: bool = False,
    publication: str | None = None,
    publisher: str | None = None,
    county_table: dict | None = None,
    aging: dict | None = None,
    assembly_aging: dict | None = None,
    native_report_authority=None,
    context=None,
    require_native_stock: bool = False,
) -> tuple[int, int]:
    """
    Write pending bills records to the loans table.

    ``county_table`` (county payloads only) is what the report says about the
    counties it gives no figure for — ``{"as_at", "table", "not_reported",
    "withheld"}`` — kept on the report's source document, because a county
    with no figure has no row to keep it on, and "not reported to the CoB at
    30 June 2026" is a different thing to tell a reader than a bare dash.

    Each record becomes a Loan row with debt_category = PENDING_BILLS.
    Uses upsert logic: if a matching loan already exists (by entity +
    lender composite key), it gets updated; otherwise a new row is created.

    Args:
        session: DB session
        records: Parsed pending bill records
        source_url: Source document URL
        source_title: Source document title
        dry_run: If True, log but don't commit

    Returns:
        Tuple of (created_count, updated_count)
    """
    created = 0
    updated = 0

    if not isinstance(records, list):
        raise ValueError("Pending bills records must be a list")
    cohorts = [("county_executive", aging), ("county_assembly", assembly_aging)]
    cohorts = [(scope, cohort) for scope, cohort in cohorts if cohort is not None]
    for scope, cohort in cohorts:
        from .aging import require_intact_aging

        require_intact_aging(cohort)
        if cohort["scope"] != scope:
            raise ValueError("Aging payload supplied for a different population")
        if not records:
            raise ValueError("Aging requires the associated county stock rows")
    if not records:
        logger.info("No pending bills records to write")
        return created, updated

    # Each half of pending bills comes from ONE publication: the National
    # Government's from the Treasury BROP, the counties' from the Controller of
    # Budget's year-end CBIRR (#238). A payload writes only the side its
    # publication is the source for, and any other payload writes nothing. The
    # git fixture the fetcher falls back to carries invented figures on both
    # sides:
    #
    # * seven counties (Nairobi 98.7B, ...) under the same lender key the
    #   county rows use, so one failed fetch OVERWROTE the published figure
    #   (#238);
    # * eleven ministries and state corporations (405.4B) under lender keys the
    #   BROP never uses, so they were ADDED beside its two national lines and
    #   stayed there — 931.3B served against the 525.9B the BROP prints, the
    #   same bills counted twice (#265).
    if publication == NATIONAL_PENDING_BILLS_PUBLICATION:
        writes_county = False
    elif publication == COUNTY_PENDING_BILLS_PUBLICATION:
        writes_county = True
    else:
        if cohorts:
            raise ValueError("Aging requires a county pending-bills publication")
        logger.warning(
            "pending bills: not writing %d record(s) from a %s payload — "
            "national pending bills are read from the Treasury BROP and county "
            "pending bills from the Controller of Budget's year-end report only",
            len(records),
            publication or "fixture",
        )
        return created, updated
    if cohorts and not writes_county:
        raise ValueError("Aging cannot be supplied for national pending bills")
    if any(not isinstance(r, PendingBillRecord) for r in records):
        raise ValueError("Pending bills records must be PendingBillRecord objects")
    if any(
        not isinstance(r.entity_type, str) or not isinstance(r.category, str)
        for r in records
    ):
        raise ValueError("Pending bills entity type and category must be strings")
    off_side = [r for r in records if _is_county_record(r) != writes_county]
    if off_side:
        if require_native_stock:
            raise ValueError("Pending bills stock mixes obligation populations")
        logger.warning(
            "pending bills: not writing %d %s record(s) from a %s payload — it "
            "is not the source for that side",
            len(off_side),
            "national" if writes_county else "county",
            publication,
        )
    records = [r for r in records if _is_county_record(r) == writes_county]
    if not records:
        if cohorts:
            raise ValueError("Aging requires the associated county stock rows")
        return created, updated

    records = _validated_records(records, source_url, source_title, publisher)
    if cohorts:
        from .aging import require_stock_binding

        for _, cohort in cohorts:
            require_stock_binding(cohort, records)

    accepted_by_lender = {}
    if require_native_stock:
        # The comparison must observe commits made while waiting for the
        # entity locks, including writes committed after this transaction began.
        if session.scalar(text("SHOW transaction_isolation")) != "read committed":
            raise ValueError("Pending-bills stock comparison requires READ COMMITTED")
        day, digest = require_stock_acquisition(records, source_url, publisher, county_table, county=writes_county)
        side = EntityType.COUNTY if writes_county else EntityType.NATIONAL
        current_rows = _lock_pending_rows(session, side)
        accepted_by_lender = require_stock_replacement(
            current_rows, {_build_lender_name(record): record for record in records},
            publication, day, digest, source_url, county_table,
        )
    elif writes_county:
        _require_forward_county_edition(session, records, county_table)

    if writes_county:
        # Resolve the whole county edition before creating its source or
        # retiring any prior figure. A skipped identity is not a missing row
        # in the publisher's table, and may not erase a known county amount.
        county_entities = []
        for record in records:
            if (record.entity_type or "").strip().lower() != "county":
                raise ValueError("County publication requires county entity types")
            entity = _get_or_create_entity(session, record.entity_name, "county")
            if entity is None:
                raise ValueError(f"Unresolved county identity: {record.entity_name}")
            county_entities.append(entity)
        if len({entity.id for entity in county_entities}) != len(county_entities):
            raise ValueError("County edition repeats a county identity")

    written: set[tuple[int, str]] = set()
    financial_rows = []
    # Same URL/date does not identify a correction edition. Fingerprint this
    # whole batch so a partial same-day replacement cannot be added to rows
    # retained from an earlier parse (including same-URL reissues).
    publication_batch = hashlib.sha256(
        json.dumps(
            sorted(
                (
                    record.entity_name,
                    record.category,
                    record.fiscal_year,
                    str(record.total_pending),
                    record.as_at or "",
                    record.source_url or source_url or "",
                )
                for record in records
            ),
            ensure_ascii=False,
        ).encode()
    ).hexdigest()

    # Get or create the source document
    source_doc = None if require_native_stock and dry_run else _get_or_create_source_document(
        session, source_url, source_title, publisher=publisher,
        native_report_authority=native_report_authority, exact_source=require_native_stock,
        stored_source_ids={row.source_document_id for row in accepted_by_lender.values()},
    )
    previous_meta = dict(source_doc.meta) if source_doc and isinstance(source_doc.meta, dict) else {}
    stock_observations = []
    was_current = False
    if writes_county and source_doc is not None and not dry_run:
        from services.pending_bills_aging import current_stock_binding

        # Snapshot selection under the county writer locks, before replacing
        # any stock. A historical source cannot elect itself on an old retry.
        was_current = session.query(SourceDocument.id).filter(
            SourceDocument.id == source_doc.id,
            *current_stock_binding(records[0].as_at)).first() is not None
        source_doc.meta = {
            **(source_doc.meta if isinstance(source_doc.meta, dict) else {}),
            "county_payables": dict(county_table) if county_table else None,
            "pending_bills_publication_batch": publication_batch,
            "pending_bills_aging_v1": None,
            "pending_bills_assembly_aging_v2": None,
        }

    for index, record in enumerate(records):
        entity = (
            county_entities[index]
            if writes_county
            else _get_or_create_entity(session, record.entity_name, record.entity_type)
        )
        if not entity:
            if require_native_stock:
                raise ValueError(f"Unresolved pending-bills entity: {record.entity_name}")
            logger.warning(
                f"Could not resolve entity: {record.entity_name} "
                f"({record.entity_type}). Skipping."
            )
            continue

        # Build a deterministic lender name based on category
        lender_name = _build_lender_name(record)
        written.add((entity.id, lender_name))

        if require_native_stock:
            existing = accepted_by_lender.get(lender_name)
            if existing is not None and existing.entity_id != entity.id:
                raise ValueError("Stored pending-bills entity differs from the accepted source")
        else:
            existing = session.query(Loan).filter(
                Loan.entity_id == entity.id,
                Loan.lender == lender_name,
                Loan.debt_category == DebtCategory.PENDING_BILLS,
            ).first()

        provenance = {
            "source": "cob_pending_bills_etl",
            # Which publication this figure was read from — the BROP for a
            # national row, the CoB year-end report for a county row. Declared
            # by the fetcher, re-stamped on every write.
            "publication": publication,
            "publication_batch": publication_batch,
            "fiscal_year": record.fiscal_year,
            "category": record.category,
            "source_url": record.source_url or source_url,
            "extracted_at": datetime.now(timezone.utc).isoformat(),
        }
        if context is not None and type(context.job_id) is int and context.job_id>0:
            provenance['ingestion_job_id']=context.job_id
        if record.eligible_pending is not None:
            provenance["eligible_pending"] = float(record.eligible_pending)
        if record.ineligible_pending is not None:
            provenance["ineligible_pending"] = float(record.ineligible_pending)
        if record.notes:
            provenance["notes"] = record.notes
        # The day the figure is a stock on, the table and page it is printed
        # on, and what the report says about it — each read by the parser.
        if record.as_at:
            provenance["as_at"] = record.as_at
        if record.source_table:
            provenance["table"] = record.source_table
        if record.source_page:
            provenance["page"] = record.source_page
        if record.reader_notes:
            provenance["reader_notes"] = [dict(n) for n in record.reader_notes]
        if record.source_evidence and not dry_run:
            from ...pdf_evidence import bind_pdf_evidence
            provenance["source_evidence"] = bind_pdf_evidence(session, source_doc, record.source_evidence,
                identity={"entity_id": entity.id, "geography": entity.canonical_name if writes_county else "KEN",
                          "period": record.as_at, "unit": "KES", "basis": "actual",
                          "dimensions": {"lender": lender_name, "debt_category": "pending_bills"}},
                values={"outstanding": record.total_pending})
            if require_native_stock and not all(
                all(evidence["checks"].values()) and evidence["receipt"]["digest"] == digest
                for evidence in provenance["source_evidence"]
            ):
                raise ValueError("Pending bills row does not match its retained PDF cell")
        if writes_county:
            stock_observations.append((record, entity, provenance.get("source_evidence", [])))

        if existing:
            if not dry_run:
                existing.principal = record.total_pending
                existing.outstanding = record.total_pending
                if require_native_stock and not writes_county and isinstance(existing.provenance, list):
                    existing.provenance = [provenance, *existing.provenance[1:]]
                else:
                    existing.provenance = provenance
                existing.updated_at = datetime.now(timezone.utc)
                if source_doc:
                    existing.source_document_id = source_doc.id
            updated += 1
            logger.debug(f"Updated: {lender_name} = {record.total_pending}")
        else:
            if not dry_run:
                loan = Loan(
                    entity_id=entity.id,
                    lender=lender_name,
                    debt_category=DebtCategory.PENDING_BILLS,
                    principal=record.total_pending,
                    outstanding=record.total_pending,
                    interest_rate=Decimal("0"),  # Pending bills carry no interest
                    issue_date=datetime.now(timezone.utc),
                    maturity_date=None,  # No maturity — these are overdue
                    currency="KES",
                    source_document_id=source_doc.id if source_doc else None,
                    provenance=provenance,
                )
                session.add(loan)
            created += 1
            logger.debug(f"Created: {lender_name} = {record.total_pending}")
        if not dry_run and provenance.get('source_evidence') and 'ingestion_job_id' in provenance:
            financial_rows.append(existing if existing is not None else loan)

    if writes_county and source_doc is not None and not dry_run:
        from .aging import retain_aging_pointers

        retained = retain_aging_pointers(session, source_doc, previous_meta,
            publication_batch=publication_batch, county_table=county_table,
            stock_observations=stock_observations, context=context, was_current=was_current)
        source_doc.meta = {**source_doc.meta, **retained}

    if cohorts:
        from .aging import require_intact_aging, persist_aging, scope_contract

        for scope, cohort in cohorts:
            require_intact_aging(cohort)
            if not dry_run:
                ref = persist_aging(session, source_doc, cohort,
                    publication_batch=publication_batch, records=records)
                key = scope_contract(scope)["metadata_key"]
                source_doc.meta = {**source_doc.meta, key: ref}

    if writes_county and source_doc is not None and context is not None:
        from ...native_report_authority import persist_native_report
        if context.dry_run is not dry_run:
            raise ValueError("Native authority and writer dry-run state differ")
        if native_report_authority is not None:
            expected = native_report_authority.value['period'].replace(' ', '')
            if any(r.fiscal_year.replace(' ', '') != expected
                   or r.as_at != native_report_authority.value['period_end'] for r in records):
                raise ValueError("Native report and pending-bill edition differ")
        persist_native_report(session, source_doc, native_report_authority,
            context=context, domain="pending_bills")
    elif writes_county and source_doc is not None and not dry_run:
        if native_report_authority is not None:
            raise ValueError("Exact native job context required")
        # Legacy direct writers cannot leave previously qualified authority active.
        from ...native_report_authority import persist_native_report
        from ...types import DomainRunContext
        persist_native_report(session, source_doc, None,
            context=DomainRunContext(None, False), domain="pending_bills")

    if not dry_run and require_native_stock and not writes_county:
        for row in current_rows:
            prior = stock_entry(row.provenance, publication)
            if prior is None or prior.get("as_at") == day:
                continue
            retired = {**prior, "publication": None, "superseded_by_edition": records[0].fiscal_year}
            if isinstance(row.provenance, list):
                row.provenance = [retired if entry is prior else entry for entry in row.provenance]
            else:
                row.provenance = retired
    if not dry_run and writes_county and not require_native_stock:
        editions = {r.fiscal_year for r in records}
        _retire_county_rows_not_written(
            session, written, editions.pop() if len(editions) == 1 else None
        )

    if not dry_run:
        session.flush()
        if financial_rows:
            from ...native_financial_gate import qualify_native_financial_rows
            qualify_native_financial_rows(session,financial_rows,domain='pending_bills',context=context)

    logger.info(
        f"Pending bills write complete: " f"{created} created, {updated} updated"
    )
    return created, updated


@wraps(_write_pending_bills)
def write_pending_bills(session: Session, *args, **kwargs) -> tuple[int, int]:
    """Keep an edition atomic even when the domain catches a write failure.

    Release the savepoint into the caller's transaction on success; never
    commit it here. A malformed late record cannot leave earlier rows dirty.
    """
    with session.begin_nested():
        return _write_pending_bills(session, *args, **kwargs)


def _validated_records(records, source_url, source_title, publisher):
    """Preflight the consumed batch before source, edition or loan mutation.

    Return normalized copies so direct callers cannot slip driver-specific
    representations through or have their own records partially modified.
    """
    for field, value in (
        ("source_url", source_url),
        ("source_title", source_title),
        ("publisher", publisher),
    ):
        if value is not None and (not isinstance(value, str) or not value.strip()):
            raise ValueError(f"Invalid pending bills {field}")
    validated = []
    for record in records:
        for field in ("entity_name", "entity_type", "category", "fiscal_year"):
            value = getattr(record, field)
            if not isinstance(value, str) or (
                field != "fiscal_year" and not value.strip()
            ):
                raise ValueError(f"Invalid pending bills {field}")
        for field in ("source_url", "source_title", "source_table", "notes"):
            value = getattr(record, field)
            if value is not None and not isinstance(value, str):
                raise ValueError(f"Invalid pending bills {field}")
        if (
            record.source_url is not None
            and source_url is not None
            and record.source_url != source_url
        ):
            raise ValueError("Pending bills record and batch disagree on source URL")
        if record.as_at is not None:
            if not isinstance(record.as_at, str):
                raise ValueError("Pending bills require an ISO as-at date")
            try:
                day = date.fromisoformat(record.as_at)
            except ValueError as exc:
                raise ValueError("Invalid pending bills as-at date") from exc
            if day.isoformat() != record.as_at:
                raise ValueError("Pending bills require an ISO as-at date")
        if record.source_page is not None and (
            type(record.source_page) is not int or record.source_page <= 0
        ):
            raise ValueError("Invalid pending bills source page")
        if not isinstance(record.reader_notes, list) or any(
            not isinstance(n, dict) for n in record.reader_notes
        ):
            raise ValueError("Pending bills reader notes must be objects")
        amounts = {
            field: require_pending_amount(
                getattr(record, field), field, optional=field != "total_pending"
            )
            for field in ("total_pending", "eligible_pending", "ineligible_pending")
        }
        # Loan principal/outstanding are Numeric(15,2). Reject overflow before
        # mutation; optional provenance amounts must also serialize finitely.
        if amounts["total_pending"] > Decimal("9999999999999.99"):
            raise ValueError("Pending bills total exceeds monetary storage range")
        if any(
            value is not None and not math.isfinite(float(value))
            for value in amounts.values()
        ):
            raise ValueError("Pending bills amount exceeds finite publication range")
        validated.append(replace(record, **amounts))
    for field in ("fiscal_year", "as_at"):
        if len({getattr(r, field) for r in validated}) > 1:
            raise ValueError(f"Pending bills records mix {field}")
    if len({r.source_url or source_url for r in validated}) > 1:
        raise ValueError("Pending bills records mix source URLs")
    return validated


def _require_forward_county_edition(session, records, county_table):
    """Validate the report's stock date before touching documents or loan rows.

    Upload IDs and retrieval times are not edition dates. Reject the whole
    incoming table (so the domain records PARTIAL) instead of overwriting a
    subset and retiring current rows from the rest of the counties.
    """

    def as_day(value):
        if not isinstance(value, str):
            raise ValueError("County pending bills require an ISO as-at date")
        try:
            parsed = date.fromisoformat(value)
        except ValueError as exc:
            raise ValueError("Invalid county pending-bills as-at date") from exc
        if parsed.isoformat() != value or (parsed.month, parsed.day) != (6, 30):
            raise ValueError(
                "County pending bills require the stated 30 June stock date"
            )
        return parsed

    dates = {as_day(record.as_at) for record in records}
    if len(dates) != 1:
        raise ValueError("County pending-bills records mix edition dates")
    incoming = dates.pop()
    if county_table is not None and not isinstance(county_table, dict):
        raise ValueError("County pending-bills table must be an object")
    if county_table is not None and as_day(county_table.get("as_at")) != incoming:
        raise ValueError(
            "County pending-bills table and records disagree on as-at date"
        )
    rows = _lock_pending_rows(session, EntityType.COUNTY)
    for row in rows:
        entries = (
            row.provenance if isinstance(row.provenance, list) else [row.provenance]
        )
        for entry in entries:
            if (
                isinstance(entry, dict)
                and entry.get("publication") == COUNTY_PENDING_BILLS_PUBLICATION
            ):
                if incoming < as_day(entry.get("as_at")):
                    raise ValueError(
                        f"Stale county edition {incoming}: published row {row.id} is dated {entry['as_at']}"
                    )


def _lock_pending_rows(session, side):
    # Serialize each publisher's writes even before its first loan exists.
    session.query(Entity).filter(Entity.type == side).order_by(Entity.id).with_for_update().all()
    return (session.query(Loan).populate_existing().join(Entity, Entity.id == Loan.entity_id)
            .filter(Entity.type == side, Loan.debt_category == DebtCategory.PENDING_BILLS).all())


def _is_county_record(record: PendingBillRecord) -> bool:
    """A record about a county, however the payload spelled its category."""
    category = (record.category or "").strip().lower()
    entity_type = (record.entity_type or "").strip().lower()
    return category == "county" or entity_type == "county"


def _retire_county_rows_not_written(
    session: Session, written: set[tuple[int, str]], edition: str | None
) -> int:
    """Stop publishing every county row this write did not make.

    A county payload is the whole of one report's table, so a county row it
    did not write is not that report's figure. The upsert key is (entity,
    lender), so a county the report states is overwritten in place; one it
    does not — Nandi reported at 30 June 2025 and not at 30 June 2026, or a
    row the parser now withholds on a re-read of the SAME edition — would keep
    its old figure, stamped as current, and be served and summed beside
    everyone's new one. The row is kept (it was published once) but no longer
    declares a publication.
    """
    retired = 0
    rows = (
        session.query(Loan)
        .join(Entity, Entity.id == Loan.entity_id)
        .filter(
            Entity.type == EntityType.COUNTY,
            Loan.debt_category == DebtCategory.PENDING_BILLS,
        )
        .all()
    )
    for loan in rows:
        prov = loan.provenance if isinstance(loan.provenance, dict) else None
        if not prov or prov.get("publication") != COUNTY_PENDING_BILLS_PUBLICATION:
            continue
        if (loan.entity_id, loan.lender) in written:
            continue
        loan.provenance = {
            **prov,
            "publication": None,
            "superseded_by_edition": edition,
        }
        retired += 1
    if retired:
        logger.warning(
            "pending bills: %d county row(s) are no longer published — the %s "
            "report does not state them",
            retired,
            edition,
        )
    return retired


def _build_lender_name(record: PendingBillRecord) -> str:
    """Build a descriptive lender name for the pending bill."""
    category_labels = {
        "mda": "Pending Bills — MDAs",
        "county": "Pending Bills — County Governments",
        "state_corporation": "Pending Bills — State Corporations",
    }
    base = category_labels.get(record.category, "Pending Bills")

    # If entity name is specific (not an aggregate), include it
    if record.entity_name and "all" not in record.entity_name.lower():
        return f"{base} ({record.entity_name})"
    return base


def _get_or_create_entity(
    session: Session, name: str, entity_type: str
) -> Entity | None:
    """Get or create entity by name and type."""
    type_mapping = {
        "national": EntityType.NATIONAL,
        "county": EntityType.COUNTY,
        "ministry": EntityType.MINISTRY,
        "agency": EntityType.AGENCY,
    }
    entity_type_enum = (
        type_mapping.get(entity_type.strip().lower())
        if isinstance(entity_type, str)
        else None
    )
    if not entity_type_enum:
        logger.warning(f"Unknown entity type: {entity_type}")
        return None

    entity = (
        session.query(Entity)
        .filter(Entity.canonical_name == name, Entity.type == entity_type_enum)
        .first()
    )
    if entity:
        return entity

    # For aggregate records, use "National Government" or "Kenya" entity
    if entity_type_enum == EntityType.NATIONAL:
        entity = (
            session.query(Entity)
            .filter(
                Entity.type == EntityType.NATIONAL,
            )
            .first()
        )
        if entity:
            return entity

    # For county aggregates, try generic county entity
    if entity_type_enum == EntityType.COUNTY:
        entity = (
            session.query(Entity)
            .filter(
                Entity.type == EntityType.COUNTY,
                Entity.canonical_name.in_([name.strip(), f"{name.strip()} County"]),
            )
            .first()
        )
        if entity:
            return entity

    logger.warning(
        f"Entity not found: {name} ({entity_type}). "
        f"Run bootstrap_data.py to create reference entities."
    )
    return None


def _get_or_create_source_document(
    session: Session,
    source_url: str | None,
    source_title: str | None,
    publisher: str | None = None,
    *,
    native_report_authority=None,
    exact_source=False,
    stored_source_ids=frozenset(),
) -> SourceDocument | None:
    """Get or create the source document a pending-bills payload came from.

    ``publisher`` is the payload's own declaration. It used to be hardcoded to
    the Controller of Budget, which named the wrong office for the Treasury's
    BROP.
    """
    title = source_title or "COB Pending Bills Report"
    # The default names a NEW document only. Used to overwrite, it relabelled
    # the Treasury's BROP as the Controller of Budget's on any call that did not
    # declare a publisher (review of #262; #271 fixed the same defect in
    # revenue_by_source).
    declared = publisher

    if native_report_authority is not None:
        from ...native_report_authority import NativeReportAuthority, DOMAINS, digest
        from services.response_receipts import receipt_is_sealed

        authority = native_report_authority
        if (not isinstance(authority, NativeReportAuthority)
                or not isinstance(authority.value, dict)
                or getattr(authority, '_snapshot', None) != digest(authority.value)
                or authority.value.get('domain') != 'pending_bills'
                or authority.value.get('document_url') != source_url
                or declared not in (None, DOMAINS['pending_bills'][2])
                or not receipt_is_sealed(authority.receipt)
                or authority.receipt.get('observations') != [authority.value]):
            raise ValueError('Intact native pending bills source required')
    if exact_source or native_report_authority is not None:
        # The preceding budget domain refreshes this shared PDF's display
        # title. Pending-bills native sources use the REPORT model lane; the
        # budget lane can have its own BUDGET row for these same PDF bytes.
        # Within REPORT, exact URL must be unique and retained proof must name
        # that row. Never pick among competing reports or rewrite a conflict:
        # if the report is stored more than once, only the copy that the rows
        # being replayed already name is theirs.
        stored = (session.query(SourceDocument).populate_existing()
            .options(joinedload(SourceDocument.country).load_only(Country.id, Country.iso_code))
            .join(Country).filter(Country.iso_code == 'KEN', SourceDocument.url == source_url,
                                  SourceDocument.doc_type == DocumentType.REPORT)
            .all())
        matches = stored if len(stored) < 2 else [doc for doc in stored if stored_source_ids == {doc.id}]
        if stored and not matches:
            raise ValueError('Ambiguous native pending bills source identity')
        doc = matches[0] if matches else None
        proof = native_report_authority.receipt.get('retained_pdf_validation') if native_report_authority is not None else None
        if proof is not None and (type(proof) is not dict
                or type(proof.get('source_document_id')) is not int
                or doc is None or proof['source_document_id'] != doc.id):
            raise ValueError('Exact retained PDF lineage required')
        if doc is not None:
            expected_publisher = DOMAINS['pending_bills'][2] if native_report_authority is not None else declared
            if (doc.publisher != expected_publisher
                    or doc.meta is not None and not isinstance(doc.meta, dict)):
                raise ValueError('Current native pending bills source identity required')
            return doc

    # Legacy unqualified writes retain their established title/edition behavior.
    doc = None if exact_source or native_report_authority is not None else (
        session.query(SourceDocument)
        .populate_existing()
        .options(joinedload(SourceDocument.country).load_only(Country.id, Country.iso_code))
        .filter(
            SourceDocument.title == title,
            SourceDocument.doc_type == DocumentType.REPORT,
        )
        .first()
    )
    if doc:
        if declared and doc.publisher != declared:
            doc.publisher = declared
        if source_url and doc.url != source_url:
            doc.url = source_url
        return doc

    kenya = session.query(Country).filter(Country.iso_code == "KEN").first()
    if not kenya:
        logger.warning("Kenya country record not found. Skipping source doc.")
        return None

    logger.info(f"Creating source document: {title}")
    doc = SourceDocument(
        country_id=kenya.id,
        publisher=declared or "Office of the Controller of Budget (OCOB)",
        title=title,
        doc_type=DocumentType.REPORT,
        url=source_url,
        fetch_date=datetime.now(timezone.utc),
    )
    session.add(doc)
    session.flush()
    return doc
