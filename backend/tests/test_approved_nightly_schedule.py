"""Exercise the actual workflow write gate, planner and GitHub API calls offline."""
import json
import re
import subprocess
from pathlib import Path

import pytest
import yaml

from seeding.source_plan import ADMIN_SOURCES, DAILY, WEEKLY, build_plan, environment_plan

ROOT = Path(__file__).resolve().parents[2]
APPROVED = 'a' * 40
TAG = f'refs/tags/ingestion-release-{APPROVED}'
MAIN = 'refs/heads/main'


@pytest.mark.parametrize(('ref', 'event', 'actor', 'cron', 'routing', 'enabled', 'sha', 'expected'), [
    (TAG, 'workflow_dispatch', 'github-actions[bot]', DAILY, 'true', 'true', APPROVED, True),
    (TAG, 'workflow_dispatch', 'github-actions[bot]', WEEKLY, 'true', 'true', APPROVED, True),
    (TAG, 'workflow_dispatch', 'github-actions[bot]', DAILY, 'true', 'true', 'b' * 40, False),
    (TAG, 'workflow_dispatch', 'github-actions[bot]', DAILY, 'true', 'false', APPROVED, False),
    (TAG, 'workflow_dispatch', 'github-actions[bot]', DAILY, 'false', 'true', APPROVED, False),
    (TAG, 'workflow_dispatch', 'github-actions[bot]', 'invalid', 'true', 'true', APPROVED, False),
    (TAG, 'workflow_dispatch', 'github-actions[bot]', '', 'true', 'true', APPROVED, False),
    (TAG, 'workflow_dispatch', 'owner', DAILY, 'true', 'true', APPROVED, False),
    (MAIN, 'workflow_dispatch', 'owner', WEEKLY, 'true', 'true', APPROVED, False),
    (MAIN, 'workflow_dispatch', 'owner', '', 'true', 'false', APPROVED, True),
    (MAIN, 'schedule', 'owner', '', 'false', 'true', APPROVED, True),
    (MAIN, 'schedule', 'owner', '', 'false', 'true', 'b' * 40, False),
    (MAIN, 'schedule', 'owner', '', 'true', 'true', APPROVED, False),
])
def test_write_gate(ref, event, actor, cron, routing, enabled, sha, expected):
    workflow = yaml.safe_load((ROOT / '.github/workflows/seed.yml').read_text())
    command = workflow['jobs']['migrate']['steps'][0]['run']
    env = {
        'REPOSITORY': 'Rodgers31/audit_app', 'APPROVED_SHA': APPROVED,
        'DISPATCH_REF': ref, 'DISPATCH_SHA': sha, 'DISPATCH_EVENT': event,
        'DISPATCH_ACTOR': actor, 'NIGHTLY_ENABLED': enabled,
        'APPROVED_SCHEDULE_ROUTING': routing, 'SEED_PLAN_ROUTED_CRON': cron,
        'ROUTED_VALIDATION': 'true',
    }
    result = subprocess.run(['bash', '-e', '-c', command], env=env, capture_output=True, text=True)
    assert (result.returncode == 0) is expected, result.stdout + result.stderr


# ── One source, asked for on the admin page ──────────────────────────────────

RUN = '7d8f2a10-3b5c-4e6f-8a9b-0c1d2e3f4a5b'
ASKED = {
    'REPOSITORY': 'Rodgers31/audit_app', 'APPROVED_SHA': APPROVED, 'DISPATCH_REF': TAG, 'DISPATCH_SHA': APPROVED,
    'DISPATCH_EVENT': 'workflow_dispatch', 'DISPATCH_ACTOR': 'Rodgers31', 'DISPATCH_ATTEMPT': '1',
    'DISPATCH_MONITOR': 'false', 'NIGHTLY_ENABLED': 'true', 'APPROVED_SCHEDULE_ROUTING': 'true',
    'ROUTED_VALIDATION': 'false', 'SEED_PLAN_ADMIN_RUN': RUN, 'SEED_PLAN_ROUTED_CRON': '',
    'SEED_PLAN_DOMAIN': 'counties_budget', 'SEED_PLAN_DRY_RUN': 'true', 'SEED_PLAN_BOOTSTRAP': 'false',
    'SEED_PLAN_AUDITS_REVIEW': '', 'SEED_PLAN_AUDITS_SOURCE_ACCEPTANCE': '',
    'SEED_PLAN_REACQUIRE_PENDING_BILLS_PDF': 'false',
}
LOAD = {'SEED_PLAN_DRY_RUN': 'false', 'ROUTED_VALIDATION': 'true'}


