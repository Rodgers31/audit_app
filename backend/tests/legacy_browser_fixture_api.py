"""Original browser suite's synthetic, loopback-only API. No provider access.

Uses production readers with a disposable SQLite database. The browser readiness
lane replays the reviewed Treasury headline receipt. Other records are synthetic.
"""
import asyncio
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
# Also isolate direct Playwright/config invocation, which otherwise merges the
# parent's environment into webServer.env.
headline_fixture_enabled = os.environ.get('BROWSER_READINESS_DEBT_HEADLINE') == '1'
_allowed = {k: os.environ[k] for k in ('PATH', 'HOME', 'TMPDIR', 'PYTHONDONTWRITEBYTECODE') if k in os.environ}
os.environ.clear(); os.environ.update(_allowed)
# Disable both independent environment-file loaders BEFORE application imports.
os.environ['PYTHON_DOTENV_DISABLED'] = '1'
import dotenv
dotenv.load_dotenv = lambda *a, **k: False
from pydantic_settings import BaseSettings
_original_init = BaseSettings.__init__
def _isolated_init(self, *args, **kwargs):
    kwargs['_env_file'] = None
    _original_init(self, *args, **kwargs)
BaseSettings.__init__ = _isolated_init
ROOT = Path(tempfile.mkdtemp(prefix='auditgava-legacy-browser-'))
os.environ.update(DATABASE_URL=f'sqlite:///{ROOT / "fixture.sqlite"}', REDIS_URL='',
                  ENVIRONMENT='test', SECRET_BACKEND='env', SECRET_KEY='synthetic-browser-secret',
                  AUTO_SEEDER_ENABLED='false', AUTO_WARMUP_ENABLED='false',
                  ENABLE_SEEDER='false', ENABLE_CACHE_WARMUP='false',
                  CACHE_GENERATION_FILE=str(ROOT / 'generation'),
                  CORS_ORIGINS='http://127.0.0.1:3141', REVALIDATE_SECRET='synthetic-browser-secret')
from dev_fixtures import block_external_http, seed_local_fixture, FIXTURE_TIMESTAMP
block_external_http()

import request_database

# Next builds several public pages concurrently against this owned SQLite DB.
request_database.POOL_SIZE = 32

import database
seed_local_fixture(database)
import main
from middleware.security import RateLimitMiddleware
from models import Audit, BudgetLine, DocumentStatus, DocumentType, Entity, EntityType, Extraction, FiscalSummary, Severity, SourceDocument
from services.county_identity import official_county_code
from services.fiscal_framework_qualification import PRECISION_KES, bind_framework_evidence
from services.fiscal_qualification import MONEY_BASES, VERSION, measure_evidence

# All parallel browser cases and the Next build share this fixture's single
# loopback peer. Keep request admission active with a budget for that workload.
rate_guard, = (entry for entry in main.app.user_middleware if entry.cls is RateLimitMiddleware)
rate_guard.kwargs.update(calls=2400, aggregate_calls=3600)


def seed_debt_headline(db):
    from services.treasury_national_debt import AS_OF, EXTRACTOR, MONTHLY, PARSER, PUBLISHER, QEBR, SCOPE

    # Replay the registered form of the two reviewed receipts in local SQLite.
    # The normal API still checks the document identities and both manifests.
    quarter = dict(as_of=AS_OF, scope=SCOPE, total_debt_kes=13_532_784_000_000,
                   domestic_debt_kes=7_784_628_000_000, external_debt_kes=5_748_155_000_000,
                   precision_kes=1_000_000, review_status='provisional', table='Table 11',
                   component_rounding_difference_kes=-1_000_000)
    month = dict(as_of=AS_OF, scope=SCOPE, total_debt_kes=13_532_780_000_000,
                 domestic_debt_kes=7_784_630_000_000, external_debt_kes=5_748_160_000_000,
                 precision_kes=10_000_000, review_status='provisional', component_rounding_difference_kes=10_000_000,
                 annex=dict(domestic_debt_kes=7_784_628_300_000, external_debt_kes=5_748_155_450_000,
                            component_total_kes=13_532_783_750_000, precision_kes=10_000, page=4),
                 corroboration={**quarter, 'source': QEBR.source()})
    for edition, observation in ((MONTHLY, month), (QEBR, quarter)):
        doc = SourceDocument(country_id=1, publisher=PUBLISHER, title=edition.title, url=edition.url,
                             fetch_date=FIXTURE_TIMESTAMP, doc_type=DocumentType.REPORT,
                             status=DocumentStatus.AVAILABLE, http_status=200, meta=edition.metadata)
        db.add(doc)
        db.flush()
        receipt = dict(request=dict(method='GET', url=edition.url), request_url=edition.url, response_url=edition.url,
                       source_kind='pdf', status=200, byte_size=edition.size, digest=edition.digest,
                       storage_key=edition.digest, byte_check=dict(status='matched', sha256=edition.digest),
                       parser_version=PARSER, observations=[observation])
        db.add(Extraction(source_document_id=doc.id, extractor=EXTRACTOR, page_number=edition.page,
                          extracted_json={'response_receipt': receipt}))


