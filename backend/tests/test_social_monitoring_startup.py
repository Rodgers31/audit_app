"""Real main.app startup and SDK captures in secret-free isolated processes."""
import json
import os
from pathlib import Path
import subprocess
import sys

import pytest


ROUTE_INVENTORY = r'''
def social_route_inventory(routes):
    from fastapi import routing
    # Older supported FastAPI versions flatten included routers; current
    # versions expose effective prefixed contexts through the public iterator.
    contexts = getattr(routing, 'iter_route_contexts', iter)(routes)
    return [(method, route.path) for route in contexts
            for method in (getattr(route, 'methods', None) or ())
            if '/social' in (getattr(route, 'path', None) or '')]
'''

SCRIPT = ROUTE_INVENTORY + r'''
import json, socket, sys
import os
socket.socket.connect = lambda *a, **kw: (_ for _ in ()).throw(AssertionError('External network forbidden'))
import sentry_sdk
from sentry_sdk.transport import Transport
sent = []; calls = []; startup_error = None
economic_events = []; economic_logs = []
wire_has_marker = False
class MemoryTransport(Transport):
    def capture_envelope(self, envelope):
        global wire_has_marker
        wire_has_marker |= b'INERT-549-PRIVATE-MARKER' in envelope.serialize()
        for item in envelope.items:
            if item.type in ('event', 'transaction'):
                sent.append((item.type, item.payload.json))
            else:
                sent.append((item.type, {}))
original_init = sentry_sdk.init
def memory_init(**options):
    calls.append(options)
    options['transport'] = MemoryTransport
    return original_init(**options)
sentry_sdk.init = memory_init
try:
    import main
except Exception as exc:
    startup_error = str(exc)
if startup_error is None:
    if os.environ.get('CI_DUPLICATE_SOCIAL_ROUTER') == 'true':
        from social.api import router
        main.app.include_router(router)
    from fastapi.testclient import TestClient
    from social.api import service, require_admin
    from supabase_auth import AdminUser
    class Fixture:
        def status(self):
            return dict(publishing_enabled=False, controls_version=1,
                worker=dict(state='unavailable', heartbeat_at=None, last_scan_at=None),
                queue_counts={}, adapters_available=[], media_upload_available=False,
                generation_enabled=False, auto_approve_enabled=False,
                auto_schedule_enabled=False, auto_publish_enabled=False)
        def posts(self, *args):
            raise RuntimeError('INERT-549-PRIVATE-MARKER')
    main.app.dependency_overrides[service] = lambda: Fixture()
    main.app.dependency_overrides[require_admin] = lambda: AdminUser(
        id='00000000-0000-4000-8000-000000000001', email=None, roles=['admin'])
    # Exercise actual middleware/router without unrelated seeding/schedulers.
    client = TestClient(main.app, raise_server_exceptions=False)
    @main.app.post('/_runtime-fixture/error')
    async def automatic_error(request: __import__('fastapi').Request):
        body = await request.body()
        assert b'INERT-549-PRIVATE-MARKER' in body
        raise RuntimeError('INERT-549-PRIVATE-MARKER')
    responses = [client.get('/api/v1/admin/social/system/status', params={'code':'INERT-549-PRIVATE-MARKER'}),
                 client.get('/api/v1/admin/social/posts', params={'access_token':'INERT-549-PRIVATE-MARKER'})]
    main.app.dependency_overrides.clear()
    responses.append(client.get('/api/v1/admin/social/accounts'))
    assert [r.status_code for r in responses] == [200,500,401]
    assert all(r.headers['cache-control'] == 'private, no-store' for r in responses)
    routes = social_route_inventory(main.app.routes)
    assert len(routes) == len(set(routes)) == 107, 'Social route inventory must contain 107 unique registrations'
    assert not hasattr(main.app.state, 'social_privacy_registration')
    assert main.app.state.social_privacy_deletion_ledger is None
    assert client.post('/_runtime-fixture/error', data={'signed_request':'INERT-549-PRIVATE-MARKER'}).status_code == 500
    if os.environ.get('CI_SENTRY_ROLLOUT') == 'true':
        from sqlalchemy import create_engine
        from sqlalchemy.orm import Session
        # Missing tables in this actual SQLite connection trigger each handled
        # database fallback. Neither route should expose the original failure.
        engine = create_engine('sqlite://')
        def local_database():
            yield Session(engine)
        main.get_db = local_database
        client.headers.update({
            'sentry-trace': 'a' * 32 + '-' + 'b' * 16 + '-1',
            'baggage': 'sentry-transaction=INERT-549-PRIVATE-MARKER',
        })
        for resource in ('debt-mix', 'fiscal-outturns'):
            assert client.get('/api/v1/dashboards/national/' + resource).status_code == 200
        # Attachments bypass event serialization unless explicitly removed.
        with sentry_sdk.new_scope() as scope:
            scope.add_attachment(bytes=b'INERT-549-PRIVATE-MARKER', filename='fixture.txt')
            sentry_sdk.capture_event({'level':'error', 'message':'fixture',
                'release':'INERT-549-PRIVATE-MARKER', 'environment':'INERT-549-PRIVATE-MARKER',
                'tags':{'failure_code':'INERT-549-PRIVATE-MARKER'}})
    if os.environ.get('CI_SENTRY_ECONOMIC_FAILURES') == 'true':
        import logging
        from contextlib import nullcontext
        from sqlalchemy import create_engine
        from sqlalchemy.exc import OperationalError, ProgrammingError
        from sqlalchemy.exc import TimeoutError as DatabaseTimeoutError
        from sqlalchemy.orm import Session
        from sqlalchemy.pool import QueuePool
        from routers import economic
        marker = 'INERT-549-PRIVATE-MARKER'
        class FixtureLog(logging.Handler):
            def emit(self, record):
                economic_logs.append([record.levelname, record.getMessage()])
        logging.getLogger('auditgava.economic_indicator_failure').addHandler(FixtureLog())
        engine = create_engine('sqlite://', poolclass=QueuePool, pool_size=1,
                               max_overflow=0, pool_timeout=0.01)
        def economic_db():
            with Session(engine) as session:
                yield session
        main.app.dependency_overrides[economic.get_db] = economic_db
        wrapped_timeout = OperationalError(marker, {'private': marker}, RuntimeError(marker))
        wrapped_timeout.__cause__ = DatabaseTimeoutError(marker)
        check_pool = object()
        outcomes = iter([
            OperationalError(marker, {'private': marker}, RuntimeError(marker)),
            ProgrammingError(marker, {'private': marker}, RuntimeError(marker)),
            check_pool,
            wrapped_timeout,
            RuntimeError(marker),
            None,
        ])
        def economic_result(query, db, limit):
            outcome = next(outcomes)
            if outcome is check_pool:
                db.connection()
                raise AssertionError('Fixture unexpectedly acquired the held pool slot')
            if outcome is not None:
                raise outcome
            return [], {}
        economic.economic_publication_rows = economic_result
        for case, status in enumerate((503, 500, 503, 503, 500, 200)):
            initial = len(sent)
            with engine.connect() if case == 2 else nullcontext():
                response = client.get('/api/v1/economic/indicators', params={'indicator_type': marker},
                                      headers={'X-Fixture-Private': marker})
            assert response.status_code == status
            if case == 0:
                assert response.json() == {'detail': 'Database unavailable'}
            elif case == 1:
                assert response.json() == {'detail': 'Database query failed'}
            elif case in (2, 3):
                assert response.json() == {'detail': 'Database request capacity unavailable'}
                assert response.headers['Retry-After'] == '1'
                assert response.headers['Cache-Control'] == 'no-store'
            economic_events.append([event for kind, event in sent[initial:] if kind == 'event'])
        @main.app.get('/_runtime-fixture/pool-timeout')
        async def unrelated_timeout():
            raise DatabaseTimeoutError(marker)
        initial = len(sent)
        response = client.get('/_runtime-fixture/pool-timeout')
        assert response.status_code == 503 and response.headers['Retry-After'] == '1'
        economic_events.append([event for kind, event in sent[initial:] if kind == 'event'])
        initial = len(sent)
        sentry_sdk.capture_event({'level': 'error', 'message': marker, 'transaction': marker,
            'tags': {'failure_code': 'economic_indicators_query_failed', 'unknown': marker},
            'fingerprint': [marker]})
        economic_events.append([event for kind, event in sent[initial:] if kind == 'event'])
sentry_sdk.flush()
transactions = [e for kind,e in sent if kind == 'transaction']
events = [e for kind,e in sent if kind == 'event']
print(json.dumps(dict(init_calls=len(calls), startup_error=startup_error,
    events=len(events), transactions=len(transactions),
    status_codes=[e.get('contexts',{}).get('response',{}).get('status_code') for e in transactions],
    marker_present=wire_has_marker,
    item_types=[kind for kind,_ in sent],
    environments=[e.get('environment') for e in events],
    releases=[e.get('release') for e in events],
    handled=[e['exception']['values'][-1].get('mechanism',{}).get('handled')
             for e in events if 'exception' in e],
    fallbacks=[(e['tags']['failure_code'], e.get('transaction'),
                e['exception']['values'][-1]['type']) for e in events if 'failure_code' in e.get('tags',{})],
    profiles=sum(kind=='profile' for kind,_ in sent),
    economic_events=economic_events, economic_logs=economic_logs,
    private_options_disabled=all(o['include_local_variables'] is False and o['include_source_context'] is False
        and o['profiles_sample_rate']==0 and o['max_request_body_size']=='never' for o in calls))))
'''


