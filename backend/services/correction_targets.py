"""Resolve the exact page and finding cited by private corrections intake."""

import re
from urllib.parse import parse_qsl, urlencode, urlsplit

from models import Audit, BudgetLine, DebtTimeline, EconomicIndicator, FiscalPeriod, GDPData, Loan, PovertyIndex, RevenueBySource
from seeding.source_observations import SourceObservationUnavailable
from services.audit_derived import derive_unaccounted_cases
from services.public_report_view import ReportViewUnavailable, public_report_view
from services.publication_gate import publishable_audit_criterion

_STATIC_PAGES = frozenset({
    "/", "/about", "/audits", "/accountability/unaccounted-funds", "/budget",
    "/debt", "/counties", "/counties/compare", "/sources", "/transparency",
    "/learn", "/learn/glossary", "/learn/government", "/learn/quiz", "/learn/videos", "/learn/why-it-matters",
})
_COUNTY = re.compile(r"/counties/([a-z0-9]+(?:-[a-z0-9]+)*)")
_FIGURE = re.compile(r"/sources/figures/([a-z_]+)/([1-9][0-9]{0,9})")
_REPORT = re.compile(r"/reports/([a-z_]+)/([1-9][0-9]{0,9})")
_COUNTY_TABS = frozenset({"money", "budget", "audit", "accountability"})
_FIGURE_MODELS = {
    "budget_lines": BudgetLine, "loans": Loan, "gdp_data": GDPData,
    "economic_indicators": EconomicIndicator, "poverty_indices": PovertyIndex,
    "debt_timeline": DebtTimeline, "revenue_by_source": RevenueBySource,
}


def _identifier(value: str | None) -> int | None:
    if value is None or not re.fullmatch(r"[1-9][0-9]{0,9}", value):
        return None
    number = int(value)
    return number if number <= 2_147_483_647 else None


def _public_audit(db, finding_id: int):
    if not 0 < finding_id <= 2_147_483_647:
        return None
    return db.query(Audit).filter(Audit.id == finding_id, publishable_audit_criterion()).one_or_none()


def _county_exists(db, county_id, params, finding_id):
    # Use the county reader's handling of legacy links and display grades.
    # Resolve at request time after the main app has registered the router.
    from main import _audit_is_display_grade, _resolve_county_entity
    from services.county_identity import official_county_code

    if county_id.isdigit() and len(county_id) > 10:
        return False
    if params.keys() - {"tab", "fy"}:
        return False
    tab, year = params.get("tab"), params.get("fy")
    if (tab is not None and tab not in _COUNTY_TABS) or (
        year is not None and not re.fullmatch(r"(?:FY)?[0-9]{4}/[0-9]{2}", year)
    ):
        return False
    county = _resolve_county_entity(db, county_id)
    if county is None or official_county_code(county.canonical_name) is None:
        return False
    if finding_id is None:
        return True
    finding = _public_audit(db, finding_id)
    return bool(finding and finding.entity_id == county.id and _audit_is_display_grade(finding)
                and (tab == "audit" or (tab == "accountability" and
                     derive_unaccounted_cases(db, finding_id=finding_id)["cases"])))


def _figure_exists(db, table, record_id):
    model = _FIGURE_MODELS.get(table)
    if record_id is None or model is None:
        return False
    # The evidence page also serves intentionally unverified observations.
    # Require the exact retrievable row, rather than requiring a good verdict.
    query = db.query(model.id).filter(model.id == record_id)
    if model is BudgetLine:
        query = query.join(FiscalPeriod, BudgetLine.period_id == FiscalPeriod.id)
    return query.one_or_none() is not None


def _report_exists(db, domain, document_id, params):
    if document_id is None or params.keys() - {"view", "entity", "record", "snapshot"}:
        return False
    entity, record = _identifier(params.get("entity")), _identifier(params.get("record"))
    if ("entity" in params and entity is None) or ("record" in params and record is None):
        return False
    try:
        public_report_view(db, domain=domain, document_id=document_id, view=params.get("view"),
                           snapshot=params.get("snapshot"), entity=entity, record=record)
    except SourceObservationUnavailable as failure:
        if failure.operational:
            raise
        return False
    except (ReportViewUnavailable, ValueError, TypeError, KeyError):
        return False
    return True


def resolve_correction_target(db, page: str, finding_id: int | None) -> bool:
    url = urlsplit(page)
    try:
        fields = parse_qsl(url.query, keep_blank_values=True, max_num_fields=8)
    except ValueError:
        return False
    params = dict(fields)
    if len(params) != len(fields) or (url.query and urlencode(params) != url.query):
        return False
    path = url.path
    if page != (path + "?" + url.query if url.query else path):
        return False
    if path in _STATIC_PAGES:
        if params:
            return False
        if finding_id is None:
            return True
        if path == "/audits":
            return _public_audit(db, finding_id) is not None
        if path == "/accountability/unaccounted-funds" and 0 < finding_id <= 2_147_483_647:
            return bool(derive_unaccounted_cases(db, finding_id=finding_id)["cases"])
        return False
    if match := _COUNTY.fullmatch(path):
        return _county_exists(db, match[1], params, finding_id)
    if finding_id is None:
        if (match := _FIGURE.fullmatch(path)) and not params:
            return _figure_exists(db, match[1], _identifier(match[2]))
        if match := _REPORT.fullmatch(path):
            return _report_exists(db, match[1], _identifier(match[2]), params)
    return False
