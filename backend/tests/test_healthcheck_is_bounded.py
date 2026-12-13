"""One slow host must produce a timeout line, not cancel the health check.

WHAT HAPPENED
-------------
Run 36211613362, 2026-09-26. The "Data Source Health Check" job printed five
``[OK]`` lines, the last ``COB National Reports (200)`` at 02:25:22Z, then
nothing until ``##[error]The operation was canceled.`` at 02:30:15Z — the
job's ``timeout-minutes: 5``. The next source is ``OAG WP REST API``.

Its request timeout did fire; it just fired too many times. The probe was
``curl --max-time 60 --retry 2 --retry-delay 3``, and curl retries a
``--max-time`` timeout, so one call could last 3x60+2x3 = 186s. A timeout is
code ``000``, which is transient, so the source was then re-probed with a
browser UA for up to another 186s: 372s for ONE source, against a 300s job.
(The same flags also scored a host that sent ``200`` headers and then stalled
the body as ``[OK]``: curl exits 28 but ``-w %{http_code}`` still says 200.)

A cancelled job writes no outputs, so ``has_failures`` was ``''``: both
health-check issue steps were skipped, and the pipeline-failure issue that
night (#229) said "**Health Check:** ✅ All sources reachable".

WHAT THESE TESTS DO
-------------------
They pull the real ``Check data source URLs`` step out of
``.github/workflows/seed.yml`` and RUN it with ``bash -e`` (what Actions
uses), with its SOURCES list pointed at a local server that can hang, stall
mid-body, 404, or WAF-block a non-browser UA. The budgets are shrunk through
the step's own ``HC_*`` env overrides; the subprocess timeout plays the part
of ``timeout-minutes``. The failure-issue step is run under node with a stub
``github`` client.

*Seen to fail against the pre-fix step: the hung-host run is killed by the
subprocess timeout with no summary line and an empty GITHUB_OUTPUT.*
"""

from __future__ import annotations

import re
import shutil
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
import yaml

REPO = Path(__file__).resolve().parents[2]
WORKFLOW = REPO / ".github" / "workflows" / "seed.yml"
DOC = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))


def _step(job: str, name: str) -> dict:
    for step in DOC["jobs"][job]["steps"]:
        if step.get("name") == name:
            return step
    raise AssertionError(
        f"step {name!r} not found in job {job!r} — this test would otherwise "
        "pass vacuously against a workflow that no longer has it"
    )


HEALTHCHECK = _step("healthcheck", "Check data source URLs")["run"]
assert "${{" not in HEALTHCHECK, (
    "the health-check step now carries a GitHub expression; it is substituted "
    "before the shell sees it, so running the raw text would test the wrong string"
)
SOURCES_BLOCK = re.compile(r"^\s*SOURCES=\(\n.*?^\s*\)\n", re.S | re.M)
assert SOURCES_BLOCK.search(HEALTHCHECK), "could not find SOURCES=( ... ) to redirect"

#: Stand-ins for timeout-minutes. Generous against the shrunk budgets below
#: (the fixed step finishes in ~budget seconds); the pre-fix step needs 372s
#: per hung source and is killed here.
KILL_AFTER = 30

FAST = {
    "HC_ATTEMPT_MAX_TIME": "2",
    "HC_SOURCE_BUDGET": "3",
    "HC_JOB_BUDGET": "20",
    "HC_RETRY_DELAY": "1",
}


# ── A local host that misbehaves on request ───────────────────────────────