def capture(**values):
    backend = Path(__file__).resolve().parents[1]
    env = {'PATH': os.defpath, 'PYTHONPATH': str(backend), 'PYTHON_DOTENV_DISABLED': '1',
           'DATABASE_URL': 'postgresql+psycopg2://test:test@127.0.0.1:55474/unused',
           'SECRET_BACKEND':'env', 'ENVIRONMENT':'test', 'AUTO_SEEDER_ENABLED':'false',
           'AUTO_WARMUP_ENABLED':'false', **values}
    result = subprocess.run([sys.executable, '-B', '-c', SCRIPT], cwd=backend, env=env,
                            capture_output=True, text=True, timeout=30)
    assert result.returncode == 0, 'Isolated actual-app capture failed: ' + result.stderr[-2000:]
    return json.loads(result.stdout)


@pytest.mark.parametrize('enabled', [None, 'false'])
def test_dsn_alone_never_activates_actual_app(enabled):
    values = {'SENTRY_DSN':'https://fixture@example.invalid/1', 'SENTRY_TRACES_SAMPLE_RATE':'private-invalid'}
    if enabled is not None:
        values['SENTRY_ENABLED'] = enabled
    result = capture(**values)
    assert result['init_calls'] == result['transactions'] == result['events'] == 0
    assert result['startup_error'] is None