def write_gate(**changed):
    workflow = yaml.safe_load((ROOT / '.github/workflows/seed.yml').read_text())
    command = workflow['jobs']['migrate']['steps'][0]['run']
    return subprocess.run(['bash', '-e', '-c', command], env={**ASKED, **changed}, capture_output=True, text=True)


@pytest.mark.parametrize('source', ADMIN_SOURCES)
def test_the_gate_lets_the_admin_page_read_each_source(source):
    assert write_gate(SEED_PLAN_DOMAIN=source).returncode == 0
    assert write_gate(SEED_PLAN_DOMAIN=source, **LOAD).returncode == 0


def test_the_gate_lets_the_admin_page_start_the_whole_load():
    """The night's own load, started earlier. It is never tried, and never with a repair."""
    assert write_gate(SEED_PLAN_DOMAIN='all', **LOAD).returncode == 0


REPAIR, REPORTS = {'SEED_PLAN_AUDITS_REVIEW': 'oag-2542-20261026'}, \
    {'SEED_PLAN_AUDITS_SOURCE_ACCEPTANCE': 'oag-combined-catalogue-20261101'}
NIGHT = {'SEED_PLAN_ROUTED_CRON': DAILY, 'SEED_PLAN_DOMAIN': 'all', **LOAD}


@pytest.mark.parametrize('changed', [
    pytest.param({'DISPATCH_SHA': 'b' * 40}, id='another commit'),
    pytest.param({'DISPATCH_REF': 'refs/tags/ingestion-release-' + 'b' * 40}, id='the tag of another release'),
    pytest.param({'DISPATCH_REF': 'refs/tags/v1'}, id='another tag'),
    pytest.param({'DISPATCH_REF': MAIN}, id='main'),
    pytest.param({'DISPATCH_REF': MAIN, 'DISPATCH_EVENT': 'schedule', 'APPROVED_SCHEDULE_ROUTING': 'false'},
                 id='the timer of main'),
    pytest.param({'DISPATCH_EVENT': 'repository_dispatch'}, id='another event'),
    pytest.param({'REPOSITORY': 'someone/audit_app'}, id='another repository'),
    pytest.param({'SEED_PLAN_DOMAIN': 'all'}, id='a try of every source'),
    pytest.param({'SEED_PLAN_DOMAIN': 'all', **LOAD, 'ROUTED_VALIDATION': 'false'}, id='every source without the checks'),
    pytest.param({'SEED_PLAN_DOMAIN': 'all', **LOAD, 'SEED_PLAN_BOOTSTRAP': 'true'}, id='every source with the weekly base data'),
    pytest.param({'SEED_PLAN_DOMAIN': 'all', **LOAD, 'DISPATCH_ACTOR': 'github-actions[bot]'}, id='every source, by the bot'),
    pytest.param({'SEED_PLAN_DOMAIN': 'all', **LOAD, 'DISPATCH_REF': MAIN}, id='every source, from main'),
    pytest.param({'SEED_PLAN_DOMAIN': 'all', **LOAD, 'SEED_PLAN_ADMIN_RUN': ''}, id='every source with no id'),
    pytest.param({'SEED_PLAN_DOMAIN': 'all', **LOAD, 'SEED_PLAN_ADMIN_RUN': 'yes'}, id='every source with a word for an id'),
    pytest.param({'SEED_PLAN_DOMAIN': 'all', **LOAD, 'DISPATCH_SHA': 'b' * 40}, id='every source, of another commit'),
    pytest.param({'SEED_PLAN_DOMAIN': ''}, id='no source'),
    pytest.param({'SEED_PLAN_DOMAIN': 'county_borrowing'}, id='a source the page does not have'),
    pytest.param({'SEED_PLAN_DOMAIN': 'new_reports', **LOAD}, id='a new report, as a load'),
    pytest.param({'SEED_PLAN_DOMAIN': 'audits counties_budget'}, id='two sources'),
    pytest.param({'SEED_PLAN_DOMAIN': 'all', **LOAD, **REPAIR}, id='every source with a repair'),
    pytest.param({'SEED_PLAN_DOMAIN': 'all', **LOAD, **REPORTS}, id='every source with the reviewed audit reports'),
    pytest.param({'SEED_PLAN_DOMAIN': 'all', **LOAD, 'SEED_PLAN_REACQUIRE_PENDING_BILLS_PDF': 'true'},
                 id='every source with the fresh download'),
    pytest.param({'SEED_PLAN_DOMAIN': 'audits', **REPAIR}, id='the audit repair'),
    pytest.param({'SEED_PLAN_DOMAIN': 'audits', **REPORTS}, id='the reviewed audit reports'),
    pytest.param({'SEED_PLAN_DOMAIN': 'pending_bills', 'SEED_PLAN_REACQUIRE_PENDING_BILLS_PDF': 'true'},
                 id='the fresh download'),
    pytest.param({'SEED_PLAN_BOOTSTRAP': 'true'}, id='the weekly base data'),
    pytest.param({'SEED_PLAN_ADMIN_RUN': ''}, id='no id'),
    pytest.param({'SEED_PLAN_ADMIN_RUN': 'yes'}, id='a word for an id'),
    pytest.param({'SEED_PLAN_ADMIN_RUN': RUN.upper()}, id='an id in capitals'),
    pytest.param({'SEED_PLAN_ADMIN_RUN': RUN + '\n'}, id='an id with a line end'),
    pytest.param({'SEED_PLAN_ADMIN_RUN': RUN.replace('-4e6f', '-1e6f')}, id='another kind of id'),
    pytest.param({'SEED_PLAN_ADMIN_RUN': 'x' + RUN}, id='an id with something before it'),
    pytest.param({**NIGHT, 'SEED_PLAN_ADMIN_RUN': ''}, id='the night, started by a person'),
    pytest.param(NIGHT, id='the night, started by a person, with an id'),
    pytest.param({**NIGHT, 'DISPATCH_ACTOR': 'github-actions[bot]'}, id='the night, started by the bot, with an id'),
    pytest.param({'SEED_PLAN_ROUTED_CRON': DAILY}, id='one source at the hour of the night'),
    pytest.param({'DISPATCH_ACTOR': 'github-actions[bot]'}, id='the bot'),
    pytest.param({'DISPATCH_ACTOR': 'someone'}, id='somebody else'),
    pytest.param({'DISPATCH_MONITOR': 'true'}, id='the alarm of the night'),
    pytest.param({'DISPATCH_ATTEMPT': '2'}, id='the same run again'),
    pytest.param({'SEED_PLAN_DRY_RUN': 'false'}, id='a load without the checks'),
    pytest.param({'ROUTED_VALIDATION': 'true'}, id='a try with the checks of a load'),
    pytest.param({'SEED_PLAN_DRY_RUN': ''}, id='neither a try nor a load'),
    pytest.param({'NIGHTLY_ENABLED': 'false'}, id='loads switched off'),
    pytest.param({'APPROVED_SCHEDULE_ROUTING': 'false'}, id='the approved release not in use'),
])
def test_the_gate_refuses_everything_else_from_the_admin_page(changed):
    assert write_gate(**changed).returncode != 0


