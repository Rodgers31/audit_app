"""Committed native report readers. No source transport, parser or social writes."""
from datetime import date
from sqlalchemy import select, text, func, literal
from sqlalchemy.orm import aliased

if __package__.startswith('backend.'):
    from backend.models import Extraction, SourceDocument, IngestionJob, IngestionStatus, DocumentStatus, Country
else:
    from models import Extraction, SourceDocument, IngestionJob, IngestionStatus, DocumentStatus, Country
from .native_report_authority import VERSION, KEY, DOMAINS, digest, official_url, lock_native_domain, source_identity, validate_catalogue, validate_publication, validate_publication_contract
from .source_observations import SourceObservationUnavailable, _positive_id, _aware, _read_limits


def _job(db, ingestion_id, domain, *, scope_key=None):
    # One current snapshot after the caller's authority lock. Do not transfer
    # a prior row's admission across transactions or cache a head-job result.
    newer = literal(False)
    if domain != 'audits' or scope_key is not None:
        candidate = aliased(IngestionJob)
        conditions = [candidate.domain == domain, candidate.id > ingestion_id,
            candidate.dry_run.is_(False),
            candidate.status.in_([IngestionStatus.COMPLETED, IngestionStatus.COMPLETED_WITH_ERRORS]),
            candidate.meta['source_mode'].astext.in_(['live', 'partial'])]
        if domain == 'audits':
            conditions.append(candidate.meta['native_report_series'].has_key(scope_key))
        if domain == 'opendata':
            # A workbook-only job does not observe or supersede the survey PDF.
            conditions.append(candidate.meta.has_key('knbs_survey_report'))
        newer = select(candidate.id).where(*conditions).exists()
    row = db.execute(select(IngestionJob,
        func.timezone(func.current_setting('TimeZone'), IngestionJob.started_at),
        func.timezone(func.current_setting('TimeZone'), IngestionJob.finished_at),
        func.statement_timestamp(), newer)
        .where(IngestionJob.id == ingestion_id).execution_options(populate_existing=True)).one_or_none()
    # Validation follows any authority-lock wait. Transaction-start time can
    # predate a valid completion that became visible after acquiring the lock.
    if row is None:
        raise SourceObservationUnavailable('Exact record ingestion lineage unavailable')
    job, started, finished, now, newer = row
    if (job.domain != domain or job.dry_run is not False or job.status != IngestionStatus.COMPLETED
            or type(job.errors) is not list or job.errors or not isinstance(job.meta, dict)
            or job.meta.get('source_mode') != 'live' or started is None or finished is None
            or not started <= finished <= now):
        raise SourceObservationUnavailable('Exact record ingestion lineage unavailable')
    # Audit institutions and the KNBS survey have their own observation scopes.
    if newer:
        raise SourceObservationUnavailable('Current report authority unavailable')
    return job, started, finished


def _ids(job, domain):
    records = job.meta.get('native_report_records')
    ids = records.get(domain) if type(records) is dict else None
    if domain == 'opendata':
        survey = job.meta.get('knbs_survey_report')
        if survey is None and ids is None:
            return ()
        if (type(survey) is not dict or survey.get('status') != 'verified'
                or type(survey.get('record_id')) is not int or ids != [survey['record_id']]):
            raise SourceObservationUnavailable('Exact KNBS survey report lineage unavailable')
    if (type(ids) is not list or len(ids) > 1000 or any(type(v) is not int or not 0 < v <= 2147483647 for v in ids)
            or len(set(ids)) != len(ids)):
        raise SourceObservationUnavailable('Exact record ingestion lineage unavailable')
    if domain == 'audits':
        series = job.meta.get('native_report_series')
        if (type(series) is not dict or not series or len(series) > 1000
                or any(type(k) is not str or len(k) != 32
                    or any(c not in '0123456789abcdef' for c in k)
                    or type(v) is not int or v not in ids for k,v in series.items())
                or len(set(series.values())) != len(series)):
            raise SourceObservationUnavailable('Exact record ingestion lineage unavailable')
        return tuple(sorted(series.values()))
    return tuple(ids)


