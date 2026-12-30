"""Bind the two national annual CPI series to retained WDI editions and cells."""

from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
from hashlib import sha256
import re
from types import SimpleNamespace
from urllib.parse import urlsplit

from models import Extraction
from services.figure_qualification import ObservationIdentity, evaluate_qualification
from services.response_receipts import receipt_is_sealed

from ...observations import worldbank_payload
from .fetcher import _WB_BASE, _WB_INDICATORS, _WB_PUBLISHER, _WB_SOURCE_LABEL


WDI_CPI_SERIES = {
    'inflation_rate': ('FP.CPI.TOTL.ZG', 'percent', 'Inflation, consumer prices (annual %)'),
    'cpi_index': ('FP.CPI.TOTL', 'index_2010_100', 'Consumer price index (2010 = 100)'),
}


class AnnualWdiRefused(ValueError):
    """A WDI annual observation cannot safely become the accepted one."""


def _cell_evidence(evidence):
    if not isinstance(evidence, list) or len(evidence) != 1 or not isinstance(evidence[0], dict):
        raise AnnualWdiRefused('one WDI publisher cell is required')
    return evidence[0]


def _publisher_edition(receipt, endpoint, store, cache):
    digest = receipt.get('digest')
    request_url = receipt.get('request_url')
    checked = receipt.get('byte_check')
    if (not isinstance(digest, str) or re.fullmatch(r'[0-9a-f]{64}', digest) is None
            or receipt.get('storage_key') != digest or receipt.get('status') != 200
            or receipt.get('parser_version') != 'worldbank-observation-v1' or receipt.get('source_kind') != 'api'
            or receipt.get('storage_scope') != getattr(store, 'storage_scope', None)
            or str(receipt.get('content_type') or '').partition(';')[0].strip().lower() != 'application/json'
            or not isinstance(request_url, str) or request_url.partition('?')[0] != endpoint
            or urlsplit(request_url).fragment or receipt.get('response_url') != request_url
            or receipt.get('request') != {'method': 'GET', 'url': request_url} or not isinstance(checked, dict)
            or checked.get('status') != 'matched' or checked.get('sha256') != digest
            or type(receipt.get('byte_size')) is not int or not 0 < receipt['byte_size'] <= 1024 * 1024):
        raise AnnualWdiRefused('exact retained WDI HTTP response is required')
    try:
        acquired = datetime.fromisoformat(receipt['acquired_at'])
        if digest not in cache:
            body = store.read(digest)
            if len(body) != receipt['byte_size'] or sha256(body).hexdigest() != digest:
                raise ValueError('retained digest or length differs')
            meta, rows = worldbank_payload(body)
            vintage = date.fromisoformat(meta['lastupdated'])
            if meta['lastupdated'] != vintage.isoformat() or meta.get('sourceid') not in ('2', 2):
                raise ValueError('wrong WDI source or edition format')
            cache[digest] = vintage, rows, len(body)
        vintage, rows, size = cache[digest]
        if acquired.utcoffset() is None or vintage > acquired.astimezone(timezone.utc).date() or size != receipt['byte_size']:
            raise ValueError('invalid WDI acquisition chronology or size')
    except Exception:
        raise AnnualWdiRefused('WDI publisher edition cannot be verified from retained bytes') from None
    return vintage, rows


def _observation(receipt, cell, identity, store, cache):
    code, _, label = WDI_CPI_SERIES[identity.measure]
    vintage, rows = _publisher_edition(receipt, f'{_WB_BASE}/{code}', store, cache)
    locator = cell.get('locator')
    if not isinstance(locator, dict):
        raise AnnualWdiRefused('WDI year and JSON cell locator are required')
    path = re.fullmatch(r'\$\[1\]\[(\d{1,4})\]\.value', str(locator.get('json_path') or ''))
    index = int(path[1]) if path else len(rows)
    try:
        matches = [i for i, row in enumerate(rows) if row.get('date') == identity.period]
        row = rows[index]
        raw = row['value']
        if (matches != [index] or locator != {'json_path': f'$[1][{index}].value', 'indicator': code,
                                               'country': 'KEN', 'date': identity.period}
                or row['countryiso3code'] != 'KEN' or row.get('country', {}).get('id') not in (None, 'KE')
                or row['indicator'] != {'id': code, 'value': label}
                or row.get('unit') not in (None, '', identity.unit, '%' if identity.unit == 'percent' else None)
                or type(raw) not in (Decimal, int) or Decimal(cell['raw_value']) != Decimal(raw)
                or cell.get('transformation') != {'operation': 'identity', 'factor': '1', 'rounding': 1,
                                                   'rounding_mode': 'ROUND_HALF_EVEN'}
                or vintage < date(int(identity.period), 12, 31)):
            raise ValueError('wrong annual observation')
    except (AttributeError, IndexError, KeyError, TypeError, ValueError, InvalidOperation):
        raise AnnualWdiRefused('retained WDI cell differs in period, measure, base or value') from None
    return vintage, Decimal(raw)