def test_the_lists_of_sources_agree():
    """The gate runs before any code is checked out, so it carries its own list. So does the tool after it."""
    gate = yaml.safe_load((ROOT / '.github/workflows/seed.yml').read_text())['jobs']['migrate']['steps'][0]['run']
    listed = re.search(r'case "\$SEED_PLAN_DOMAIN" in\n([^)]+)\)', gate)
    assert sorted(re.findall(r'[a-z_]+', listed[1])) == sorted(ADMIN_SOURCES)
    tool = (ROOT / 'tools/nightly_acceptance_20261105/hosted_parser.py').read_text()
    listed = re.search(r"ADMIN_SOURCES = frozenset\(([^)]+)\.split\(\)\)", tool)
    assert sorted(re.findall(r'[a-z_]+', listed[1])) == sorted(ADMIN_SOURCES)


@pytest.mark.parametrize('cron', [DAILY, WEEKLY])
def test_routed_plan_preserves_daily_and_weekly_opt_in_semantics(monkeypatch, cron):
    for key in ('SEED_PLAN_DRY_RUN', 'SEED_PLAN_BOOTSTRAP', 'SEED_PLAN_AUDITS_REVIEW',
                'SEED_PLAN_AUDITS_SOURCE_ACCEPTANCE', 'SEED_PLAN_REACQUIRE_PENDING_BILLS_PDF',
                'SEED_CRA_INGESTION_ENABLED', 'SEED_OPENDATA_INGESTION_ENABLED',
                'SEED_KNBS_RELEASE_DISCOVERY_ENABLED', 'SEED_PLAN_SCHEDULE'):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv('SEED_PLAN_EVENT', 'workflow_dispatch')
    monkeypatch.setenv('SEED_PLAN_ROUTED_CRON', cron)
    monkeypatch.setenv('SEED_PLAN_DOMAIN', 'all')
    monkeypatch.setenv('SEED_COUNTY_BORROWING_INGESTION_ENABLED', 'true')
    expected = build_plan(event='schedule', schedule=cron, domain='', dry_run='false',
                          cra='false', opendata='false', discovery='false', county_borrowing='true')
    assert environment_plan() == expected
    monkeypatch.setenv('SEED_PLAN_DOMAIN', 'audits')
    with pytest.raises(ValueError, match='Unsupported scheduled source plan'):
        environment_plan()