def current_native_report(db, record_id, ingestion_id, *, domain, lock=False):
    """Revalidate exact source/receipt/job, locking inputs for a draft mutation.

    Source writers take the same document lock before replacing authority. At
    READ COMMITTED, refresh after the lock wait observes a completed replacement.
    This port needs ingestion/admin source access; no worker grant is introduced.
    """
    _positive_id(record_id)
    _positive_id(ingestion_id)
    if domain not in DOMAINS:
        raise SourceObservationUnavailable('Current report authority unavailable')
    if lock and db.scalar(text('SHOW transaction_isolation')) != 'read committed':
        raise SourceObservationUnavailable('Current report authority unavailable')
    if lock:
        lock_native_domain(db, domain)
    ext = db.get(Extraction, record_id, populate_existing=True)
    if ext is None or ext.extractor != VERSION:
        raise SourceObservationUnavailable('Stored publisher date receipt required')
    source_query = select(SourceDocument).where(SourceDocument.id == ext.source_document_id)
    if lock:
        source_query = source_query.with_for_update()
    source = db.execute(source_query.execution_options(populate_existing=True)).scalar_one_or_none()
    job, started, finished = _job(db, ingestion_id, domain)
    if record_id not in _ids(job, domain):
        raise SourceObservationUnavailable('Exact record ingestion lineage unavailable')
    meta = source.meta if source and type(source.meta) is dict else {}
    active = meta.get(KEY)
    binding = active.get(domain) if type(active) is dict else None
    if (type(binding) is not dict or type(binding.get('extraction_id')) is not int
            or binding['extraction_id'] != record_id or type(binding.get('ingestion_id')) is not int
            or binding['ingestion_id'] != ingestion_id or type(binding.get('country_id')) is not int
            or binding['country_id'] != source.country_id
            or binding.get('source_identity') != source_identity(source) or source.publisher != DOMAINS[domain][2]
            or source.status != DocumentStatus.AVAILABLE or not official_url(source.url, domain)):
        raise SourceObservationUnavailable('Current report authority unavailable')
    country = db.get(Country, source.country_id, populate_existing=True)
    if country is None or country.iso_code != "KEN":
        raise SourceObservationUnavailable("Current report authority unavailable")
    raw = ext.extracted_json
    receipt = raw.get('response_receipt') if type(raw) is dict else None
    observations = receipt.get('observations') if type(receipt) is dict else None
    value = observations[0] if type(observations) is list and len(observations) == 1 else None
    if (type(value) is not dict or value.get('domain') != domain or value.get('document_url') != source.url
            or receipt.get('parser_version') != VERSION or type(receipt.get('status')) is not int or receipt['status'] != 200
            or receipt.get('request', {}).get('method') != 'GET' or receipt.get('request_url') != source.url
            or not official_url(receipt.get('response_url'), domain)
            or receipt.get('digest') != value.get('document_checksum')
            or receipt.get('storage_key') != receipt.get('digest')
            or receipt.get('byte_check', {}).get('status') != 'matched'
            or receipt.get('byte_check', {}).get('sha256') != receipt.get('digest')
            or type(receipt.get('byte_size')) is not int or not 0 < receipt['byte_size'] <= 64*1024*1024
            or binding.get('authority_hash') != digest(dict(receipt=receipt, value=value, country_id=source.country_id,
                                                         publisher=source.publisher, ingestion_id=job.id, source_identity=source_identity(source)))):
        raise SourceObservationUnavailable('Stored publisher date receipt required')
    if domain == 'audits':
        if job.meta['native_report_series'].get(value.get('scope_key')) != record_id:
            raise SourceObservationUnavailable('Current report authority unavailable')
        _job(db, ingestion_id, domain, scope_key=value.get('scope_key'))
    try:
        validate_publication_contract(value)
        if domain == 'opendata':
            from .domains.opendata.survey_report import TITLE
            if (source.title != TITLE or source.md5 != value['document_md5']
                    or source.content_type != 'application/pdf' or source.http_status != 200):
                raise ValueError('Exact KNBS survey document identity required')
        if not (domain == 'audits' and value.get('evidence_kind') == 'publisher_catalogue'):
            validate_publication(value, receipt, started=started, finished=finished)
        validate_catalogue(value, receipt, started=started, finished=finished)
        catalogue = value.get('evidence_kind') == 'publisher_catalogue'
        published = date.fromisoformat(value['catalogued_on'] if catalogue else value['published_on'])
        acquired = _aware(receipt['acquired_at'])
        verified = _aware(receipt['byte_check']['checked_at'])
        if 'retained_pdf_validation' in receipt:
            from .retained_report_receipts import validate_retained_pdf
            current_check = validate_retained_pdf(db, source, receipt, job, started=started, finished=finished)
            if not acquired <= verified <= current_check:
                raise ValueError('Original retained chronology differs')
            verified = current_check
        elif not started <= acquired <= verified <= finished:
            raise ValueError('Current acquisition chronology differs')
        if not published <= acquired.date():
            raise ValueError
        from importlib import import_module
        contracts = import_module('backend.social.generation.contracts' if __package__.startswith('backend.') else 'social.generation.contracts')
        report = dict(native_domain=domain, scope_key=value['scope_key'], entity_id=source.country_id,
            source_record_id=ext.id, authority_fingerprint=binding['authority_hash'], entity=value['entity'],
            period=value['period'], period_start=value['period_start'], period_end=value['period_end'],
            source_document_id=source.id, document_url=source.url, document_checksum=value['document_checksum'],
            publisher=source.publisher, published_on=value['published_on'], retrieved_at=acquired.isoformat(),
            verified_at=verified.isoformat(), canonical_url='https://www.auditgava.com'+DOMAINS[domain][3],
            locator=value['locator'], publication_extraction_id=ext.id, qualification_extraction_id=ext.id)
        if catalogue:
            report.update(evidence_kind=value['evidence_kind'], catalogued_on=value['catalogued_on'], catalogue_url=value['catalogue_url'])
            if domain == 'audits':
                report['institution'] = value['catalogue_authority']['institution']
        model = (contracts.OagCataloguedReportEvidence if catalogue and domain == 'audits' else
                 contracts.CataloguedNativeReportEvidence if catalogue else contracts.NativeReportEvidence)
        model.model_validate(report)
    except (ValueError, TypeError, KeyError):
        raise SourceObservationUnavailable('Exact report period and publication locator required') from None
    return dict(schema_version=1, source_type=DOMAINS[domain][0],
        source_key=f'{DOMAINS[domain][0]}:native:{domain}:{source.country_id}:{value["scope_key"]}',
        evidence_version=job.id, ingestion_id=str(job.id), category='dataset_availability',
        title=source.title if domain == 'opendata' else f'{source.publisher} report availability',
        committed=True, fixture=False,
        quarantined=False, publishable=True, correction_pending=False, facts=[], report=report)


def _session(factory):
    db = factory()
    if db.new or db.dirty or db.deleted or db.identity_map or db.in_transaction():
        raise SourceObservationUnavailable('Fresh committed-reader session required')
    if db.get_bind().dialect.name != 'postgresql':
        db.close()
        raise SourceObservationUnavailable('PostgreSQL committed snapshot required')
    return db


def read_native_report_record_ids(factory, *, ingestion_id, domain):
    _positive_id(ingestion_id)
    with _session(factory) as db:
        db.execute(text('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY'))
        _read_limits(db)
        job, _, _ = _job(db, ingestion_id, domain)
        return _ids(job, domain)


def read_native_report_observation(factory, *, record_id, ingestion_id, domain):
    _positive_id(record_id)
    _positive_id(ingestion_id)
    with _session(factory) as db:
        db.execute(text('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY'))
        _read_limits(db)
        return current_native_report(db, record_id, ingestion_id, domain=domain)
