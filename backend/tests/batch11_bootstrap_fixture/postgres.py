"""Automatic local disposable fixture, with exact container/network/volume cleanup."""
from contextlib import contextmanager
import json
import os
from pathlib import Path
import socket
import subprocess
import time
from uuid import uuid4

IMAGE = "public.ecr.aws/docker/library/postgres@sha256:67f41722b7a8cbdb868a44a4995c846eddfdc2973bccb291ce937dce88ad5675"
OWNER = "batch11-bootstrap"



# Only this reviewed finite selector can change CI fixture transport.
import hashlib as _transport_hashlib
from pathlib import Path as _TransportPath
_transport_path = _TransportPath(__file__).resolve().parents[3] / 'tools/ci_postgres_image_transport.py'
_transport_raw = _transport_path.read_bytes()
if _transport_hashlib.sha256(_transport_raw).hexdigest() != 'bca13f9703123f0b8a875abf0618265d5733f6a69508ffe529f90e2c82fab518':
    raise RuntimeError('CI test image transport source changed')
_CI_IMAGE_TRANSPORT = {'__file__': str(_transport_path)}
exec(compile(_transport_raw, str(_transport_path), 'exec'), _CI_IMAGE_TRANSPORT)
IMAGE = _CI_IMAGE_TRANSPORT['select_image'](IMAGE)

def docker(*args, check=True):
    endpoint = next(
        (
            p
            for p in (
                Path("/var/run/docker.sock"),
                Path.home() / ".docker/run/docker.sock",
            )
            if p.exists()
        ),
        None,
    )
    if endpoint is None:
        raise RuntimeError("Local Docker prerequisite is missing")
    result = subprocess.run(
        ["docker", "--host", "unix://" + str(endpoint), *args],
        env={"PATH": os.environ["PATH"]},
        capture_output=True,
        text=True,
        timeout=30,
    )
    if check and result.returncode:
        raise RuntimeError(f"Docker {args[:2]} failed: {result.stderr}")
    return result


def _check_loopback_port(port):
    with socket.socket() as probe:
        probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        probe.bind(("127.0.0.1", port))
        probe.listen()


@contextmanager
def postgres(*, legacy=False):
    image = json.loads(docker("image", "inspect", IMAGE).stdout)[0]
    server = json.loads(docker("version", "--format", "{{json .Server}}").stdout)
    if (
        IMAGE not in image["RepoDigests"]
        or image["Os"] != server["Os"]
        or image["Architecture"] != server["Arch"]
    ):
        raise RuntimeError("Fixture image/platform mismatch")
    assigned_port = 55485 if legacy else None
    user = "batch7_worker" if legacy else "batch11_bootstrap"
    password = "batch7-inert-local" if legacy else "inert-local"
    if assigned_port is not None:
        try:
            _check_loopback_port(assigned_port)
        except OSError as exc:
            raise RuntimeError(f"Owned PostgreSQL port {assigned_port} unavailable") from exc
    # Let Docker reserve and publish an available loopback port atomically.
    host_port = str(assigned_port) if assigned_port is not None else ""
    token = uuid4().hex[:16]
    name = "batch11-bootstrap-" + token
    network = name + "-network"
    database = "batch7_etl_worker" if legacy else name
    network_id = container_id = None
    port = None
    volumes = []
    try:
        network_id = docker(
            "network", "create", "--label", "audit.owner=" + OWNER, network
        ).stdout.strip()
        container_id = docker(
            "run",
            "--pull=never",
            "-d",
            "--name",
            name,
            "--network",
            network,
            "--label",
            "audit.owner=" + OWNER,
            "-p",
            f"127.0.0.1:{host_port}:5432",
            "-e",
            "POSTGRES_USER=" + user,
            "-e",
            "POSTGRES_PASSWORD=" + password,
            "-e",
            "POSTGRES_DB=" + database,
            IMAGE,
        ).stdout.strip()
        state = json.loads(docker("inspect", container_id).stdout)[0]
        if (
            state["Id"] != container_id
            or state["Name"] != "/" + name
            or state["Image"] != image["Id"]
            or state["Config"]["Labels"]["audit.owner"] != OWNER
        ):
            raise RuntimeError("Container ownership mismatch")
        volumes = [m["Name"] for m in state["Mounts"] if m["Type"] == "volume"]
        bindings = state["NetworkSettings"]["Ports"].get("5432/tcp")
        if not bindings or len(bindings) != 1 or bindings[0]["HostIp"] != "127.0.0.1":
            raise RuntimeError("Owned PostgreSQL must publish exactly one loopback port")
        published_port = int(bindings[0]["HostPort"])
        if not 1 <= published_port <= 65535 or (
            assigned_port is not None and published_port != assigned_port
        ):
            raise RuntimeError("Owned PostgreSQL published port mismatch")
        port = published_port
        url = f"postgresql+psycopg2://{user}:{password}@127.0.0.1:{port}/{database}"
        deadline = time.monotonic() + 30
        while docker(
            "exec",
            container_id,
            "pg_isready",
            "-h",
            "127.0.0.1",
            "-U",
            user,
            check=False,
        ).returncode:
            if time.monotonic() >= deadline:
                raise RuntimeError("Postgres startup timeout")
            time.sleep(0.1)
        print(
            "OWNED_BOOTSTRAP_POSTGRES",
            json.dumps(
                dict(
                    container=container_id,
                    name=name,
                    network=network_id,
                    volumes=volumes,
                    image=IMAGE,
                    image_id=image["Id"],
                    server=server,
                    port=port,
                    database=database,
                )
            ),
        )
        yield url
    finally:
        if container_id:
            state = json.loads(docker("inspect", container_id).stdout)[0]
            if (
                state["Name"] != "/" + name
                or state["Config"]["Labels"]["audit.owner"] != OWNER
            ):
                raise RuntimeError("Cleanup ownership mismatch")
            docker("rm", "-f", "-v", container_id)
            if docker("inspect", container_id, check=False).returncode == 0:
                raise RuntimeError("Container survived cleanup")
            for volume in volumes:
                if docker("volume", "inspect", volume, check=False).returncode == 0:
                    raise RuntimeError("Owned volume survived cleanup")
        if network_id:
            state = json.loads(docker("network", "inspect", network_id).stdout)[0]
            if (
                state["Name"] != network
                or state["Labels"]["audit.owner"] != OWNER
                or state["Containers"]
            ):
                raise RuntimeError("Network cleanup ownership mismatch")
            docker("network", "rm", network_id)
        if port is not None:
            _check_loopback_port(port)
            print("OWNED_BOOTSTRAP_REMOVED", name, network, volumes, "port_free", port)