@pytest.mark.parametrize(('event', 'routing', 'asked', 'starts'), [
    ('schedule', 'true', None, 'Skipped on purpose'),
    ('schedule', 'false', None, 'Database Seeding & Data Refresh'),
    ('schedule', None, None, 'Database Seeding & Data Refresh'),
    ('workflow_dispatch', 'true', '', 'Database Seeding & Data Refresh'),
    # The id is in the name, so a run whose answer we lost can be found again.
    ('workflow_dispatch', 'true', RUN, f'Asked for on the admin page: {RUN}'),
])
def test_each_run_is_named_for_what_it_is(event, routing, asked, starts):
    """The stand-in's grey "skipped" was read as a failed night on 28 December 2026."""
    text = (ROOT / '.github/workflows/seed.yml').read_text()
    workflow = yaml.safe_load(text)
    expression = workflow['run-name'].removeprefix('${{').removesuffix('}}')
    # GitHub allows no other context here, and refuses the whole file if one is used.
    assert set(re.findall(r'\b(\w+)\.\w', re.sub(r"'[^']*'", '', expression))) <= {'github', 'inputs', 'vars'}
    # These operators mean the same in GitHub's expressions and in JavaScript.
    script = f'const format=(t,a)=>t.replace("{{0}}",a),inputs={json.dumps({"admin_run": asked})};' \
             f'const github={json.dumps({"event_name": event})},' \
             f'vars={json.dumps({"INGESTION_APPROVED_TAG_SCHEDULE_ENABLED": routing or ""})};console.log({expression})'
    name = subprocess.run(['node', '-e', script], capture_output=True, text=True, check=True).stdout.strip()
    assert name.startswith(starts)
    assert starts != workflow['name'] or name == workflow['name']


