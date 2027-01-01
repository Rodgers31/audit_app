"""One small admin site for these tests: made-up accounts, made-up logins, and a history that is really written."""
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

import database
import supabase_auth
from models import AdminAuditLog
from routers import admin_audit_log, admin_newsletter, admin_users
from tests.test_admin_users_boundaries import ACTOR, OTHER, TARGET, InertUsersProvider, identity

FIRST, SECOND, READER = ACTOR, TARGET, OTHER
EMAILS = {FIRST: "first@example.com", SECOND: "second@example.com", READER: "Reader@example.com"}


@pytest.fixture
def people(db_session, monkeypatch):
    provider = InertUsersProvider()
    provider.users = [identity(uid, email) for uid, email in EMAILS.items()]
    provider.profiles = {uid: {"id": uid, "roles": ["citizen"] if uid == READER else ["admin"], "display_name": None}
                         for uid in EMAILS}
    for name in ("list_users", "get_user", "get_profiles", "get_profile", "update_profile_roles", "delete_user",
                 "send_password_reset", "count_profiles"):
        monkeypatch.setattr(admin_users.supabase_admin, name, getattr(provider, name), raising=False)
    monkeypatch.setattr(database, "audit_session", lambda: Session(db_session.get_bind()))
    real = supabase_auth._decode_supabase_jwt
    monkeypatch.setattr(supabase_auth, "_decode_supabase_jwt",
                        lambda token: {"sub": token} if token in EMAILS else real(token))
    monkeypatch.setattr(supabase_auth, "_fetch_roles", lambda uid: (EMAILS[uid], provider.profiles[uid]["roles"]))
    app = FastAPI()
    for part in (admin_users, admin_newsletter, admin_audit_log):
        app.include_router(part.router)
    app.dependency_overrides[database.get_db] = lambda: db_session
    client = TestClient(app, raise_server_exceptions=False)

    def ask(who, method, path, **more):
        return client.request(method, path, headers={"Authorization": f"Bearer {who}"} if who else None, **more)
    return SimpleNamespace(app=app, ask=ask, provider=provider, db=db_session,
                           history=lambda: db_session.query(AdminAuditLog).order_by(AdminAuditLog.id).all())
