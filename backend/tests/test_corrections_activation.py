"""Check the real optional route registration without any live dependencies."""

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from database import get_db
from routers.corrections import register_corrections_routes


ROOT = "/api/v1/corrections"
ADMIN = "/api/v1/admin/corrections"
MOUNTED = {
    f"{ROOT}/availability", f"{ROOT}/submissions", f"{ROOT}/log",
    f"{ROOT}/findings/{{finding_id}}/replies", ADMIN, f"{ADMIN}/{{correction_id}}",
}


@pytest.mark.parametrize("value", [None, "false", "True", "true "])
def test_disabled_registers_no_routes_or_openapi_contracts(monkeypatch, value):
    if value is None:
        monkeypatch.delenv("AUDITGAVA_CORRECTIONS_ENABLED", raising=False)
    else:
        monkeypatch.setenv("AUDITGAVA_CORRECTIONS_ENABLED", value)

    app = FastAPI()

    def refuse_database():
        pytest.fail("Unconfigured corrections tried using the database")

    app.dependency_overrides[get_db] = refuse_database
    register_corrections_routes(app)
    client = TestClient(app)
    assert not MOUNTED.intersection(client.get("/openapi.json").json()["paths"])
    assert client.get(f"{ROOT}/availability").status_code == 404
    assert client.get(f"{ROOT}/log").status_code == 404
    assert client.get(ADMIN).status_code == 404
    assert client.post(f"{ROOT}/submissions", json={"name": "Synthetic check"}).status_code == 404


def test_configured_app_still_refuses_before_dependencies_if_flag_is_withdrawn(monkeypatch):
    monkeypatch.setenv("AUDITGAVA_CORRECTIONS_ENABLED", "true")
    app = FastAPI()
    register_corrections_routes(app)

    def refuse_database():
        pytest.fail("Disabled corrections tried using the database")

    app.dependency_overrides[get_db] = refuse_database
    client = TestClient(app)
    assert MOUNTED <= set(client.get("/openapi.json").json()["paths"])

    monkeypatch.delenv("AUDITGAVA_CORRECTIONS_ENABLED")
    response = client.post(f"{ROOT}/submissions", content="synthetic-invalid-json")
    assert response.status_code == 404
    assert "no-store" in response.headers["cache-control"]
    assert client.get(f"{ROOT}/availability").status_code == 404
