"""Apply the reviewed November 2026 publication as one native transaction."""

from datetime import datetime, timezone
from decimal import Decimal
from types import SimpleNamespace

from sqlalchemy import select

from models import Country, DocumentStatus, DocumentType, EconomicIndicator, FigureBasis, SourceDocument
from seeding.domains.economic_indicators.cbk_inflation import PUBLISHER as CBK_PUBLISHER
from seeding.domains.economic_indicators.inflation_admission import accepted_monthly_authority, lock_monthly_rates
from seeding.domains.economic_indicators.parser import parse_economic_payload
from seeding.domains.economic_indicators.writer import persist_economic_records
from seeding.knbs_november_inflation import (
    INDEX_BASE_PERIOD, INDEX_LOCATOR, INDEX_TYPE, INDEX_UNIT, KNBS_PUBLISHER,
    NOVEMBER_BYTES, NOVEMBER_SHA256, NOVEMBER_URL, OBSERVATION_DATE, PARSER_VERSION,
    REFERENCE_MONTH, RELEASE_DATE, YOY_TYPE,
)
from services.figure_qualification import ObservationIdentity, qualify_rows
from services.knbs_november_cpi import (
    NOVEMBER_DAY, NOVEMBER_LOCATORS, NOVEMBER_MD5, NOVEMBER_VALUES, november_point_matches,
)
from services.response_receipts import persist_evidence, receipt_is_sealed


class NovemberRegistrationRefused(ValueError):
    """The stored state differs from the reviewed November registration."""


def _checked_records(payload):
    records = parse_economic_payload(payload)
    by_kind = {record.indicator_type: record for record in records}
    if len(records) != len(NOVEMBER_VALUES) or by_kind.keys() != NOVEMBER_VALUES.keys():
        raise ValueError("The reviewed KNBS release requires both rates and the CPI index")
    source = SimpleNamespace(id=0, url=NOVEMBER_URL, publisher=KNBS_PUBLISHER)
    acquisition = None
    for kind, record in by_kind.items():
        meta = record.metadata
        evidence = meta.get("source_evidence")
        if (record.indicator_date != NOVEMBER_DAY.replace(tzinfo=timezone.utc)
                or record.entity_name is not None or record.entity_slug is not None
                or record.source_url != NOVEMBER_URL or meta.get("publisher") != KNBS_PUBLISHER
                or meta.get("reference_month") != REFERENCE_MONTH or meta.get("release_date") != RELEASE_DATE
                or meta.get("frequency") != "monthly" or meta.get("observation_basis") != "actual"
                or record.unit != (INDEX_UNIT if kind == INDEX_TYPE else "percent")
                or meta.get("base_period") != (INDEX_BASE_PERIOD if kind == INDEX_TYPE else None)
                or not isinstance(evidence, list) or len(evidence) != 1 or not isinstance(evidence[0], dict)):
            raise ValueError(f"KNBS November period, measure or source refused for {kind}")
        candidate = evidence[0]
        receipt = candidate.get("_response_receipt")
        ref = candidate.get("receipt")
        if (not receipt_is_sealed(receipt) or (acquisition is not None and receipt is not acquisition)
                or not isinstance(ref, dict) or ref.get("digest") != NOVEMBER_SHA256):
            raise ValueError(f"KNBS November acquisition refused for {kind}")
        # The same pure verifier also admits stored references. This temporary
        # association exercises the manifest before there are database IDs.
        preview = {**candidate, "receipt": {**ref, "extraction_id": 0, "source_document_id": 0}}
        if not november_point_matches(kind, record.value, source, preview, receipt):
            raise ValueError(f"KNBS November reviewed cell refused for {kind}")
        acquisition = receipt
    return by_kind


def _november_rows(session):
    return session.scalars(select(EconomicIndicator).where(
        EconomicIndicator.entity_id.is_(None),
        EconomicIndicator.indicator_type.in_(NOVEMBER_VALUES),
        EconomicIndicator.indicator_date >= NOVEMBER_DAY.replace(day=1),
        EconomicIndicator.indicator_date < datetime(2026, 12, 1),
    )).all()


