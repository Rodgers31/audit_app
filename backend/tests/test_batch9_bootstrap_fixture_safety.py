"""Destructive bootstrap fixtures refuse redirects before constructing an engine."""
import errno
from importlib.util import module_from_spec, spec_from_file_location
import json
import os
from pathlib import Path
import runpy
from unittest.mock import MagicMock, Mock

import pytest
import sqlalchemy

ROOT = Path(__file__).resolve().parents[2]
EVIDENCE = ROOT / "docs/admin/implementation/batch9-bootstrap-evidence"
BASE = "postgresql+psycopg2://batch9_bootstrap:batch9-inert-local@127.0.0.1:55492/batch9-bootstrap-1183"
AUTO_FALLBACK = BASE.replace("55492/batch9-bootstrap-1183", "62092/batch9-bootstrap-auto-0123456789abcdef")
ENTRYPOINTS = ["process", "cleanup_probe.py", "migration_probe.py", "other_domain_readiness.py", "spec-readiness-control.py", "adversarial/control.py"]
BAD_INPUTS = [
    BASE + "?hostaddr=127.0.0.2", BASE + "?host=localhost", BASE + "?dbname=unowned",
    BASE + "?service=redirect", BASE + "?options=-csearch_path=public", BASE + "?port=5432",
    BASE + "?host=127.0.0.1&host=127.0.0.2", BASE.replace("127.0.0.1", "localhost"),
    BASE.replace("55492", "5432"), BASE.replace("batch9-bootstrap-1183", "unowned"),
    BASE.replace("batch9_bootstrap:", "someone_else:"), BASE.replace("psycopg2", "asyncpg"),
]


def load(path, name):
    spec = spec_from_file_location(name, path)
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def execute(entry, tmp_path):
    if entry == "process":
        module = load(ROOT / "backend/tests/test_batch9_bootstrap_ownership.py", "process_safety")
        next(module.owned_pg.__wrapped__(tmp_path, os.environ["BATCH9_BOOTSTRAP_POSTGRES_URL"]))
    elif entry == "adversarial/control.py":
        module = load(EVIDENCE / entry, "adversarial_safety")
        module.child("normal")
    else:
        runpy.run_path(str(EVIDENCE / entry), run_name="fixture_safety")


@pytest.mark.parametrize("entry", ENTRYPOINTS)
@pytest.mark.parametrize("raw", BAD_INPUTS)
def test_redirects_refused_before_engine_creation(monkeypatch, tmp_path, entry, raw):
    monkeypatch.setenv("DATABASE_URL", raw)
    monkeypatch.setenv("BATCH9_BOOTSTRAP_POSTGRES_URL", raw)
    engine = Mock(side_effect=AssertionError("ENGINE_CONSTRUCTED_BEFORE_REFUSAL"))
    monkeypatch.setattr(sqlalchemy, "create_engine", engine)
    with pytest.raises(ValueError, match="owned bootstrap"):
        execute(entry, tmp_path)
    engine.assert_not_called()


@pytest.mark.parametrize("entry", ENTRYPOINTS)
@pytest.mark.parametrize("name,value", [("PGHOSTADDR", "127.0.0.2"), ("PGSERVICE", "redirect"), ("PGDATABASE", "unowned"), ("PGOPTIONS", "-csearch_path=public"), ("PGSERVICEFILE", "/unused/service.conf")])
def test_ambient_redirects_refused_before_engine_creation(monkeypatch, tmp_path, entry, name, value):
    monkeypatch.setenv("DATABASE_URL", BASE)
    monkeypatch.setenv("BATCH9_BOOTSTRAP_POSTGRES_URL", BASE)
    monkeypatch.setenv(name, value)
    engine = Mock(side_effect=AssertionError("ENGINE_CONSTRUCTED_BEFORE_REFUSAL"))
    monkeypatch.setattr(sqlalchemy, "create_engine", engine)
    with pytest.raises(ValueError, match="owned bootstrap"):
        execute(entry, tmp_path)
    engine.assert_not_called()


@pytest.mark.parametrize("raw", [BASE, AUTO_FALLBACK, "postgresql+psycopg2://batch9_review_590:batch9-review-590-inert@127.0.0.1:55590/batch9-review-590-base"])
def test_owned_targets_pin_libpq_destination(monkeypatch, raw):
    from batch9_bootstrap_fixture import owned_database as guard
    for name in tuple(os.environ):
        if name.startswith("PG"):
            monkeypatch.delenv(name)
    engine = Mock(return_value=object())
    monkeypatch.setattr(guard, "create_engine", engine)
    assert guard.owned_engine(raw) is engine.return_value
    target, = engine.call_args.args
    options = engine.call_args.kwargs["connect_args"]
    assert options["host"] == options["hostaddr"] == "127.0.0.1"
    assert options["port"] == target.port
    assert options["dbname"] == target.database
    assert options["user"] == target.username and options["password"] == target.password
    assert "service" not in options and options["sslmode"] == "disable"


