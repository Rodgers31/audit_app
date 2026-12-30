"""Request pool/transaction policy; no database socket needed for these controls."""
from types import SimpleNamespace
from time import monotonic
from unittest.mock import MagicMock, Mock

import pytest
from sqlalchemy.exc import TimeoutError


def test_operating_budget_covers_actual_serving_engine_capacities():
    import importlib.util
    from pathlib import Path
    import database
    from request_database import create_audit_reader_engine, create_verification_engine
    tool = Path(__file__).resolve().parents[2] / 'scripts/verification/evaluate_social_operating_budget.py'
    spec = importlib.util.spec_from_file_location('serving_capacity_budget', tool)
    budget = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(budget)
    reader = create_audit_reader_engine('postgresql+psycopg2://inert:inert@127.0.0.1:9/owned', {})
    verification = create_verification_engine(database.request_engine.url, {})
    try:
        engines = (database.engine, database.request_engine, database.audit_engine, reader)
        assert verification.pool.size() == 1
        assert verification.pool._max_overflow == 0
        actual = sum(engine.pool.size() + engine.pool._max_overflow for engine in (*engines, verification))
        assert actual == 23
        assert 5 + 10 + budget.WEB_AUXILIARY_POOL_CEILING >= actual
    finally:
        verification.dispose()
        reader.dispose()


def test_http_dependency_uses_bounded_pool_without_premature_transaction():
    import database
    from middleware.request_resources import request_deadline
    token = request_deadline.set(monotonic() + 30)
    dependency = database.get_db()
    db = next(dependency)
    try:
        assert db.get_bind().pool.timeout() <= 2
        assert db.get_bind().pool._max_overflow == 0
        assert not db.in_transaction()
        with db.begin():
            assert db.in_transaction()
        assert database.SessionLocal.kw['bind'] is database.engine
        assert db.get_bind() is not database.engine, 'The request policy changed the shared seeding engine'
    finally:
        dependency.close()
        request_deadline.reset(token)


def invoke_policy(engine, sql, cursor):
    transaction = object()
    connection = SimpleNamespace(info={}, get_transaction=lambda: transaction)
    for callback in engine.dispatch.before_cursor_execute:
        callback(connection, cursor, sql, (), SimpleNamespace(), False)