def _checked_rows(rows, proofs):
    existing = {row.indicator_type: row for row in rows}
    if len(rows) != len(existing):
        raise NovemberRegistrationRefused("More than one stored observation exists for a KNBS November measure")
    for kind, row in existing.items():
        proof = proofs[row.id][kind]
        if (row.indicator_date != NOVEMBER_DAY or row.value != NOVEMBER_VALUES[kind]
                or proof["status"] != "verified" or proof["source_url"] != NOVEMBER_URL
                or proof["digest"] != NOVEMBER_SHA256 or proof["locator"] != NOVEMBER_LOCATORS[kind]):
            raise NovemberRegistrationRefused(f"Existing November observation conflicts with the reviewed KNBS {kind}")
    return existing


def _source_document(session, *, create):
    country = session.scalar(select(Country).where(Country.iso_code == "KEN"))
    if country is None:
        raise NovemberRegistrationRefused("Kenya country identity is required for the KNBS publication")
    identity = {"country_id": country.id, "publisher": KNBS_PUBLISHER, "md5": NOVEMBER_MD5,
                "doc_type": DocumentType.REPORT, "status": DocumentStatus.AVAILABLE,
                "http_status": 200, "content_type": "application/pdf"}
    manifest = {"sha256": NOVEMBER_SHA256, "release_date": RELEASE_DATE}
    documents = session.scalars(select(SourceDocument).where(SourceDocument.url == NOVEMBER_URL).limit(2)).all()
    if documents:
        if (len(documents) != 1 or not isinstance(documents[0].meta, dict)
                or any(getattr(documents[0], key) != value for key, value in identity.items())
                or any(documents[0].meta.get(key) != value for key, value in manifest.items())):
            raise NovemberRegistrationRefused("Existing KNBS November document conflicts with the reviewed publication")
        return country.id, documents[0]
    if not create:
        return country.id, None
    source = SourceDocument(url=NOVEMBER_URL, title="KNBS Consumer Price Indices and Inflation Rates, November 2026",
                            fetch_date=datetime.now(timezone.utc), meta=manifest, **identity)
    session.add(source)
    session.flush()
    return country.id, source


def _observation_reference(row, proof):
    return {"observation_id": row.id, "stored_date": row.indicator_date.isoformat(),
            "source_document_id": proof["source_document_id"], "receipt_id": proof["receipt_id"],
            "publisher": proof["publisher"], "url": proof["source_url"],
            "sha256": proof["digest"], "locator": proof["locator"]}


def _october_comparator(session):
    rows = session.scalars(select(EconomicIndicator).where(
        EconomicIndicator.entity_id.is_(None), EconomicIndicator.indicator_type == YOY_TYPE,
        EconomicIndicator.indicator_date >= datetime(2026, 10, 1),
        EconomicIndicator.indicator_date < datetime(2026, 11, 1),
    ).limit(2)).all()
    if len(rows) != 1:
        raise NovemberRegistrationRefused("Expected one stored October 2026 CBK comparison")
    row = rows[0]
    proof = qualify_rows(session, "economic_indicators", rows)[row.id][YOY_TYPE]
    identity = ObservationIdentity(measure=YOY_TYPE, geography="KEN", period="2026-10",
                                   unit="percent", basis="actual")
    if (row.value != Decimal("7.32") or proof["status"] != "verified" or proof["publisher"] != CBK_PUBLISHER
            or not accepted_monthly_authority(proof, identity)):
        raise NovemberRegistrationRefused("Stored October 2026 comparison is not the verified CBK 7.32% rate")
    return {"identity": identity.model_dump(mode="json"), "value": "7.32", **_observation_reference(row, proof)}