class _Handler(BaseHTTPRequestHandler):
    stop: threading.Event
    rate_limiter: threading.Lock

    def log_message(self, *args):  # keep pytest output clean
        pass

    def do_GET(self):
        path = self.path.split("?")[0]
        if path.startswith('/cbk-archive/'):
            assert self.headers.get('Range') == 'bytes=0-65535'
            outcome = path.removeprefix('/cbk-archive/').removesuffix('.pdf')
            pdf_prefix = b'%PDF-1.7\n'
            status, media, body = {
                'whole': (200, 'application/pdf', pdf_prefix),
                'partial': (206, 'Application/PDF; charset=binary', pdf_prefix),
                'html': (200, 'text/html', b'<html>Maintenance</html>'),
                'wrong-type': (200, 'text/html', pdf_prefix),
                'mislabeled': (200, 'application/pdf', b'<html>Maintenance</html>'),
                'empty': (204, 'application/pdf', b''),
                'redirect': (307, 'text/html', b'<html>Redirect</html>'),
            }[outcome]
            self.send_response(status)
            self.send_header('Content-Type', media)
            if status == 206:
                self.send_header('Content-Range', f'bytes 0-{len(body)-1}/100000')
            if status == 307:
                self.send_header('Location', f'http://127.0.0.1:{self.server.server_port}/cbk-archive/whole.pdf')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path == '/large.pdf':
            if self.headers.get('Range') != 'bytes=0-65535':
                self.send_response(400); self.end_headers(); return
            self.send_response(206)
            self.send_header('Content-Range','bytes 0-65535/34055119')
            self.send_header('Content-Length','65536')
            self.end_headers()
            self.wfile.write(b'x'*65536)
            return
        if path == "/hang":
            # Accept, read the request, never answer.
            self.stop.wait(600)
            return
        if path == "/trickle":
            # Answer 200 at once, then stall the body.
            self.send_response(200)
            self.send_header("Content-Length", "100000")
            self.end_headers()
            try:
                while not self.stop.wait(0.5):
                    self.wfile.write(b"x")
                    self.wfile.flush()
            except OSError:
                pass
            return
        if path == "/waf":
            ua = self.headers.get("User-Agent", "")
            code = 200 if ua.startswith("Mozilla/") else 403
        elif path.startswith("/limited/"):
            if self.rate_limiter.acquire(blocking=False):
                try:
                    self.stop.wait(0.35)
                finally:
                    self.rate_limiter.release()
                code = 200
            else:
                code = 429
        elif path == "/gone" or (path.startswith("/literal") and path != "/literal[1-5]"):
            code = 404
        else:
            code = 200
        self.send_response(code)
        self.send_header("Content-Length", "2")
        self.end_headers()
        self.wfile.write(b"ok")


@pytest.fixture
def host():
    stop = threading.Event()
    handler = type("H", (_Handler,), {"stop": stop, "rate_limiter": threading.Lock()})
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_address[1]}"
    stop.set()
    server.shutdown()
    server.server_close()


def _run(tmp_path: Path, sources: list[str], env: dict | None = None):
    """Run the real step against ``sources``; return (stdout, outputs, secs)."""
    script = HEALTHCHECK
    out_file = tmp_path / "github_output"
    out_file.write_text("")
    inventory = tmp_path / "seed-health-inventory"
    inventory.write_text('\n'.join(sources) + '\n')
    inventory.chmod(0o600)
    run_env = {
        "PATH": "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
        "GITHUB_OUTPUT": str(out_file),
        "GITHUB_STEP_SUMMARY": str(tmp_path / "step_summary"),
        "RUNNER_TEMP": str(tmp_path),
        **FAST,
        **(env or {}),
    }
    start = time.monotonic()
    killed = None
    try:
        proc = subprocess.run(
            ["bash", "-e", "-c", script],
            env=run_env,
            capture_output=True,
            text=True,
            timeout=KILL_AFTER,
        )
    except subprocess.TimeoutExpired as exc:
        killed = exc.stdout.decode() if isinstance(exc.stdout, bytes) else (exc.stdout or "")
    if killed is not None:
        pytest.fail(
            f"the health check was still running after {KILL_AFTER}s — the "
            f"job would be cancelled with no outputs. GITHUB_OUTPUT="
            f"{out_file.read_text()!r}. Log so far:\n{killed}"
        )
    secs = time.monotonic() - start
    assert proc.returncode == 0, f"the step must always exit 0:\n{proc.stdout}\n{proc.stderr}"
    return proc.stdout, _outputs(out_file.read_text()), secs


