"""Two admins who remove each other at the same moment: one of them stays."""
from threading import Barrier, Thread
from uuid import UUID

import pytest
from fastapi import HTTPException

import supabase_auth
from routers import admin_users
from tests.test_admin_users_boundaries import ACTOR, ROOT, TARGET, harness  # noqa: F401


@pytest.fixture
def two_admins(harness):  # noqa: F811
    harness.provider.profiles[TARGET]["roles"] = ["admin"]
    return harness


def admins(harness):  # noqa: F811
    return [uid for uid, profile in harness.provider.profiles.items() if "admin" in profile["roles"]]


@pytest.mark.parametrize("method, suffix, body", [("PATCH", "/roles", {"roles": ["citizen"]}), ("DELETE", "", None)])
def test_an_admin_who_was_just_removed_cannot_remove_the_last_one(two_admins, method, suffix, body):
    """Their request was let in a moment before the other admin took their role away."""
    two_admins.provider.profiles[ACTOR]["roles"] = ["citizen"]
    answer = two_admins.client.request(method, f"{ROOT}/{TARGET}{suffix}", json=body)
    assert answer.status_code == 403
    assert admins(two_admins) == [TARGET] and two_admins.audits == []


def test_both_at_once_leaves_one(two_admins, monkeypatch):
    together, answers = Barrier(2, timeout=5), {}
    read = two_admins.provider.get_user

    def read_together(user_id):
        together.wait()
        return read(user_id)
    monkeypatch.setattr(admin_users.supabase_admin, "get_user", read_together)

    def remove(actor, other):
        try:
            admin_users.update_user_roles(other, admin_users.UpdateRolesBody(roles=["citizen"]),
                                     supabase_auth.AdminUser(id=actor, email=None, roles=["admin"]), None)
            answers[actor] = "removed"
        except HTTPException as error:
            answers[actor] = error.status_code
    both = [Thread(target=remove, args=(ACTOR, UUID(TARGET))), Thread(target=remove, args=(TARGET, UUID(ACTOR)))]
    [one.start() for one in both]
    [one.join(10) for one in both]
    assert sorted(map(str, answers.values())) == ["403", "removed"]
    assert len(admins(two_admins)) == 1


@pytest.mark.parametrize("method, suffix, body", [("PATCH", "/roles", {"roles": ["citizen"]}), ("DELETE", "", None)])
def test_another_admin_can_be_removed_and_you_cannot(two_admins, method, suffix, body):
    assert two_admins.client.request(method, f"{ROOT}/{ACTOR}{suffix}", json=body).status_code == 400
    assert two_admins.client.request(method, f"{ROOT}/{TARGET}{suffix}", json=body).status_code == 200
    assert admins(two_admins) == [ACTOR]