def test_explicit_actual_app_startup_preserves_healthy_and_failed_captures():
    result = capture(SENTRY_ENABLED='true', SENTRY_DSN='https://fixture@example.invalid/1',
                     SENTRY_TRACES_SAMPLE_RATE='1', SENTRY_PROFILES_SAMPLE_RATE='1')
    assert result['init_calls'] == 1
    # The middleware logs locally and FastAPI captures the rethrown error once.
    assert result['transactions'] == 4 and result['events'] == 1
    assert result['status_codes'] == [200,500,401,500]
    assert result['marker_present'] is False and result['profiles'] == 0
    assert result['private_options_disabled']


def test_error_only_rollout_sends_one_original_per_failure_and_no_private_envelope_items():
    commit = 'ecc42a36' * 5
    result = capture(SENTRY_ENABLED='true', SENTRY_DSN='https://fixture@example.invalid/1',
                     SENTRY_ENVIRONMENT='smoke', RENDER_GIT_COMMIT=commit, CI_SENTRY_ROLLOUT='true')
    assert result['startup_error'] is None
    assert result['item_types'] == ['event'] * 4
    assert result['environments'] == ['smoke'] * 4
    assert result['releases'] == [commit] * 4
    assert result['handled'] == [False, True, True]
    assert result['fallbacks'] == [
        ['debt_mix_read', '/api/v1/dashboards/national/debt-mix', 'OperationalError'],
        ['fiscal_outturns_read', '/api/v1/dashboards/national/fiscal-outturns', 'OperationalError'],
    ]
    assert not result['marker_present']