def _outputs(text: str) -> dict:
    """Parse GITHUB_OUTPUT: ``k=v`` lines and ``k<<MARK ... MARK`` blocks."""
    out, lines, i = {}, text.split("\n"), 0
    while i < len(lines):
        line = lines[i]
        if "<<" in line and "=" not in line.split("<<")[0]:
            key, mark = line.split("<<", 1)
            j = lines.index(mark, i + 1)
            out[key] = "\n".join(lines[i + 1 : j])
            i = j + 1
            continue
        if "=" in line:
            key, val = line.split("=", 1)
            out[key] = val
        i += 1
    return out


# ── The night of 2026-09-26 ───────────────────────────────────────────────


def test_a_hung_host_is_reported_as_a_timeout_and_the_next_source_still_runs(tmp_path, host):
    stdout, outputs, secs = _run(
        tmp_path,
        [
            f"Before|{host}/ok|false",
            f"Hung Host|{host}/hang|true",
            f"After|{host}/ok|true",
        ],
    )
    assert "[OK]   Before (200)" in stdout
    assert re.search(r"\[CRITICAL\] Hung Host → timed out after \d+s", stdout), stdout
    assert "[OK]   After (200)" in stdout, "the source after the hung host was never probed"
    assert "Total: 3 | OK: 2 | Critical Failures: 1 | Warnings: 0 | Not probed: 0" in stdout
    # Exhausted critical timeouts are actionable.
    assert outputs.get("has_failures") == "true"
    assert outputs.get("unprobed") == "0"
    assert f"CRITICAL|Hung Host|timeout" in outputs.get("report", "")
    # Both UAs and every retry are charged to one source budget (3s here).
    assert secs < int(FAST["HC_SOURCE_BUDGET"]) + 5, f"one hung source took {secs:.1f}s"


def test_a_stalled_body_after_200_headers_is_a_timeout_not_ok(tmp_path, host):
    """curl exits 28 with -w %{http_code} = 200; the old probe scored that [OK]."""
    stdout, outputs, _ = _run(tmp_path, [f"Stalled Body|{host}/trickle|true"])
    assert "[OK]" not in stdout, stdout
    assert re.search(r"\[CRITICAL\] Stalled Body → timed out after \d+s", stdout), stdout
    assert f"CRITICAL|Stalled Body|timeout" in outputs["report"]


def test_browser_refusal_after_primary_timeout_reports_the_final_transport_failure(tmp_path):
    curl = tmp_path / "curl"
    curl.write_text(
        "#!/bin/sh\n"
        "ua=\"\"\n"
        "while [ \"$#\" -gt 0 ]; do\n"
        "  if [ \"$1\" = \"-A\" ]; then shift; ua=$1; fi\n"
        "  shift\n"
        "done\n"
        "printf '000'\n"
        "case \"$ua\" in Mozilla/*) exit 7 ;; *) exit 28 ;; esac\n"
    )
    curl.chmod(0o755)
    stdout, outputs, _ = _run(
        tmp_path,
        ["Critical|https://example.invalid/report|true"],
        env={"PATH": f"{tmp_path}:/usr/bin:/bin", "HC_SOURCE_BUDGET": "8", "HC_RETRY_DELAY": "0"},
    )
    assert "[CRITICAL] Critical" in stdout
    assert "timed out after" not in stdout
    assert "connection refused" in stdout
    assert "|connection refused" in outputs["report"]