def test_derived_request_connections_clamp_local_work_and_keep_reader_preamble(monkeypatch):
    import request_database as policy
    from middleware.request_resources import request_deadline

    monkeypatch.setattr(policy, 'monotonic', lambda: 100.0)
    engine = policy.create_request_engine('postgresql+psycopg2://fixture:fixture@127.0.0.1:1/fixture', {})
    limits_cursor = MagicMock()
    limits_cursor.__enter__.return_value = limits_cursor
    limits_cursor.fetchone.return_value = (None, None, 125, 125)
    dbapi = Mock()
    dbapi.cursor.return_value = limits_cursor
    cursor = Mock(connection=dbapi)
    try:
        invoke_policy(engine, 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY', cursor)
        dbapi.cursor.assert_not_called()
        token = request_deadline.set(100.125)
        try:
            invoke_policy(engine, 'SELECT 1', cursor)
        finally:
            request_deadline.reset(token)
        limits_cursor.execute.assert_called_once_with(policy._LIMITS_SQL, (True, True, 125, 125))
        limits_cursor.__exit__.assert_called_once_with(None, None, None)
        token = request_deadline.set(99.0)
        try:
            with pytest.raises(TimeoutError, match='Request database time budget exceeded'):
                invoke_policy(engine, 'SELECT 1', cursor)
        finally:
            request_deadline.reset(token)
        dbapi.cursor.assert_called_once_with()
        cursor.execute.assert_not_called()
    finally:
        engine.dispose()


def test_pipeline_snapshot_thread_retains_request_factory_and_deadline(monkeypatch):
    import asyncio
    import main
    import database
    from middleware.request_resources import request_deadline
    selected = []
    class Session:
        def __init__(self,label): self.label=label
        def __enter__(self): selected.append((self.label,request_deadline.get()));return self
        def __exit__(self,*args): pass
    monkeypatch.setattr(database,'SessionLocal',lambda:Session('seed_worker'))
    monkeypatch.setattr(database,'RequestSessionLocal',lambda:Session('request'))
    monkeypatch.setattr(main,'_pipeline_health_database_stats',lambda db:{
        'entities':{'counties':47},'population':{'records':1},
        'economic_indicators':{'records':1},'loans':{'records':1}})
    deadline = monotonic()+2
    async def exercise():
        token = request_deadline.set(deadline)
        try:
            await main._read_pipeline_health_snapshot(include_legacy_module=False)
        finally:
            request_deadline.reset(token)
    asyncio.run(exercise())
    assert selected == [('request',deadline)]


def test_http_admission_refuses_the_sixth_request_before_it_waits_on_the_database(tmp_path, monkeypatch):
    import asyncio
    import database
    from fastapi import Depends, FastAPI
    from httpx import ASGITransport, AsyncClient
    from middleware import security
    from request_database import create_request_engine, install_database_exception_handlers
    from sqlalchemy import text
    from sqlalchemy.orm import Session, sessionmaker

    engine = create_request_engine(f"sqlite:///{tmp_path / 'serving.sqlite'}", {})
    monkeypatch.setattr(database, 'RequestSessionLocal', sessionmaker(bind=engine))
    allowed_origin = 'https://frontend.test'
    monkeypatch.setattr(security.settings, 'CORS_ORIGINS', [allowed_origin])
    app = FastAPI()
    install_database_exception_handlers(app)
    security.install_security(app)

    async def exercise():
        ready = asyncio.Queue()
        release = asyncio.Event()
        dispatched = []

        @app.get('/read')
        async def read(db: Session = Depends(database.get_db)):
            dispatched.append(True)
            result = db.execute(text('SELECT 1')).scalar_one()
            await ready.put(result)
            await release.wait()
            return {'value': result}

        @app.get('/health/live')
        async def health():
            return {'status': 'ok'}

        async with AsyncClient(transport=ASGITransport(app=app), base_url='http://test') as client:
            requests = [asyncio.create_task(client.get('/read')) for _ in range(5)]
            try:
                assert [await asyncio.wait_for(ready.get(), 2) for _ in requests] == [1] * 5
                assert engine.pool.checkedout() == 5
                saturated = await client.get('/read', headers={'Origin': allowed_origin})
                assert saturated.status_code == 503
                assert saturated.json() == {'detail': 'REQUEST_CAPACITY_EXCEEDED'}
                assert saturated.headers['Retry-After'] == '1'
                assert saturated.headers['Access-Control-Allow-Origin'] == allowed_origin
                assert saturated.headers['Access-Control-Expose-Headers'] == 'Retry-After'
                denied = await client.get('/read', headers={'Origin': 'https://other.test'})
                assert denied.status_code == 503
                assert 'Access-Control-Allow-Origin' not in denied.headers
                assert len(dispatched) == 5
                assert (await client.get('/health/live')).json() == {'status': 'ok'}
            finally:
                release.set()
                responses = await asyncio.gather(*requests)
            assert [response.json() for response in responses] == [{'value': 1}] * 5
            assert (await client.get('/read')).json() == {'value': 1}
            assert engine.pool.checkedout() == 0

    try:
        asyncio.run(exercise())
    finally:
        engine.dispose()


def test_figure_verification_reports_a_pool_timeout_as_retryable(tmp_path, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    import request_database as policy
    from routers import data_provenance
    from sqlalchemy.orm import Session

    monkeypatch.setattr(policy, 'POOL_SIZE', 1)
    monkeypatch.setattr(policy, 'POOL_TIMEOUT', .02)
    engine = policy.create_request_engine(f"sqlite:///{tmp_path / 'evidence.sqlite'}", {})
    app = FastAPI()
    policy.install_database_exception_handlers(app)
    app.include_router(data_provenance.router)

    def session():
        with Session(engine) as db:
            yield db

    app.dependency_overrides[data_provenance.get_db] = session
    try:
        with engine.connect(), TestClient(app) as client:
            refusal = client.get('/api/v1/provenance/verify/budget_lines?record_id=1')
        assert refusal.status_code == 503
        assert refusal.headers['Retry-After'] == '1'
        assert refusal.headers['Cache-Control'] == 'no-store'
        assert refusal.json() == {'detail': 'Database request capacity unavailable'}
    finally:
        engine.dispose()
