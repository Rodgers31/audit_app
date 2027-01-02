"""The four people who can knock on an admin address, for the tests of new ones."""
from types import SimpleNamespace
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

import supabase_auth
from social.http_boundary import AdminUser, get_db


def refusals(router, method, path, body=None, keyed=True):
    """(status, code) for no login, a made-up login and a normal account. The database must not be touched."""
    app = FastAPI(); app.include_router(router)
    touched = []
    def database():
        touched.append(True); yield SimpleNamespace()
    app.dependency_overrides[get_db] = database
    headers = {'Idempotency-Key': str(uuid4())} if keyed else {}
    with TestClient(app, raise_server_exceptions=False) as client:
        def ask(**extra):
            answer = client.request(method, path, json=body, headers={**headers, **extra})
            assert answer.headers['cache-control'] == 'private, no-store'
            return answer.status_code, answer.json()['detail']['code']
        found = [ask(), ask(Authorization='Bearer made-up')]
        app.dependency_overrides[supabase_auth.get_current_user] = lambda: AdminUser(id=str(uuid4()), email=None, roles=['citizen'])
        found.append(ask(Authorization='Bearer normal'))
    return found, touched