def test_first_pass_reaches_the_other_55_sources_before_retrying(tmp_path, host):
    stdout, outputs, _ = _run(
        tmp_path,
        [f"Hung {n}|{host}/hang|true" for n in range(1, 6)]
        + [f"Later {n}|{host}/ok|true" for n in range(1, 56)],
        env={"HC_JOB_BUDGET": "5"},
    )
    assert "Total: 60 | OK: 55 | Critical Failures: 5 | Warnings: 0 | Not probed: 0" in stdout
    assert outputs["unprobed"] == "0"
    assert outputs["has_failures"] == "true"
    assert outputs["critical_reachable"] == "false"
    assert "OK|Later 55|200" in outputs["report"]


def test_rate_limited_sources_recover_with_serial_retries(tmp_path, host):
    stdout, outputs, _ = _run(
        tmp_path,
        [f"Limited {n}|{host}/limited/{n}|true" for n in range(6)],
        env={"HC_SOURCE_BUDGET": "10"},
    )
    assert "Total: 6 | OK: 6 | Critical Failures: 0 | Warnings: 0 | Not probed: 0" in stdout
    assert outputs["critical_reachable"] == "true"


def test_brackets_in_a_configured_url_are_probed_literally(tmp_path, host):
    _, outputs, _ = _run(tmp_path, [f"Literal URL|{host}/literal[1-5]|true"])
    assert "OK|Literal URL|200" in outputs["report"]


def test_when_the_job_budget_runs_out_the_rest_are_named_and_outputs_still_written(tmp_path, host):
    stdout, outputs, secs = _run(
        tmp_path,
        [f"Hung {n}|{host}/hang|true" for n in range(1, 13)] + [f"Last|{host}/ok|true"],
        env={"HC_JOB_BUDGET": "1"},
    )
    not_probed = re.findall(r"\[WARNING\] (.+?) → not probed: the 1s health-check budget ran out", stdout)
    assert not_probed and not_probed[-1] == "Last", stdout
    assert outputs.get("unprobed") == str(len(not_probed)), outputs
    assert int(outputs["unprobed"]) >= 3
    assert outputs.get("has_failures") == "true"
    assert outputs["critical_reachable"] == "false"
    assert 'CRITICAL|Last|' in outputs['report']
    assert "Health Check Summary" in stdout
    assert secs < 1 + 5, f"a 1s job budget took {secs:.1f}s"


# ── What the fix must not break ───────────────────────────────────────────


def test_healthy_sources_are_ok_and_fast(tmp_path, host):
    stdout, outputs, secs = _run(tmp_path, [f"S{n}|{host}/ok|true" for n in range(4)])
    assert stdout.count("[OK]") == 4, stdout
    assert outputs["has_failures"] == "false" and outputs["unprobed"] == "0"
    assert secs < 5


def test_a_gone_critical_url_still_pages(tmp_path, host):
    stdout, outputs, _ = _run(tmp_path, [f"Moved|{host}/gone|true"])
    assert "[CRITICAL] Moved → HTTP 404 (404)" in stdout, stdout
    assert host not in stdout
    assert outputs["has_failures"] == "true"


def test_a_refused_connection_is_actionable_and_distinct_from_a_timeout(tmp_path):
    import socket

    with socket.socket() as s:  # a port nothing listens on
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    stdout, outputs, secs = _run(tmp_path, [f"Down|http://127.0.0.1:{port}/|true"])
    assert "[CRITICAL] Down → HTTP 000 (connection refused)" in stdout, stdout
    assert outputs["has_failures"] == "true"
    assert secs < int(FAST["HC_SOURCE_BUDGET"]) + 5


def test_a_ua_block_is_still_retried_with_the_browser_ua(tmp_path, host):
    stdout, _, _ = _run(tmp_path, [f"WAF|{host}/waf|true"])
    assert "[OK]   WAF (200)" in stdout, stdout


