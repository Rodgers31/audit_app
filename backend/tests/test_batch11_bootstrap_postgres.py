"""Exercise allocation and ownership for the disposable admission database."""
from contextlib import contextmanager
import errno
import json
import socket

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from tests.batch11_bootstrap_fixture import postgres as fixture


@contextmanager
def occupied_loopback(port):
    with socket.socket() as listener:
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            listener.bind(("127.0.0.1", port))
            listener.listen()
        except OSError as exc:
            if exc.errno != errno.EADDRINUSE:
                raise
        yield


def test_owned_postgres_starts_when_previous_fixed_port_is_unavailable():
    with occupied_loopback(55530), fixture.postgres() as target:
        url = make_url(target)
        assert url.host == "127.0.0.1"
        assert url.port != 55530
        engine = create_engine(url)
        try:
            with engine.connect() as db:
                assert tuple(db.execute(text("SELECT current_database(), current_user")).one()) == (
                    url.database, "batch11_bootstrap",
                )
        finally:
            engine.dispose()


def test_legacy_postgres_still_refuses_an_unavailable_fixed_port(monkeypatch):
    docker = fixture.docker

    def fail_before_create(*args, **kwargs):
        assert args[:2] in (("image", "inspect"), ("version", "--format"))
        return docker(*args, **kwargs)

    monkeypatch.setattr(fixture, "docker", fail_before_create)
    with occupied_loopback(55485):
        with pytest.raises(RuntimeError, match=r"Owned PostgreSQL port\s*55485 unavailable"):
            with fixture.postgres(legacy=True):
                pytest.fail("The fixture must not yield a foreign database")


def test_bootstrap_postgres_refuses_an_unverified_mapping_and_cleans_up(monkeypatch):
    docker = fixture.docker
    owned = None

    def inspect_nonloopback_binding(*args, **kwargs):
        nonlocal owned
        result = docker(*args, **kwargs)
        if args[0] == "inspect" and owned is None:
            owned = args[1]
            state = json.loads(result.stdout)
            state[0]["NetworkSettings"]["Ports"]["5432/tcp"][0]["HostIp"] = "0.0.0.0"
            result.stdout = json.dumps(state)
        return result

    monkeypatch.setattr(fixture, "docker", inspect_nonloopback_binding)
    with pytest.raises(RuntimeError, match="exactly one loopback port"):
        with fixture.postgres():
            pytest.fail("The fixture must refuse an unverified mapping")
    assert owned is not None
    assert docker("inspect", owned, check=False).returncode != 0
