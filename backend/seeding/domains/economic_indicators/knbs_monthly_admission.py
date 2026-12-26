"""Admit one checked KNBS monthly CPI package under the existing inflation lock."""

from datetime import datetime, timedelta, timezone
from hashlib import md5, sha256
from types import SimpleNamespace

from sqlalchemy import select

from models import Country, DocumentStatus, DocumentType, EconomicIndicator, FigureBasis, SourceDocument
from services.figure_qualification import ObservationIdentity, qualify_rows
from services.knbs_monthly_cpi import monthly_point_matches
from services.response_receipts import persist_evidence, receipt_is_sealed, retain_sealed_response

from ...knbs_monthly_inflation import (
    DATASET, INDEX_TYPE, KNBS_PUBLISHER, MANUAL_MONTH, MEASURES, YOY_TYPE,
    KnbsMonthlyRefused, monthly_identity, monthly_locator, observation_day,
)
from .cbk_inflation import PUBLISHER as CBK_PUBLISHER
from .inflation_admission import (
    MonthlyRateRefused, accepted_monthly_authority, cbk_matches_knbs_precision, lock_monthly_rates,
    monthly_rate_candidate,
)
from .parser import parse_economic_payload


class KnbsMonthlySourceConflict(KnbsMonthlyRefused):
    """Both verified publishers disagree for a month with no selected headline."""


def _month_rows(session, month):
    last_day = observation_day(month)
    return session.scalars(select(EconomicIndicator).where(
        EconomicIndicator.entity_id.is_(None),
        EconomicIndicator.indicator_type.in_(MEASURES),
        EconomicIndicator.indicator_date >= datetime.combine(month, datetime.min.time()),
        EconomicIndicator.indicator_date < datetime.combine(last_day + timedelta(days=1), datetime.min.time()),
    ).execution_options(populate_existing=True)).all()


def _publication_source(release, acquisition):
    return {
        "url": release.pdf_url, "publisher": KNBS_PUBLISHER, "md5": release.md5,
        "doc_type": DocumentType.REPORT, "status": DocumentStatus.AVAILABLE,
        "http_status": 200, "content_type": "application/pdf",
        "meta": {"dataset": DATASET, "post_url": release.post_url, "reference_month": f"{release.month:%Y-%m}",
                 "release_date": release.release_date.isoformat(), "sha256": acquisition.get("digest"),
                 "byte_size": acquisition.get("byte_size")},
    }


def _check_payload(release):
    if release.month.day != 1 or f"{release.month:%Y-%m}" <= MANUAL_MONTH:
        raise KnbsMonthlyRefused("KNBS publication falls outside the scheduled direct intake")
    records = parse_economic_payload(list(release.records))
    by_kind = {record.indicator_type: record for record in records}
    if len(records) != len(MEASURES) or by_kind.keys() != MEASURES.keys():
        raise KnbsMonthlyRefused("KNBS monthly report must contain the three typed observations")

    acquisition = source = None
    observed_at = datetime.combine(observation_day(release.month), datetime.min.time())
    for kind, record in by_kind.items():
        unit, label = MEASURES[kind]
        meta = record.metadata
        evidence = meta.get("source_evidence")
        cell = evidence[0] if isinstance(evidence, list) and len(evidence) == 1 else None
        receipt = cell.get("_response_receipt") if isinstance(cell, dict) else None
        ref = cell.get("receipt") if isinstance(cell, dict) else None
        if (
            record.entity_name or record.entity_slug
            or record.indicator_date != observed_at.replace(tzinfo=timezone.utc)
            or record.unit != unit or record.source_url != release.pdf_url
            or meta.get("publisher") != KNBS_PUBLISHER or meta.get("source_label") != KNBS_PUBLISHER
            or meta.get("reference_month") != f"{release.month:%Y-%m}"
            or meta.get("release_date") != release.release_date.isoformat()
            or meta.get("frequency") != "monthly" or meta.get("observation_basis") != "actual"
            or meta.get("measure") != label or meta.get("knbs_monthly_edition") != DATASET
            or meta.get("base_period") != monthly_identity(kind, release.month)["dimensions"].get("base_period")
            or not receipt_is_sealed(receipt)
            or (acquisition is not None and receipt is not acquisition)
            or not isinstance(ref, dict) or ref != {"digest": receipt.get("digest")}
        ):
            raise KnbsMonthlyRefused("KNBS monthly report acquisition or measure identity conflicts")
        if acquisition is None:
            acquisition = receipt
            source = _publication_source(release, acquisition)
        probe = {**cell, "receipt": {**ref, "source_document_id": 0, "extraction_id": 0}}
        if not monthly_point_matches(kind, release.month, record.value, SimpleNamespace(id=0, **source), probe, receipt):
            raise KnbsMonthlyRefused("KNBS monthly report retained cell proof conflicts")
    if (len(release.body) != acquisition["byte_size"] or sha256(release.body).hexdigest() != acquisition["digest"]
            or md5(release.body).hexdigest() != release.md5):
        raise KnbsMonthlyRefused("Staged KNBS monthly body differs from the sealed source")
    return by_kind, acquisition, source, observed_at