def test_the_default_budgets_fit_inside_the_job_timeout():
    """Text check on the numbers, since the runs above use shrunk ones."""
    default = lambda name: int(re.search(rf"{name}=\$\{{{name}:-(\d+)\}}", HEALTHCHECK).group(1))
    job_cap = DOC["jobs"]["healthcheck"]["timeout-minutes"] * 60
    assert default("HC_JOB_BUDGET") + 30 <= job_cap
    assert default("HC_SOURCE_BUDGET") >= default("HC_ATTEMPT_MAX_TIME")
    # COB's HTML listings legitimately take 30-50s; one attempt must allow it.
    assert default("HC_ATTEMPT_MAX_TIME") >= 50


# ── The pipeline-failure issue must not vouch for a check that never ran ──

ISSUE_STEP = _step("notify", "Create issue on seeding/validation failure")


def _issue_body(**env) -> str:
    node = shutil.which("node")
    if node is None:
        pytest.fail("node is required to run the github-script step (it is on ubuntu-latest)")
    script = ISSUE_STEP["with"]["script"]
    assert "${{" not in script, "the issue script splices GitHub expressions again"
    harness = (
        "const github = {rest: {issues: {listForRepo:async () => ({data:[]}), create: async (a) => { console.log(JSON.stringify(a)); }}}};\n"
        "const context = {repo: {owner: 'o', repo: 'r'}, serverUrl: 'https://github.com', runId: 1, eventName: 'schedule'};\n"
        "const core = {summary:{addRaw(){return this},async write(){}},setFailed(){}};\n"
        "(async () => {\n" + script + "\n})().catch((e) => { console.error(e); process.exit(1); });\n"
    )
    import json
    values = {"PIPELINE_SEED_RESULT": "skipped", "PIPELINE_VALIDATE_RESULT": "failure", **env}
    needs = {key:{'result':'success','outputs':{}} for key in ('source_plan','migrate','seed','bootstrap','validate','revalidate','healthcheck')}
    needs['source_plan']['outputs']={'bootstrap':'false','domains':'["audits"]'}
    for key in ('seed','validate','revalidate'):
        needs[key]['result']=values.get(f'PIPELINE_{key.upper()}_RESULT','success')
    needs['healthcheck']={'result':values.get('HEALTHCHECK_RESULT',''), 'outputs':{
        'has_failures':values.get('HEALTHCHECK_HAS_FAILURES',''), 'unprobed':values.get('HEALTHCHECK_UNPROBED','')}}
    base = {'PIPELINE_NEEDS':json.dumps(needs),'PIPELINE_INPUTS':'{}','PIPELINE_RUN_ATTEMPT':'1'}
    proc = subprocess.run([node, "-e", harness], env=base, cwd=REPO, capture_output=True, text=True, timeout=30)
    assert proc.returncode == 0, proc.stderr
    return json.loads(proc.stdout.strip().splitlines()[-1])["body"]


def _health_line(body: str) -> str:
    return next(line for line in body.split("\n") if line.startswith("**Health Check:**"))


def test_the_issue_step_takes_its_inputs_from_the_job_results():
    env = ISSUE_STEP["env"]
    assert env['PIPELINE_NEEDS'] == '${{ toJSON(needs) }}'
    assert 'healthcheck' in DOC['jobs']['notify']['needs']


def test_a_cancelled_health_check_is_not_reported_as_all_reachable():
    """Run 36211613362: result=cancelled, outputs empty. Issue #229 said ✅."""
    line = _health_line(
        _issue_body(HEALTHCHECK_RESULT="cancelled", HEALTHCHECK_HAS_FAILURES="", HEALTHCHECK_UNPROBED="")
    )
    assert "did not finish (cancelled)" in line, line
    assert "✅" not in line


def test_a_partial_health_check_says_so():
    line = _health_line(
        _issue_body(HEALTHCHECK_RESULT="success", HEALTHCHECK_HAS_FAILURES="false", HEALTHCHECK_UNPROBED="3")
    )
    assert "3 source(s) not probed" in line and "✅" not in line, line