def preview_november_release(session):
    """Describe the exact approved edition, current receipt bindings and intended observations."""
    prior = _october_comparator(session)
    country_id, source = _source_document(session, create=False)
    rows = _november_rows(session)
    proofs = qualify_rows(session, "economic_indicators", rows)
    existing = _checked_rows(rows, proofs)
    stored = {kind: _observation_reference(row, proofs[row.id][kind]) for kind, row in existing.items()}
    receipt_ids = {ref["receipt_id"] for ref in stored.values()}
    if (len(receipt_ids) > 1 or None in receipt_ids
            or any(source is None or ref["source_document_id"] != source.id for ref in stored.values())):
        raise NovemberRegistrationRefused("Stored November rows do not share the reviewed publication receipt")
    if existing and existing.keys() != NOVEMBER_VALUES.keys():
        raise NovemberRegistrationRefused("November registration is partially present and requires review")

    return {
        "created_on_apply": len(NOVEMBER_VALUES) - len(existing),
        "prior_comparator": prior,
        "publication": {"country_id": country_id, "publisher": KNBS_PUBLISHER, "url": NOVEMBER_URL,
                        "source_document_id": source.id if source else None,
                        "receipt_id": next(iter(receipt_ids), None), "sha256": NOVEMBER_SHA256,
                        "byte_size": NOVEMBER_BYTES, "parser_version": PARSER_VERSION, "release_date": RELEASE_DATE},
        "observations": [{"measure": kind, "date": OBSERVATION_DATE, "basis": "actual", "frequency": "monthly",
                          "reference_month": REFERENCE_MONTH, "value": str(value), "locator": NOVEMBER_LOCATORS[kind],
                          "unit": INDEX_UNIT if kind == INDEX_TYPE else "percent",
                          "base_period": INDEX_BASE_PERIOD if kind == INDEX_TYPE else None,
                          "existing": stored.get(kind)} for kind, value in NOVEMBER_VALUES.items()],
    }


def _persist_index(session, source, record):
    meta = dict(record.metadata)
    meta["source_evidence"] = persist_evidence(session, source, meta["source_evidence"])
    evidence = meta["source_evidence"][0]
    session.add(EconomicIndicator(
        indicator_type=INDEX_TYPE, indicator_date=NOVEMBER_DAY, basis=FigureBasis.ACTUAL,
        value=record.value, unit=record.unit, publishable=True, meta=meta,
        source_document_id=source.id, source_hash=NOVEMBER_SHA256,
        source_page=INDEX_LOCATOR["page"], page_ref=f"p.{INDEX_LOCATOR['page']} / Figure 1",
        extraction_id=evidence["receipt"]["extraction_id"],
    ))


def persist_november_release(session, payload, settings, context):
    """Admit the three reviewed measures in the caller's transaction."""
    records = _checked_records(payload)
    lock_monthly_rates(session)
    existing_rows = _november_rows(session)
    existing = _checked_rows(existing_rows, qualify_rows(session, "economic_indicators", existing_rows))
    if len(existing) == len(records):
        return {"created": 0, "observation_ids": {kind: row.id for kind, row in existing.items()}}
    with session.begin_nested():
        _, source = _source_document(session, create=True)
        # Write the figure first. The shared PDF receipt keeps its first
        # extraction page, and the rate cells each keep their manifest locator.
        if INDEX_TYPE not in existing:
            _persist_index(session, source, records[INDEX_TYPE])
        rates = [record for kind, record in records.items() if kind != INDEX_TYPE and kind not in existing]
        stats = persist_economic_records(session, rates, settings, context)
        if stats.errors or stats.created != len(rates) or stats.updated:
            raise ValueError(f"KNBS November rate admission refused: {stats.errors}")
        session.flush()
        rows = _november_rows(session)
        published = _checked_rows(rows, qualify_rows(session, "economic_indicators", rows))
        if published.keys() != records.keys():
            raise ValueError("KNBS November readback did not contain all three measures")
    return {"created": len(published) - len(existing),
            "observation_ids": {kind: row.id for kind, row in published.items()}}