def _retained_selection(rows, records, proofs, month, source):
    existing, direct_receipts = {}, set()
    for row in rows:
        kind = row.indicator_type
        if kind in existing:
            raise KnbsMonthlyRefused("Ambiguous stored monthly CPI observation")
        proof = proofs[row.id][kind]
        identity = ObservationIdentity.model_validate(monthly_identity(kind, month))
        record = records[kind]
        if (
            kind == YOY_TYPE and proof["status"] == "verified" and proof["publisher"] == CBK_PUBLISHER
            and accepted_monthly_authority(proof, identity)
            and cbk_matches_knbs_precision(row.value, record.value)
        ):
            existing[kind] = row
            continue
        if (
            row.value != record.value or proof["status"] != "verified"
            or proof["identity"] != identity.model_dump(mode="json")
            or proof["source_url"] != source["url"] or proof["digest"] != source["meta"]["sha256"]
            or proof["locator"] != monthly_locator(kind, month)
            or row.meta.get("release_date") != record.metadata["release_date"]
        ):
            raise KnbsMonthlyRefused("KNBS monthly report conflicts with an accepted observation")
        existing[kind] = row
        direct_receipts.add((proof["source_document_id"], proof["receipt_id"]))
    if direct_receipts and (len(existing) != len(records) or len(direct_receipts) != 1):
        raise KnbsMonthlyRefused("KNBS monthly report is partial or has multiple retained bindings")
    return existing, direct_receipts


def _check_competing_cbk(candidates, month, knbs_value):
    period = f"{month:%Y-%m}"
    for record in candidates:
        if (
            record.indicator_type != YOY_TYPE or record.metadata.get("publisher") != CBK_PUBLISHER
            or record.metadata.get("reference_month") != period
        ):
            continue
        try:
            identity, _ = monthly_rate_candidate(record)
        except MonthlyRateRefused:
            continue  # The ordinary writer will diagnose the unqualified CBK input.
        if identity.period == period and not cbk_matches_knbs_precision(record.value, knbs_value):
            raise KnbsMonthlySourceConflict(f"Qualified KNBS and CBK rates disagree for {period}")


def persist_knbs_monthly_release(session, release, store, *, candidates=(), dry_run=False):
    """Add the package atomically and retain any already verified comparable CBK YoY cell."""
    records, acquisition, source_fields, observed_at = _check_payload(release)
    try:
        lock_monthly_rates(session)
    except MonthlyRateRefused as exc:
        raise KnbsMonthlyRefused(str(exc)) from exc
    newer = session.scalar(select(EconomicIndicator.id).where(
        EconomicIndicator.entity_id.is_(None), EconomicIndicator.indicator_type == INDEX_TYPE,
        EconomicIndicator.meta["knbs_monthly_edition"].as_string() == DATASET,
        EconomicIndicator.indicator_date > observed_at,
    ).limit(1))
    if newer is not None:
        raise KnbsMonthlyRefused("KNBS report is older than an accepted monthly edition")
    rows = _month_rows(session, release.month)
    existing, bindings = _retained_selection(
        rows, records, qualify_rows(session, "economic_indicators", rows, refresh_identity_map=True),
        release.month, source_fields,
    )
    documents = session.scalars(select(SourceDocument).where(SourceDocument.url == release.pdf_url)
                                .execution_options(populate_existing=True).limit(2)).all()
    if bindings:
        document_id, _ = next(iter(bindings))
        if len(documents) != 1 or documents[0].id != document_id:
            raise KnbsMonthlyRefused("Ambiguous KNBS monthly report document")
        if not dry_run:
            try:
                if store.read(acquisition["digest"]) != release.body:
                    raise ValueError("Configured custody differs")
            except Exception:
                raise KnbsMonthlyRefused("Accepted KNBS monthly PDF is unavailable in configured custody") from None
        return 0
    if documents:
        raise KnbsMonthlyRefused("KNBS monthly report URL already claims another or incomplete edition")
    country_id = session.scalar(select(Country.id).where(Country.iso_code == "KEN"))
    if country_id is None:
        raise KnbsMonthlyRefused("Kenya country identity is required for KNBS monthly CPI")
    if YOY_TYPE not in existing:
        _check_competing_cbk(candidates, release.month, records[YOY_TYPE].value)

    try:
        retained = retain_sealed_response(acquisition, release.body, store)
    except Exception:
        raise KnbsMonthlyRefused("KNBS monthly PDF could not be retained in the configured custody") from None

    with session.begin_nested():
        acquired = datetime.fromisoformat(acquisition["acquired_at"]).astimezone(timezone.utc).replace(tzinfo=None)
        source = SourceDocument(country_id=country_id, title=f"KNBS CPI and Inflation, {release.month:%B %Y}",
                                fetch_date=acquired, last_verified_at=acquired, **source_fields)
        session.add(source)
        session.flush()
        # Create the one shared extraction on Figure 1's physical page first.
        for kind in (INDEX_TYPE, *sorted(set(records) - {INDEX_TYPE})):
            if kind in existing:
                continue
            record = records[kind]
            meta = dict(record.metadata)
            staged = meta["source_evidence"][0]
            evidence = persist_evidence(session, source, [{**staged, "_response_receipt": retained}])
            meta["source_evidence"] = evidence
            locator = monthly_locator(kind, release.month)
            label = "Figure 1" if kind == INDEX_TYPE else "Table 1"
            session.add(EconomicIndicator(
                indicator_type=kind, indicator_date=observed_at, basis=FigureBasis.ACTUAL,
                value=record.value, unit=record.unit, publishable=True, meta=meta,
                source_document_id=source.id, source_hash=acquisition["digest"],
                source_page=locator["page"], page_ref=f"p.{locator['page']} / {label}",
                extraction_id=evidence[0]["receipt"]["extraction_id"],
            ))
        session.flush()
        published = _month_rows(session, release.month)
        try:
            accepted, bound = _retained_selection(
                published, records, qualify_rows(session, "economic_indicators", published, refresh_identity_map=True),
                release.month, source_fields,
            )
        except KnbsMonthlyRefused:
            raise KnbsMonthlyRefused("KNBS monthly report failed retained evidence readback") from None
        if len(accepted) != len(records) or len(bound) != 1 or next(iter(bound))[0] != source.id:
            raise KnbsMonthlyRefused("KNBS monthly report did not retain all verified observations")
    return len(records) - len(existing)