def test_a_complete_clean_health_check_is_still_green():
    line = _health_line(
        _issue_body(HEALTHCHECK_RESULT="success", HEALTHCHECK_HAS_FAILURES="false", HEALTHCHECK_UNPROBED="0")
    )
    assert line.startswith("**Health Check:** ✅"), line


def test_auto_close_needs_every_source_probed():
    cond = _step("notify", "Auto-close resolved health-check issues")["if"]
    assert "needs.healthcheck.outputs.unprobed == '0'" in cond, cond

# #294: critical retry exhaustion is actionable, not permanent "transience".
def test_exhausted_critical_timeout_pages_and_cannot_claim_recovery(tmp_path, host):
    _, outputs, _ = _run(tmp_path, [f'Critical|{host}/hang|true'])
    assert outputs['has_failures'] == 'true'
    assert outputs['critical_reachable'] == 'false'
    assert f'CRITICAL|Critical|timeout' in outputs['report']


def test_successful_critical_probe_is_a_recovery_control(tmp_path, host):
    _, outputs, _ = _run(tmp_path, [f'Critical|{host}/ok|true'])
    assert outputs['critical_reachable'] == 'true'


def test_large_editions_use_a_bounded_prefix_without_claiming_full_content(tmp_path,host):
    stdout,outputs,_=_run(tmp_path,[f'Large reviewed edition|{host}/large.pdf|true'])
    assert '[OK]   Large reviewed edition (206)' in stdout
    assert outputs['has_failures']=='false' and outputs['critical_reachable']=='true'


@pytest.mark.parametrize(('outcome', 'code', 'reachable'), [
    ('whole', '200', True), ('partial', '206', True),
    ('html', '422', False), ('wrong-type', '422', False), ('mislabeled', '422', False),
    ('empty', '422', False), ('redirect', '307', False),
])
def test_cbk_archive_health_requires_a_pdf_transport_prefix(tmp_path, host, outcome, code, reachable):
    from seeding.config import SeedingSettings
    from seeding.source_plan import SourcePlan, health_source_lines

    plan = SourcePlan(('debt_timeline',), False, False)
    inventory = health_source_lines(plan, SeedingSettings(cbk_statistical_bulletin_url=None))
    archive, = [line for line in inventory.splitlines() if line.startswith('debt_timeline CBK historical balances 2018-2022|')]
    fields = archive.split('|')
    fields[1] = f'{host}/cbk-archive/{outcome}.pdf'
    _, outputs, _ = _run(tmp_path, ['|'.join(fields)])
    severity = 'OK' if reachable else 'CRITICAL'
    assert outputs['report'].strip() == f'{severity}|{fields[0]}|{code}'
    assert outputs['has_failures'] == str(not reachable).lower()
    assert outputs['critical_reachable'] == str(reachable).lower()
    assert outputs['unprobed'] == '0'


def test_auto_close_requires_measured_critical_success():
    cond = _step('notify', 'Auto-close resolved health-check issues')['if']
    assert "needs.healthcheck.result == 'success'" in cond
    assert "needs.healthcheck.outputs.critical_reachable == 'true'" in cond

@pytest.mark.parametrize('verdict', ['', 'wat'])
def test_missing_or_malformed_health_verdict_is_not_success(verdict):
    line = _health_line(_issue_body(HEALTHCHECK_RESULT='success', HEALTHCHECK_HAS_FAILURES=verdict, HEALTHCHECK_UNPROBED='0'))
    assert 'Unknown' in line and '✅' not in line


def test_refresh_failure_is_in_the_failure_issue():
    body = _issue_body(PIPELINE_SEED_RESULT='success', PIPELINE_VALIDATE_RESULT='success', PIPELINE_REVALIDATE_RESULT='failure')
    assert 'Cache / page refresh' in next(line for line in body.splitlines() if line.startswith('**Failed Steps:**'))
    assert 'revalidate' in DOC['jobs']['notify']['needs']
    assert ISSUE_STEP['if'] == 'always()'