@pytest.mark.parametrize("raw", [
    AUTO_FALLBACK.replace("62092", "62093"),
    AUTO_FALLBACK.replace("auto-0123456789abcdef", "1183"),
    AUTO_FALLBACK.replace("0123456789abcdef", "not-a-generated-id"),
    AUTO_FALLBACK.replace("batch9-inert-local@", "other@"),
    AUTO_FALLBACK.replace("127.0.0.1", "localhost"),
    AUTO_FALLBACK + "?port=5432",
    AUTO_FALLBACK + "?options=-csearch_path=public",
])
def test_fallback_requires_an_exact_owned_target(monkeypatch, raw):
    from batch9_bootstrap_fixture import owned_database as guard
    for name in tuple(os.environ):
        if name.startswith("PG"):
            monkeypatch.delenv(name)
    with pytest.raises(ValueError, match="owned bootstrap"):
        guard.owned_url(raw, allow_schema=True)


def test_fallback_keeps_schema_and_ambient_libpq_guards(monkeypatch):
    from batch9_bootstrap_fixture import owned_database as guard

    for name in tuple(os.environ):
        if name.startswith("PG"):
            monkeypatch.delenv(name)
    schema = "bootstrap_" + "a" * 32
    scoped = guard.schema_url(AUTO_FALLBACK, schema)
    assert guard.owned_url(scoped, allow_schema=True).query == {"options": "-csearch_path=" + schema}
    with pytest.raises(ValueError, match="owned bootstrap"):
        guard.owned_url(scoped)
    monkeypatch.setenv("PGHOST", "unowned-fixture.invalid")
    with pytest.raises(ValueError, match="owned bootstrap"):
        guard.owned_url(scoped, allow_schema=True)


def bootstrap_docker_replies(helper):
    return [
        json.dumps([{"RepoDigests": [helper.IMAGE], "Id": "image-id", "Os": "linux", "Architecture": "amd64"}]),
        json.dumps({"Os": "linux", "Arch": "amd64"}),
    ]


def test_free_primary_remains_the_first_choice(monkeypatch):
    from batch9_bootstrap_fixture import owned_postgres as helper

    probe = Mock()
    monkeypatch.setattr(helper, "probe_port", probe)
    assert helper.select_port() == 55492
    probe.assert_called_once_with(55492)


def test_busy_primary_uses_fallback_for_publish_connection_and_release(monkeypatch):
    from batch9_bootstrap_fixture import owned_postgres as helper

    nonce = "0123456789abcdef"
    name, network = "batch9-review-590-auto-" + nonce, "batch9-review-590-auto-network-" + nonce
    labels = {"audit.batch9.owner": helper.OWNER}
    container = json.dumps([{"Id": "container-id", "Name": "/" + name, "Config": {"Labels": labels},
        "NetworkSettings": {"Ports": {"5432/tcp": [{"HostIp": "127.0.0.1", "HostPort": "62092"}]},
                            "Networks": {network: {}}}}])
    isolation = {"Id": "network-id", "Name": network, "Labels": labels, "Driver": "bridge"}
    run = Mock(side_effect=[
        *bootstrap_docker_replies(helper), "network-id", "container-id", container,
        json.dumps([{**isolation, "Containers": {"container-id": {}}}]),
        container, "", json.dumps([{**isolation, "Containers": {}}]), "",
    ])
    sock = MagicMock()
    bind = sock.return_value.__enter__.return_value.bind
    bind.side_effect = [OSError(errno.EADDRINUSE, "busy"), None, None]
    engine = MagicMock()
    engine.connect.return_value.__enter__.return_value.scalar.side_effect = [
        "batch9-bootstrap-auto-" + nonce, "batch9_bootstrap",
    ]
    monkeypatch.setattr(helper.socket, "socket", sock)
    monkeypatch.setattr(helper, "docker_command", lambda: ["local-docker"])
    monkeypatch.setattr(helper, "run", run)
    monkeypatch.setattr(helper, "uuid4", lambda: Mock(hex=nonce * 2))
    connect = Mock(return_value=engine)
    monkeypatch.setattr(helper, "owned_engine", connect)

    with helper.postgres() as url:
        assert url == AUTO_FALLBACK
        connect.assert_called_once_with(url)
        assert "127.0.0.1:62092:5432" in run.call_args_list[3].args
        assert helper.IMAGE in run.call_args_list[3].args

    engine.dispose.assert_called_once()
    assert [call.args[0] for call in bind.call_args_list] == [
        ("127.0.0.1", 55492), ("127.0.0.1", 62092), ("127.0.0.1", 62092),
    ]
    assert run.call_args_list[7].args[1:] == ("rm", "-f", "-v", "container-id")
    assert run.call_args_list[9].args[1:] == ("network", "rm", "network-id")


