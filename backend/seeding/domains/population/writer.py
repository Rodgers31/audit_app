"""Publish complete, receipt-bound WDI observations without replacing census data."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Iterable

from models import Country, DocumentStatus, DocumentType, PopulationData, SourceDocument
from services.population import (
    WDI_COMPONENT_FIELDS,
    WDI_POPULATION_EXTRACTOR,
    WDI_POPULATION_KEY,
    WDI_POPULATION_TITLE,
    wdi_population_source,
)
from services.response_receipts import persist_receipt, receipt_is_sealed
from sqlalchemy import select
from sqlalchemy.engine import Connection
from sqlalchemy.orm import Session

from ...types import DomainRunContext
from .parser import PopulationRecord
from .wdi import BASIS, TOTAL_INDICATOR, UNIT, WDI_INDICATORS, _requested_years


@dataclass
class PersistenceStats:
    processed: int = 0
    created: int = 0
    updated: int = 0
    skipped: int = 0
    errors: list[str] = field(default_factory=list)
    revisions: int = 0
    new_years: int = 0


def _receipt_for(record, indicator, field):
    evidence = record.evidence.get(field, {})
    receipt = evidence.get("_response_receipt")
    value = getattr(record, field)
    if value is None or not receipt_is_sealed(receipt):
        raise ValueError("National population requires an intact source observation")
    identity = evidence.get("identity", {})
    locator = evidence.get("locator", {})
    dimensions = identity.get("dimensions", {})
    release = dimensions.get("release")
    if (
        type(value) is not int
        or not (5_000_000 if field == "total_population" else 0) <= value < 2**31
        or identity
        != {
            "measure": field,
            "entity_id": None,
            "geography": "KEN",
            "period": str(record.year),
            "unit": UNIT,
            "basis": BASIS,
            "dimensions": {"dataset": "2", "release": release},
        }
        or locator.get("indicator") != indicator
        or locator.get("country") != "KEN"
        or locator.get("date") != str(record.year)
        or evidence.get("raw_value") != str(value)
        or evidence.get("raw_unit") != UNIT
        or evidence.get("value") != str(value)
        or evidence.get("receipt", {}).get("digest") != receipt.get("digest")
        or receipt.get("status") != 200
        or receipt.get("acquisition_kind") is not None
        or receipt["byte_check"].get("status") != "matched"
        or receipt.get("storage_key") != receipt.get("digest")
        or {
            key: evidence.get(key)
            for key in (
                "identity",
                "locator",
                "raw_value",
                "raw_unit",
                "transformation",
            )
        }
        not in receipt["observations"]
    ):
        raise ValueError(
            "World Bank population record and retained observation disagree"
        )
    if (
        date.fromisoformat(release)
        > datetime.fromisoformat(receipt["acquired_at"]).date()
    ):
        raise ValueError("World Bank population release is newer than acquisition")
    first, last = _requested_years(receipt["request_url"], indicator)
    if not first <= record.year <= last or _requested_years(
        receipt["response_url"], indicator
    ) != (first, last):
        raise ValueError("World Bank population response scope differs")
    return release, evidence, receipt


def _propose(record):
    if (
        record.level != "national"
        or record.entity_name != "Kenya"
        or type(record.year) is not int
    ):
        raise ValueError("National WDI writer cannot replace a census observation")
    measurements = {
        field: _receipt_for(record, indicator, field)
        for indicator, field in WDI_INDICATORS.items()
        if getattr(record, field) is not None
    }
    if (
        "total_population" not in measurements
        or len({item[0] for item in measurements.values()}) != 1
    ):
        raise ValueError("National population records require one WDI release")
    _check_breakdown(record.total_population, {
        field: getattr(record, field) for field in WDI_COMPONENT_FIELDS if field in measurements
    })
    return measurements


def _check_breakdown(total, components):
    if (any(value > total for value in components.values())
            or (len(components) == len(WDI_COMPONENT_FIELDS) and sum(components.values()) != total)):
        raise ValueError("World Bank population breakdown does not match the source total")


def _wdi_url(indicator):
    return f"https://data.worldbank.org/indicator/{indicator}?locations=KE"


def _legacy_wdi(row):
    meta = row.meta
    return (
        isinstance(meta, dict)
        and meta.get("dataset_id") == TOTAL_INDICATOR
        and meta.get("source_url") == _wdi_url(TOTAL_INDICATOR)
        and meta.get("source") == f"World Bank Development Indicators ({row.year})"
        and meta.get("census_year") is None
        and row.source_document_id is None
    )


def _unlinked_provisional_total(row):
    return row.meta in (None, {}) and not row.publishable and all(
        value is None
        for value in (
            row.source_document_id, row.extraction_id, row.source_hash, row.source_page,
            row.page_ref, row.basis, row.quarantine_reason, row.confidence_score,
            row.male_population, row.female_population, row.urban_population,
            row.rural_population, row.population_density,
        )
    )

def _source_document(session, country_id, indicator, receipt):
    url = _wdi_url(indicator)
    doc = session.scalar(
        select(SourceDocument).where(
            SourceDocument.country_id == country_id,
            SourceDocument.url == url,
            SourceDocument.publisher == "World Bank",
            SourceDocument.meta["dataset_id"].as_string() == indicator,
        )
    )
    if doc is None:
        doc = SourceDocument(
            country_id=country_id,
            publisher="World Bank",
            title=WDI_POPULATION_TITLE,
            url=url,
            fetch_date=datetime.fromisoformat(receipt["acquired_at"]),
            doc_type=DocumentType.OTHER,
            status=DocumentStatus.AVAILABLE,
            content_type="application/json",
            http_status=200,
            meta={"dataset_id": indicator},
        )
        session.add(doc)
        session.flush()
    return doc


def _accepted_proofs(session, row, total_release):
    stored = row.meta[WDI_POPULATION_KEY]["fields"]
    proofs = {"total_population": {**stored["total_population"], "release": total_release}}
    for field in WDI_COMPONENT_FIELDS:
        if getattr(row, field) is None and field not in stored:
            continue
        source = wdi_population_source(session, row, field, refresh_identity_map=True)
        if source is None:
            raise ValueError("Stored World Bank population breakdown no longer matches its receipt")
        proofs[field] = {**stored[field], "release": source["release"]}
    return proofs


def _replacements(record, measurements, proofs):
    replacements = {}
    for field, measurement in measurements.items():
        prior = proofs.get(field)
        if prior is None or measurement[0] > prior["release"]:
            replacements[field] = measurement
        elif measurement[0] == prior["release"] and prior["value"] != getattr(record, field):
            raise ValueError("World Bank population observations disagree within one release")
    _check_breakdown(record.total_population, {
        field: getattr(record, field) if field in replacements else proofs[field]["value"]
        for field in WDI_COMPONENT_FIELDS if field in replacements or field in proofs
    })
    return replacements


def _write_record(session, country_id, row, record, replacements, proofs, change):
    for indicator, field in WDI_INDICATORS.items():
        if field not in replacements:
            continue
        release, evidence, receipt = replacements[field]
        doc = _source_document(session, country_id, indicator, receipt)
        extraction = persist_receipt(
            session, doc, receipt, extractor=WDI_POPULATION_EXTRACTOR
        )
        if (
            extraction.extracted_json["response_receipt"]["byte_check"]["status"]
            != "matched"
        ):
            raise ValueError(
                "Retained population bytes could not be checked at persistence"
            )
        proofs[field] = {
            "source_document_id": doc.id,
            "extraction_id": extraction.id,
            "digest": receipt["digest"],
            "locator": evidence["locator"],
            "release": release,
            "value": getattr(record, field),
        }
    total = proofs["total_population"]
    row.total_population = total["value"]
    for field in WDI_COMPONENT_FIELDS:
        setattr(row, field, proofs.get(field, {}).get("value"))
    row.source_document_id = total["source_document_id"]
    row.extraction_id = total["extraction_id"]
    row.source_hash = total["digest"]
    row.meta = {
        "source": f"World Bank Development Indicators ({record.year})",
        "source_url": _wdi_url(TOTAL_INDICATOR),
        "dataset_id": TOTAL_INDICATOR,
        WDI_POPULATION_KEY: {"release": total["release"], "change": change, "fields": proofs},
    }
    row.confidence = 1.0
    row.source_page = row.page_ref = row.confidence_score = row.basis = (
        row.quarantine_reason
    ) = None
    row.publishable = False
    row.rural_population = row.urban_population = row.population_density = None


def _prepare_population_transaction(session):
    bind = session.get_bind()
    # A caller may already own the connection even if this session has not used it.
    connection = bind if isinstance(bind, Connection) and bind.in_transaction() else session.connection()
    if connection.dialect.name == "postgresql":
        if connection.exec_driver_sql("SHOW transaction_isolation").scalar_one() != "read committed":
            raise ValueError("National population comparison requires PostgreSQL READ COMMITTED")
    elif connection.dialect.name == "sqlite" and not connection.connection.driver_connection.in_transaction:
        # sqlite3 can defer BEGIN past the first savepoint. Materialize the caller's
        # transaction so releasing the savepoint cannot commit the whole write.
        connection.exec_driver_sql("BEGIN")


def persist_population_records(
    session: Session, records: Iterable[PopulationRecord], context: DomainRunContext
) -> PersistenceStats:
    """Serialize the national series and publish a checked batch atomically."""
    records = list(records)
    if not records:
        return PersistenceStats()
    stats = PersistenceStats(processed=len(records))
    try:
        proposals = {record.year: (record, _propose(record)) for record in records}
        releases = {
            evidence["total_population"][0] for _, evidence in proposals.values()
        }
        if len(proposals) != len(records) or len(releases) != 1:
            raise ValueError("Conflicting national population batch")
        (release,) = releases
        _prepare_population_transaction(session)
        with session.begin_nested():
            country_id = session.scalar(
                select(Country.id).where(Country.iso_code == "KEN").with_for_update()
            )
            if country_id is None:
                raise ValueError("Kenya country identity is unavailable")
            # Take a fresh view after acquiring the series lock. Stronger PostgreSQL
            # snapshots cannot do this even when there were no prior national rows.
            existing, accepted_releases = {}, {}
            rows = session.scalars(
                select(PopulationData).where(PopulationData.entity_id.is_(None))
                .execution_options(populate_existing=True)
            ).all()
            latest_year = max(max(proposals), max((row.year for row in rows), default=0))
            latest_count = sum(row.year == latest_year for row in rows)
            for row in rows:
                source = wdi_population_source(session, row, refresh_identity_map=True)
                if (
                    isinstance(row.meta, dict)
                    and WDI_POPULATION_KEY in row.meta
                    and source is None
                ):
                    raise ValueError(
                        "Stored national population receipt no longer matches its observation"
                    )
                if source is None and not _legacy_wdi(row):
                    if (
                        row.year != latest_year or row.year not in proposals
                        or not _unlinked_provisional_total(row)
                    ):
                        continue
                    # A completely unlinked total carries no publisher claim.
                    # Confirm the singleton with the new originals only when
                    # its amount agrees; do not create a duplicate latest year.
                    if latest_count != 1 or row.total_population != proposals[row.year][0].total_population:
                        raise ValueError("Latest unlinked national population conflicts with the verified WDI batch")
                if row.year in existing:
                    raise ValueError(
                        "Conflicting stored national population identities"
                    )
                existing[row.year] = row
                if source is not None:
                    accepted_releases[row.year] = source["release"]
            active_releases = accepted_releases.values()
            if active_releases and release < max(active_releases):
                raise ValueError("World Bank population response is stale")
            for year, (record, evidence) in sorted(proposals.items()):
                row = existing.get(year)
                accepted_release = accepted_releases.get(year)
                proofs = _accepted_proofs(session, row, accepted_release) if accepted_release else {}
                replacements = _replacements(record, evidence, proofs)
                if not replacements:
                    stats.skipped += 1
                    continue
                if row is None:
                    row = PopulationData(
                        entity_id=None,
                        year=year,
                        total_population=record.total_population,
                    )
                    session.add(row)
                    change = (
                        "annual_promotion"
                        if not existing or year > max(existing)
                        else "historical_observation"
                    )
                    stats.created += 1
                    stats.new_years += change == "annual_promotion"
                else:
                    if "total_population" in replacements:
                        change = (
                            "same_year_revision"
                            if row.total_population != record.total_population
                            else "source_confirmation"
                        )
                        stats.revisions += change == "same_year_revision"
                    else:
                        change = row.meta[WDI_POPULATION_KEY]["change"]
                    stats.updated += 1
                _write_record(session, country_id, row, record, replacements, proofs, change)
                existing[year] = row
            session.flush()
    except (ValueError, TypeError, KeyError, AttributeError) as exc:
        return PersistenceStats(
            processed=len(records), skipped=len(records), errors=[str(exc)]
        )
    return stats