def annual_wdi_candidate(session, record, existing, proof, cache):
    code, unit, _ = WDI_CPI_SERIES[record.indicator_type]
    endpoint = f'{_WB_BASE}/{code}'
    period_end = record.indicator_date
    if period_end.tzinfo is not None:
        period_end = period_end.astimezone(timezone.utc).replace(tzinfo=None)
    metadata = record.metadata
    if (record.entity_slug or record.entity_name or record.unit != unit or record.source_url != endpoint
            or period_end != datetime(period_end.year, 12, 31) or metadata.get('frequency') != 'annual'
            or metadata.get('publisher') != _WB_PUBLISHER or metadata.get('observation_basis') != 'actual'
            or metadata.get('source_label') != _WB_SOURCE_LABEL
            or metadata.get('measure') != _WB_INDICATORS[code]['measure']
            or metadata.get('base_period') not in ((None, '2010') if record.indicator_type == 'cpi_index' else (None,))):
        raise AnnualWdiRefused('expected the exact national WDI annual measure and base on December 31 UTC')
    identity = ObservationIdentity(measure=record.indicator_type, geography='KEN', period=str(period_end.year),
                                   unit=unit, basis='actual')
    cell = _cell_evidence(metadata.get('source_evidence'))
    receipt, reference = cell.get('_response_receipt'), cell.get('receipt')
    if not receipt_is_sealed(receipt) or reference != {'digest': receipt.get('digest')}:
        raise AnnualWdiRefused('sealed WDI acquisition and exact cell digest are required')
    preview = {**cell, 'receipt': {**reference, 'extraction_id': 0}}
    source = SimpleNamespace(url=endpoint, publisher=_WB_PUBLISHER)
    if evaluate_qualification(identity, record.value, source=source, evidence=preview, receipt=receipt).status != 'verified':
        raise AnnualWdiRefused('WDI candidate value or identity failed qualification')
    current_vintage, current_raw = _observation(receipt, cell, identity, receipt._store, cache)
    if existing is None:
        return identity, period_end

    if (proof.get('status') != 'verified' or proof.get('publisher') != _WB_PUBLISHER
            or proof.get('source_url') != endpoint or proof.get('identity') != identity.model_dump(mode='json')
            or proof.get('source_document_id') != existing.source_document_id or proof.get('receipt_id') is None
            or not isinstance(existing.meta, dict) or existing.meta.get('frequency') != 'annual'
            or existing.meta.get('base_period') not in ((None, '2010') if record.indicator_type == 'cpi_index' else (None,))):
        raise AnnualWdiRefused('stored annual observation needs source review before replacement')
    extraction = session.get(Extraction, proof['receipt_id'], populate_existing=True)
    if extraction is None or extraction.source_document_id != existing.source_document_id:
        raise AnnualWdiRefused('stored annual receipt is not bound to the prior source')
    previous = extraction.extracted_json.get('response_receipt') if isinstance(extraction.extracted_json, dict) else None
    if not isinstance(previous, dict) or previous.get('digest') != proof.get('digest'):
        raise AnnualWdiRefused('stored annual receipt differs from its qualification')
    old_cell = _cell_evidence(existing.meta.get('source_evidence'))
    previous_vintage, previous_raw = _observation(previous, old_cell, identity, receipt._store, cache)
    if current_vintage <= previous_vintage:
        if current_raw != previous_raw:
            raise AnnualWdiRefused('different WDI cell requires a strictly newer publisher edition')
        return None
    return identity, period_end
