import errno
import subprocess
from unittest.mock import Mock, call

import psycopg2
import pytest

from tests.batch9_legacy_fixture import batch9_legacy_target as fixture


@pytest.mark.parametrize("port", fixture.APPROVED_PORTS)
def test_readiness_retries_the_authenticated_host_connection(monkeypatch, port):
    connection = Mock()
    connect = Mock(side_effect=[psycopg2.OperationalError("connection refused"), connection])
    monkeypatch.setattr(psycopg2, "connect", connect)
    clock = Mock()
    clock.monotonic.return_value = 0
    monkeypatch.setattr(fixture, "time", clock)

    fixture._wait_for_authenticated_postgres(port=port)

    assert connect.call_args_list == [call(**fixture.connect_args(port=port), connect_timeout=2)] * 2
    clock.sleep.assert_called_once_with(.2)
    connection.close.assert_called_once_with()


def test_readiness_stops_when_the_owned_tcp_endpoint_does_not_accept(monkeypatch):
    connect = Mock(side_effect=psycopg2.OperationalError("connection refused"))
    monkeypatch.setattr(psycopg2, "connect", connect)
    clock = Mock()
    clock.monotonic.side_effect = [0, 0, 41]
    monkeypatch.setattr(fixture, "time", clock)

    with pytest.raises(RuntimeError, match="authenticated TCP readiness timed out"):
        fixture._wait_for_authenticated_postgres()

    connect.assert_called_once_with(**fixture.connect_args(), connect_timeout=2)


def test_default_admission_moves_only_from_an_occupied_port(monkeypatch):
    probe = Mock(side_effect=[OSError(errno.EADDRINUSE, "inert listener"), None])
    monkeypatch.setattr(fixture, "_PORT_OVERRIDE", None)
    monkeypatch.setattr(fixture, "_probe_port", probe)

    assert fixture._admit_port() == fixture.APPROVED_PORTS[1]
    assert probe.call_args_list == [call(port) for port in fixture.APPROVED_PORTS]

    probe.reset_mock(side_effect=True)
    probe.side_effect = OSError(errno.EACCES, "permission denied")
    with pytest.raises(OSError) as failure:
        fixture._admit_port()
    assert failure.value.errno == errno.EACCES
    probe.assert_called_once_with(fixture.APPROVED_PORTS[0])


@pytest.mark.parametrize("port_override", [None, str(fixture.APPROVED_PORTS[0])])
def test_occupied_approved_targets_refuse_before_docker(monkeypatch, tmp_path, port_override):
    monkeypatch.setattr(fixture, "_PORT_OVERRIDE", port_override)
    monkeypatch.setattr(fixture, "OWNED_PORT", fixture.APPROVED_PORTS[0])
    probe = Mock(side_effect=OSError(errno.EADDRINUSE, "inert listener"))
    monkeypatch.setattr(fixture, "_probe_port", probe)
    docker = Mock(side_effect=AssertionError("Admission must precede Docker"))
    monkeypatch.setattr(subprocess, "run", docker)

    receipt_dir = tmp_path / "receipt"
    with pytest.raises(OSError, match="Approved owned legacy PostgreSQL ports occupied") as failure:
        with fixture.owned_postgres_fixture(None, tmp_path, receipt_dir):
            pytest.fail("An occupied target was admitted")

    assert failure.value.errno == errno.EADDRINUSE
    ports = fixture.APPROVED_PORTS if port_override is None else fixture.APPROVED_PORTS[:1]
    assert probe.call_args_list == [call(port) for port in ports]
    docker.assert_not_called()
    assert not receipt_dir.exists()


def test_explicit_database_override_cannot_switch_ports(monkeypatch, tmp_path):
    probe = Mock(side_effect=AssertionError("An explicit target never selects a port"))
    monkeypatch.setattr(fixture, "_admit_port", probe)
    alternate = next(port for port in fixture.APPROVED_PORTS if port != fixture.OWNED_PORT)
    wrong_port = fixture.DEFAULT_URL.replace(f":{fixture.OWNED_PORT}/", f":{alternate}/")
    with pytest.raises(ValueError, match="overrides refused"):
        with fixture.owned_postgres_fixture(wrong_port, tmp_path, tmp_path / "receipt"):
            pytest.fail("An unselected override port was admitted")
    probe.assert_not_called()