def test_scheduler_dispatches_the_verified_tag_even_when_main_has_advanced():
    script = ROOT / '.github/scripts/dispatch-approved-nightly.cjs'
    dispatcher = yaml.safe_load((ROOT / '.github/workflows/ingestion-schedule.yml').read_text())
    script_step = dispatcher['jobs']['dispatch']['steps'][-1]['with']['script']
    assert 'dispatch(github, context, process.env.APPROVED_SHA, process.env.GITHUB_RUN_ATTEMPT)' in script_step
    result = subprocess.run(['node', '-e', """
const assert = require('node:assert/strict');
const dispatch = require(process.argv[1]);
const pin = 'a'.repeat(40);
const tag = 'ingestion-release-' + pin;
let posts = 0;
let reads = 0;
let capabilityReads = 0;
let expectedInputs;
const workflowPath = '.github/workflows/seed.yml';
const currentSource = require('node:fs').readFileSync(workflowPath, 'utf8');
let pinnedSource = currentSource;
const context = { eventName: 'schedule', ref: 'refs/heads/main',
  sha: 'b'.repeat(40), runId: 123, repo: { owner: 'Rodgers31', repo: 'audit_app' },
  payload: { schedule: '0 3 * * 0' } };
const child = { id: 456, event: 'workflow_dispatch', head_sha: pin };
const github = { rest: {
  git: { getRef: async ({ref}) => {
    assert.equal(ref, 'tags/' + tag);
    return { data: {ref: 'refs/tags/' + tag, object: {type: 'commit', sha: pin}} };
  }},
  repos: { getContent: async args => {
    capabilityReads++;
    const {request, ...selector} = args;
    assert.deepEqual(selector, { owner: 'Rodgers31', repo: 'audit_app', path: workflowPath, ref: pin });
    assert.ok(request.signal instanceof AbortSignal);
    if (pinnedSource === null) throw Error('mock read failed');
    return {data: {type: 'file', path: workflowPath, encoding: 'base64',
      content: Buffer.from(pinnedSource).toString('base64')}};
  }},
  actions: { getWorkflowRun: async ({run_id}) => {
    assert.equal(run_id, child.id);
    reads++;
    return { data: child };
  }},
}, request: async (method, params) => {
    posts++;
    assert.equal(method, 'POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches');
    assert.equal(params.workflow_id, 'seed.yml');
    assert.equal(params.ref, tag);
    assert.deepEqual(params.inputs, expectedInputs);
    assert.equal(params.return_run_details, true);
    return { status: 200, data: {workflow_run_id: child.id} };
}};
(async () => {
  const oldInputs = {approved_schedule: '0 3 * * 0'};
  const oldSource = currentSource.replace(/^      approved_monitor:.*$/m, '');
  assert.notEqual(oldSource, currentSource);
  for (const [attempt, source, expectMonitor] of [
    ['1', currentSource, true], ['2', currentSource, false],
    ['1', oldSource, false], ['1', null, false],
  ]) {
    pinnedSource = source;
    expectedInputs = expectMonitor ? {...oldInputs, approved_monitor: 'true'} : oldInputs;
    assert.equal(await dispatch(github, context, pin, attempt), child.id);
  }
  assert.equal(posts, 4);
  assert.equal(reads, 4);
  assert.equal(capabilityReads, 3);
  github.rest.git.getRef = async () => ({data: {
    ref: 'refs/tags/' + tag, object: {type: 'commit', sha: context.sha} }});
  await assert.rejects(dispatch(github, context, pin), /release tag/);
  await assert.rejects(dispatch(github, context, 'wrong'), /approved release/);
  await assert.rejects(dispatch(github, {...context, eventName: 'workflow_dispatch'}, pin), /schedule context/);
  assert.equal(posts, 4);
  console.log(JSON.stringify({posts, reads}));
})().catch(error => { console.error(error); process.exitCode = 1; });
""", str(script)], cwd=ROOT, capture_output=True, text=True)
    assert result.returncode == 0, result.stdout + result.stderr
    assert json.loads(result.stdout) == {'posts': 4, 'reads': 4}


