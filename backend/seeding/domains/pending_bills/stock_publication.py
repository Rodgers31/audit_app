"""Admission and replacement checks for the native pending-bills stock job."""

from datetime import date, datetime
from urllib.parse import urlsplit

from services.county_identity import OFFICIAL_COUNTY_CODES, official_county_code
from services.response_receipts import receipt_is_sealed
from ...pdf_evidence import PdfCellEvidence
from ...utils import normalize_fiscal_label

_COUNTS = {"state_corporation", "mda"}


def stock_acquisition_day(receipt):
    """Read an observed acquisition date without guessing missing metadata."""
    acquired_at = receipt.get("acquired_at")
    if type(acquired_at) is str:
        try:
            return datetime.fromisoformat(acquired_at).date()
        except ValueError:
            pass
    return None


def require_stock_acquisition(records, source_url, publisher, county_table, *, county):
    """Require a coherent dated cohort independently of the amounts' size."""
    days = {record.as_at for record in records}
    if len(days) != 1 or None in days:
        raise ValueError("Pending bills require one stated stock date")
    day = date.fromisoformat(days.pop())
    fiscal_year = f"FY{day.year - 1}/{day.year % 100:02d}"
    if (day.month, day.day) != (6, 30) or any(
        normalize_fiscal_label(record.fiscal_year) != fiscal_year for record in records
    ):
        raise ValueError("Pending bills require the stated fiscal year-end stock date")

    if county:
        _require_county_coverage(records, county_table, day.isoformat())
        hosts = {"cob.go.ke", "www.cob.go.ke"}
        parser = "cob-year-end-payables-v1"
        expected_publisher = "Office of the Controller of Budget (OCOB)"
    else:
        if (len(records) != 2 or {record.category for record in records} != _COUNTS
                or any(record.entity_type != "national" for record in records)):
            raise ValueError("Treasury pending bills require both national components")
        hosts = {"treasury.go.ke", "www.treasury.go.ke", "newsite.treasury.go.ke"}
        parser = "treasury-brop-pending-v1"
        expected_publisher = "National Treasury"
    if publisher != expected_publisher:
        raise ValueError("Pending bills publisher differs from the obligation population")

    digests = set()
    for record in records:
        evidence = record.source_evidence
        if len(evidence) != 1 or not isinstance(evidence[0], PdfCellEvidence):
            raise ValueError("Pending bills require native PDF cell evidence")
        receipt = evidence[0].get("_response_receipt")
        if not receipt_is_sealed(receipt):
            raise ValueError("Pending bills require an intact PDF manifest")
        acquired_on = stock_acquisition_day(receipt)
        request = urlsplit(receipt["request_url"])
        response = urlsplit(receipt["response_url"])
        if (receipt["request_url"] != source_url or receipt["parser_version"] != parser
                or request.scheme != "https" or response.scheme != "https"
                or request.hostname not in hosts or response.hostname not in hosts
                or acquired_on is None or day > acquired_on
                or len(receipt["observations"]) != len(records)
                or not all(evidence[0]["checks"].values())):
            raise ValueError("Pending bills require matched official PDF stock evidence")
        digests.add(receipt["digest"])
    if len(digests) != 1:
        raise ValueError("Pending bills stock mixes publisher editions")
    return day.isoformat(), digests.pop()


def _require_county_coverage(records, county_table, day):
    if not isinstance(county_table, dict) or county_table.get("as_at") != day:
        raise ValueError("County pending bills require publisher coverage at the stock date")
    unreported = county_table.get("not_reported")
    withheld = county_table.get("withheld")
    if not isinstance(unreported, list) or not isinstance(withheld, dict):
        raise ValueError("County pending bills require explicit omissions")
    codes = [official_county_code(name) for name in
             [*(record.entity_name for record in records), *unreported, *withheld]]
    if len(codes) != len(OFFICIAL_COUNTY_CODES) or set(codes) != set(OFFICIAL_COUNTY_CODES):
        raise ValueError("County pending bills do not account for all 47 county identities")


def stock_entry(provenance, publication):
    """Find the declaration shared by current dicts and legacy national lists."""
    entries = provenance if isinstance(provenance, list) else [provenance]
    matches = [entry for entry in entries if isinstance(entry, dict) and entry.get("publication") == publication]
    if len(matches) > 1 or (matches and isinstance(provenance, list) and provenance[0] is not matches[0]):
        raise ValueError("Ambiguous stored pending-bills publication declaration")
    return matches[0] if matches else None


def _stock_day(entry):
    value = entry.get("as_at")
    if isinstance(value, str):
        try:
            if date.fromisoformat(value).isoformat() == value:
                return value
        except ValueError:
            pass
    return None


def require_stock_replacement(rows, records_by_lender, publication, day, digest, url, county_table):
    """Allow a forward day or an exact replay and return its existing rows."""
    dated = []
    for row in rows:
        entry = stock_entry(row.provenance, publication)
        if entry is not None and (stored_day := _stock_day(entry)) is not None:
            dated.append((row, entry, stored_day))
    if any(stored_day > day for _, _, stored_day in dated):
        raise ValueError("Stale pending-bills stock date")
    if any(entry.get("source_url") == url and stored_day != day for _, entry, stored_day in dated):
        raise ValueError("Pending-bills stock date changed at the accepted source URL")
    same_day = [(row, entry) for row, entry, stored_day in dated if stored_day == day]
    if not same_day:
        return {}
    if (len(same_day) != len(records_by_lender)
            or {row.lender for row, _ in same_day} != set(records_by_lender)):
        raise ValueError("Same-date pending-bills replacement changes the accepted coverage")
    for row, provenance in same_day:
        record = records_by_lender[row.lender]
        evidence = provenance.get("source_evidence") or []
        stored_document = row.source_document
        if (row.outstanding != record.total_pending or provenance.get("source_url") != url
                or (provenance.get("reader_notes") or []) != record.reader_notes
                or any(entry.get("receipt", {}).get("digest") != digest for entry in evidence)
                or (county_table is not None and (stored_document is None
                    or (stored_document.meta or {}).get("county_payables") != county_table))):
            raise ValueError("Same-date pending-bills replacement needs a verified publisher revision")
    return {row.lender: row for row, _ in same_day}