@pytest.mark.parametrize("errors,reason", [
    ([errno.EADDRINUSE, errno.EADDRINUSE], "both reserved loopback ports are in use"),
    ([errno.EACCES], "bind error"),
])
def test_unusable_reserved_ports_refuse_before_resource_creation(monkeypatch, errors, reason):
    from batch9_bootstrap_fixture import owned_postgres as helper

    sock = MagicMock()
    bind = sock.return_value.__enter__.return_value.bind
    bind.side_effect = [OSError(code, "bind error") for code in errors]
    run = Mock(side_effect=bootstrap_docker_replies(helper))
    engine = Mock()
    monkeypatch.setattr(helper.socket, "socket", sock)
    monkeypatch.setattr(helper, "docker_command", lambda: ["local-docker"])
    monkeypatch.setattr(helper, "run", run)
    monkeypatch.setattr(helper, "owned_engine", engine)
    with pytest.raises((OSError, RuntimeError), match=reason):
        with helper.postgres():
            pytest.fail("unusable ports must not prepare a fixture")
    assert bind.call_count == len(errors)
    assert run.call_count == 2
    engine.assert_not_called()


def test_receipt_verifier_rejects_source_drift(tmp_path):
    import hashlib
    import json
    import subprocess
    import sys
    root = tmp_path / "root"
    here = root / "evidence"
    here.mkdir(parents=True)
    source = root / "source.py"
    source.write_text("print('owned receipt control')\n")
    output = subprocess.check_output([sys.executable, str(source)])
    (here / "control.txt").write_bytes(output)
    sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
    receipt = {"generated_by": "source.py", "generator_sha256": sha(source),
               "source_sha256": {"source.py": sha(source)}, "exit_code": 0,
               "verdict": "PASSED", "output_sha256": sha(here / "control.txt")}
    (here / "control.json").write_text(json.dumps(receipt))
    (here / "historical-provenance.json").write_text(json.dumps({"receipts": {}, "spec_raw": []}))
    verifier = load(EVIDENCE / "verify_receipts.py", "receipt_verifier_safety")
    assert verifier.verify(here, root)["current_source_bound_receipts"] == 1
    # Preserve a generator; source binding must independently catch drift.
    generator = root / "generator.py"
    generator.write_bytes(source.read_bytes())
    receipt["generated_by"] = "generator.py"
    (here / "control.json").write_text(json.dumps(receipt))
    source.write_text("print('different source')\n")
    with pytest.raises(AssertionError, match="Current source mismatch"):
        verifier.verify(here, root)


def test_receipt_verifier_refuses_removed_historical_output(tmp_path):
    import hashlib
    import json
    root = tmp_path / "root"
    here = root / "evidence"
    here.mkdir(parents=True)
    generator = root / "generator.py"
    generator.write_text("print('historical fixture')\n")
    sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
    data = {"generated_by": "generator.py", "generator_sha256": sha(generator),
            "source_sha256": {"generator.py": sha(generator)}, "exit_code": 0,
            "verdict": "PASSED", "output_sha256": hashlib.sha256(b'fixture\n').hexdigest()}
    path = here / "baseline.json"
    path.write_text(json.dumps(data))
    (here / "historical-provenance.json").write_text(json.dumps({"receipts": {"baseline.json": {
        "receipt_sha256": sha(path), "status": "HISTORICAL_ONLY", "source_sha256": data["source_sha256"]}}, "spec_raw": []}))
    verifier = load(EVIDENCE / "verify_receipts.py", "receipt_verifier_missing_output")
    with pytest.raises(FileNotFoundError):
        verifier.verify(here, root)


@pytest.mark.parametrize("optimized", [False, True])
@pytest.mark.parametrize("mutation", ["source", "output", "verdict"])
def test_receipt_verifier_retains_integrity_checks_under_optimization(tmp_path, optimized, mutation):
    import hashlib
    import json
    import subprocess
    import sys
    root = tmp_path / "root"
    here = root / "evidence"
    here.mkdir(parents=True)
    generator = root / "generator.py"
    source = root / "source.py"
    generator.write_text("# owned generator\n")
    source.write_text("# owned source\n")
    output = here / "control.txt"
    output.write_text("owned child output\n")
    sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
    data = {"generated_by": "generator.py", "generator_sha256": sha(generator),
            "source_sha256": {"source.py": sha(source)}, "exit_code": 0,
            "verdict": "PASSED", "output_sha256": sha(output)}
    (here / "historical-provenance.json").write_text(json.dumps({"receipts": {}, "spec_raw": []}))
    receipt = here / "control.json"
    receipt.write_text(json.dumps(data))
    code = ("import importlib.util, pathlib, sys; "
            "s=importlib.util.spec_from_file_location('owned_verifier',sys.argv[1]); "
            "m=importlib.util.module_from_spec(s); s.loader.exec_module(m); "
            "print(m.verify(pathlib.Path(sys.argv[2]),pathlib.Path(sys.argv[3])))")
    command = [sys.executable, *(["-O"] if optimized else []), "-c", code,
               str(EVIDENCE / "verify_receipts.py"), str(here), str(root)]
    baseline = subprocess.run(command, text=True, capture_output=True, timeout=30)
    assert baseline.returncode == 0, baseline.stderr
    if mutation == "source":
        source.write_text("# changed source\n")
    elif mutation == "output":
        output.write_text("changed output\n")
    else:
        data["verdict"] = "FAILED"
        receipt.write_text(json.dumps(data))
    changed = subprocess.run(command, text=True, capture_output=True, timeout=30)
    assert changed.returncode != 0, changed.stdout + changed.stderr