@pytest.mark.parametrize('scenario', [
    'transient', 'last_attempt', 'persistent', 'missing_response', 'string_status',
    'malformed_body', 'forbidden', 'rate_limit', 'server_error', 'timeout',
    'mismatch_id', 'mismatch_sha', 'mismatch_event', 'missing_data',
    'bad_dispatch_reply', 'dispatch_rejected',
])
def test_dispatched_child_readback_retries_only_genuine_absence(scenario):
    script = ROOT / '.github/scripts/dispatch-approved-nightly.cjs'
    result = subprocess.run(['node', '-e', """
const assert = require('node:assert/strict');
const timers = require('node:timers/promises');
const pauses = [];
const timeouts = [];
timers.setTimeout = async delay => { pauses.push(delay); };
const timeout = AbortSignal.timeout;
AbortSignal.timeout = ms => { timeouts.push(ms); return timeout(ms); };
const dispatch = require(process.argv[1]);
const scenario = process.argv[2];
const pin = 'a'.repeat(40);
const tag = 'ingestion-release-' + pin;
const child = { id: 456, head_sha: pin, event: 'workflow_dispatch' };
const context = {
  eventName: 'schedule', ref: 'refs/heads/main', repo: {owner: 'Rodgers31', repo: 'audit_app'},
  payload: {schedule: '0 3 * * 0'},
};
const notFound = Object.assign(new Error('Not Found'), {
  status: 404, response: {status: 404, data: {message: 'Not Found', status: '404'}},
});
const statusError = code => Object.assign(new Error('HTTP ' + code), {
  status: code, response: {status: code, data: {message: 'HTTP ' + code}},
});
let posts = 0;
let reads = 0;
const actions = {
  getWorkflowRun: async ({owner, repo, run_id, request}) => {
    reads++;
    assert.ok(request.signal instanceof AbortSignal);
    assert.deepEqual({owner, repo, run_id}, {owner: 'Rodgers31', repo: 'audit_app', run_id: child.id});
    if (scenario === 'persistent' || (scenario === 'last_attempt' && reads <= 3) ||
        ((scenario === 'transient' || scenario === 'mismatch_sha') && reads === 1)) throw notFound;
    if (scenario === 'missing_response') throw Object.assign(new Error('Missing response'), {status: 404});
    if (scenario === 'string_status') throw Object.assign(new Error('String status'), {
      status: '404', response: notFound.response,
    });
    if (scenario === 'malformed_body') throw Object.assign(new Error('Malformed body'), {
      status: 404, response: {status: 404, data: '<html>Not Found</html>'},
    });
    if (scenario === 'forbidden') throw statusError(403);
    if (scenario === 'rate_limit') throw statusError(429);
    if (scenario === 'server_error') throw statusError(503);
    if (scenario === 'timeout') throw new DOMException('Read timed out', 'TimeoutError');
    if (scenario === 'missing_data') return {};
    const mismatches = {
      mismatch_id: {id: 457}, mismatch_sha: {head_sha: 'b'.repeat(40)}, mismatch_event: {event: 'schedule'},
    };
    return {data: {...child, ...mismatches[scenario]}};
  },
};
const github = {rest: {git: {getRef: async () => ({data: {
  ref: 'refs/tags/' + tag, object: {type: 'commit', sha: pin},
}})}, actions}, request: async (method, params) => {
  posts++;
  assert.equal(method, 'POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches');
  assert.equal(params.workflow_id, 'seed.yml');
  assert.equal(params.ref, tag);
  if (scenario === 'dispatch_rejected') throw notFound;
  if (scenario === 'bad_dispatch_reply') return {status: 200, data: {workflow_run_id: '456'}};
  return {status: 200, data: {workflow_run_id: child.id}};
}};
(async () => {
  const run = dispatch(github, context, pin, '2');
  if (scenario === 'transient' || scenario === 'last_attempt') {
    assert.equal(await run, child.id);
  } else if (scenario === 'persistent') {
    await assert.rejects(run, /writer run 456.*Check Actions before dispatching again/);
  } else if (scenario.startsWith('mismatch') || scenario === 'missing_data') {
    await assert.rejects(run, /exact approved writer revision/);
  } else if (scenario === 'bad_dispatch_reply') {
    await assert.rejects(run, /did not return a writer run ID/);
  } else {
    await assert.rejects(run);
  }
  const expectedPauses = ['persistent', 'last_attempt'].includes(scenario) ? [1000, 2000, 4000] :
    ['transient', 'mismatch_sha'].includes(scenario) ? [1000] : [];
  assert.equal(posts, 1);
  assert.deepEqual(pauses, expectedPauses);
  assert.equal(reads, ['bad_dispatch_reply', 'dispatch_rejected'].includes(scenario) ? 0 : expectedPauses.length + 1);
  assert.deepEqual(timeouts, Array(reads).fill(5000));
})().catch(error => { console.error(error); process.exitCode = 1; });
""", str(script), scenario], cwd=ROOT, capture_output=True, text=True, timeout=10)
    assert result.returncode == 0, result.stdout + result.stderr