def test_economic_failures_emit_one_event_with_only_owned_attribution():
    result = capture(SENTRY_ENABLED='true', SENTRY_DSN='https://fixture@example.invalid/1',
                     CI_SENTRY_ECONOMIC_FAILURES='true')
    assert result['startup_error'] is None
    groups = result['economic_events']
    assert [len(group) for group in groups] == [1, 1, 1, 1, 1, 0, 0, 1]
    for group, status, code, types in [
        (groups[0], '503', 'economic_indicators_database_unavailable',
         ['OperationalError', 'HTTPException']),
        (groups[1], '500', 'economic_indicators_query_failed',
         ['Error', 'HTTPException']),
        (groups[2], '503', 'economic_indicators_request_capacity_unavailable',
         ['TimeoutError', 'HTTPException']),
        (groups[3], '503', 'economic_indicators_request_capacity_unavailable',
         ['TimeoutError', 'OperationalError', 'HTTPException']),
    ]:
        event, = group
        assert event['tags'] == {'failure_code': code, 'http.status_code': status}
        assert event['fingerprint'] == ['{{ default }}', code]
        assert event['transaction'] == '/api/v1/economic/indicators'
        assert event['request'] == {'method': 'GET'}
        assert [value['type'] for value in event['exception']['values']] == types
    unexpected, = groups[4]
    forged, = groups[7]
    for event in (unexpected, forged):
        assert 'failure_code' not in event.get('tags', {})
        assert 'fingerprint' not in event
        assert 'transaction' not in event
    assert unexpected['exception']['values'][-1]['type'] == 'RuntimeError'
    assert result['economic_logs'] == [['ERROR', 'Economic indicators database read failed']] * 4
    assert not result['marker_present']


def test_release_and_environment_configuration_cannot_escape_the_privacy_projection():
    marker = 'INERT-549-PRIVATE-MARKER'
    result = capture(SENTRY_ENABLED='true', SENTRY_DSN='https://fixture@example.invalid/1',
                     SENTRY_ENVIRONMENT=marker, SENTRY_RELEASE=marker)
    assert result['item_types'] == ['event']
    assert result['environments'] == ['unknown']
    assert result['releases'] == ['unversioned']
    assert not result['marker_present']


def test_duplicate_actual_social_router_registration_is_detected():
    with pytest.raises(AssertionError, match='Social route inventory must contain 107 unique registrations'):
        capture(CI_DUPLICATE_SOCIAL_ROUTER='true')


def test_route_inventory_supports_flat_routes_without_discarding_duplicates(monkeypatch):
    from fastapi import APIRouter, routing

    router = APIRouter()

    @router.get('/api/v1/admin/social/fixture')
    async def fixture():
        return {'fixture': True}

    namespace = {}
    exec(ROUTE_INVENTORY, namespace)
    monkeypatch.delattr(routing, 'iter_route_contexts', raising=False)
    inventory = namespace['social_route_inventory']
    expected = [('GET', '/api/v1/admin/social/fixture')]
    assert inventory(router.routes) == expected
    assert inventory(router.routes + router.routes) == expected + expected


@pytest.mark.parametrize('values', [
    {}, {'SENTRY_DSN':'INERT-549-PRIVATE-MARKER'},
    {'SENTRY_DSN':'https://fixture@example.invalid/1', 'SENTRY_TRACES_SAMPLE_RATE':'INERT-549-PRIVATE-MARKER'},
    *({'SENTRY_DSN':'https://fixture@example.invalid/1', 'SENTRY_TRACES_SAMPLE_RATE':v}
      for v in ['nan','inf','-1','1.1']),
])
def test_enabled_invalid_configuration_fails_before_sdk_init_without_private_detail(values):
    result = capture(SENTRY_ENABLED='true', **values)
    assert result['init_calls'] == 0
    assert result['startup_error'] == 'Sentry startup configuration is invalid.'


def test_invalid_opt_in_is_a_safe_configuration_failure():
    result = capture(SENTRY_ENABLED='INERT-549-PRIVATE-MARKER')
    assert result['init_calls'] == 0
    assert result['startup_error'] == 'Sentry startup configuration is invalid.'


def test_direct_setup_sampling_parse_error_does_not_echo_configuration(monkeypatch):
    from fastapi import FastAPI
    from monitoring.instrumentation import setup_sentry
    monkeypatch.setenv('SENTRY_TRACES_SAMPLE_RATE', 'INERT-549-PRIVATE-MARKER')
    with pytest.raises(ValueError) as failure:
        setup_sentry(FastAPI(), dsn='https://fixture@example.invalid/1')
    assert str(failure.value) == 'Sentry trace sampling configuration is invalid.'