with database.SessionLocal() as db:
    if headline_fixture_enabled:
        seed_debt_headline(db)
    # The base acceptance fixture deliberately has only two counties. Add the
    # full synthetic list so pagination, deep links and back navigation execute.
    for route_id, name in main.COUNTY_MAPPING.items():
        entity = db.query(Entity).filter(Entity.canonical_name == name + ' County').one_or_none()
        if entity is None:
            # Findings link to the stored county slug. Match the published
            # Murang’a slug while the canonical name still resolves by code.
            slug = 'muranga-county' if name == "Murang'a" else name.lower().replace(' ', '-')
            entity = Entity(country_id=1, type=EntityType.COUNTY, canonical_name=name + ' County',
                            slug=slug, alt_names=[],
                            meta={'county_code': official_county_code(name), 'synthetic': True},
                            created_at=FIXTURE_TIMESTAMP)
            db.add(entity); db.flush()
        for period, allocated in ((1, 8_000_000_000), (2, 10_000_000_000)):
            row = db.query(BudgetLine).filter_by(entity_id=entity.id, period_id=period, category='Total').one_or_none()
            if row is None:
                row = BudgetLine(entity_id=entity.id, period_id=period, category='Total', line_type='total',
                                 currency='KES', source_document_id=1, page_ref='p. 1', publishable=True,
                                 provenance=[], created_at=FIXTURE_TIMESTAMP)
                db.add(row)
            row.allocated_amount = allocated; row.actual_spent = allocated * 0.6
            row.committed_amount = 1_000_000_000
        # A cited finding with a publisher-stated
        # amount exercises audit tabs and preserves amount-coverage semantics.
        db.add(Audit(entity_id=entity.id, period_id=2, source_document_id=2, page_ref='p. 2',
                     finding_text='Synthetic browser finding: Unaccounted test payment of Kshs.1,000,000.',
                     amount=1_000_000, severity=Severity.WARNING, publishable=True,
                     audit_year=2025, audit_opinion='qualified', provenance=[],
                     created_at=FIXTURE_TIMESTAMP))
    # Deliberately simple synthetic totals: service 50 / ordinary revenue 100;
    # fiscal framework spending 150 = recurrent 90 + development 40 + transfers20.
    fw = dict(basis='treasury_fiscal_framework', identified_by='approved_budget',
              total_expenditure_billion=150, recurrent_billion=90, interest_payments_billion=30,
              development_billion=40, county_transfers_billion=20, county_equitable_share_billion=20,
              contingency_billion=0, total_revenue_incl_aia_billion=120, ordinary_revenue_billion=100,
              ministerial_aia_billion=20, grants_billion=5, fiscal_deficit_incl_grants_billion=25,
              total_financing_billion=25, net_foreign_financing_billion=10, net_domestic_financing_billion=15,
              adjustment_to_cash_basis_billion=0, statistical_discrepancy_billion=0,
              tax_revenue_billion=80, non_tax_revenue_billion=20,
              source={'title': 'Synthetic browser fiscal framework', 'publisher': 'Synthetic local fixture',
                      'page': 'p. 1', 'url': 'https://www.treasury.go.ke/synthetic-browser-fixture.pdf',
                      'sha256': 'a' * 64, 'column': 'Approved'}, precision_kes=PRECISION_KES)
    for year, amount in (('FY 2024/25', 150), ('FY 2025/26', 180)):
        measures = dict(appropriated_budget=amount * 1e9, total_revenue=100e9,
                        tax_revenue=80e9, non_tax_revenue=20e9, total_borrowing=25e9,
                        debt_service_cost=50e9, development_spending=40e9,
                        recurrent_spending=90e9, county_allocation=20e9)
        framework = bind_framework_evidence(dict(fw, fiscal_year=year))
        evidence = {
            name: measure_evidence(value, year, next(iter(MONEY_BASES[name])),
                                   'Approved', PRECISION_KES, fw['source'])
            for name, value in measures.items()
        }
        db.add(FiscalSummary(fiscal_year=year, **measures, debt_service_per_shilling=50,
                            unit='KES', source_document_id=1, page_ref='p. 1', publishable=True,
                            meta={'synthetic': True, 'fiscal_framework': framework,
                                  'split_basis': 'treasury_fiscal_framework',
                                  'fiscal_measure_contract': {'version': VERSION, 'measures': evidence}},
                            created_at=FIXTURE_TIMESTAMP, updated_at=FIXTURE_TIMESTAMP))
    db.commit()
from contextlib import asynccontextmanager
@asynccontextmanager
async def _inert(app):
    yield
main.app.router.lifespan_context = _inert
main.app.router.on_startup.clear(); main.app.router.on_shutdown.clear()
assert not main.AUTO_SEEDER_ENABLED and not main._WARMUP_ENABLED
assert str(database.engine.url).startswith('sqlite:///')
@main.app.middleware('http')
async def fixture_prefetch_responses(request, call_next):
    # The broad legacy cohort supplies its own browser observations. Readiness
    # needs an actual headline from the registered source, alongside its chart fixture.
    if request.url.path == '/api/v1/debt/national' or (
        request.url.path == '/api/v1/debt/headline' and not headline_fixture_enabled
    ):
        from fastapi.responses import JSONResponse
        return JSONResponse({'status':'unavailable','reason':'synthetic_browser_prefetch_absence'}, status_code=503)
    if (request.url.path == '/api/v1/counties/047/comprehensive'
            and request.query_params.get('fiscal_year') == '2021/22'):
        # Keep the real loading frame available for the desktop rail regression.
        await asyncio.sleep(1)
    return await call_next(request)
if __name__ == '__main__':
    import uvicorn
    print('RESOLVED synthetic=true DB=disposable-SQLite external-HTTP=blocked dotenv/Pydantic-files=disabled seeder/warmup=false API=127.0.0.1:8141', flush=True)
    try:
        uvicorn.run(main.app, host='127.0.0.1', port=8141)
    finally:
        import shutil
        shutil.rmtree(ROOT)
