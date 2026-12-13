const assert = require('node:assert/strict');
const { test } = require('node:test');
const { reportNightlyPhases } = require('./nightly_phase_alerts.cjs');

const sha = 'a'.repeat(40);
const run = {
  id: 47465221517, workflow_id: 236444319, path: '.github/workflows/seed.yml', head_sha: sha,
  status: 'completed', conclusion: 'failure', run_attempt: 1, event: 'workflow_dispatch',
  actor: { id: 41898282 }, head_branch: `ingestion-release-${sha}`,
  repository: { full_name: 'Rodgers31/audit_app' }, head_repository: { full_name: 'Rodgers31/audit_app' },
};
const context = {
  repo: { owner: 'Rodgers31', repo: 'audit_app' }, ref: 'refs/heads/main', eventName: 'workflow_run',
  sha: 'b'.repeat(40), runId: 47565221519, payload: { workflow_run: run },
};
const dsn = 'https://' + '1'.repeat(32) + '@o4512532261175296.ingest.de.sentry.io/4512532278607952';
const cache = (api, pages) => ({ name: 'Refresh API Cache and Pages', conclusion: 'failure', steps: [
  { name: 'Invalidate the API\'s response caches', conclusion: api },
  { name: 'Revalidate the prerendered pages', conclusion: pages },
] });

function harness(jobs) {
  const events = [];
  const lookups = [];
  const github = { rest: { actions: { async listJobsForWorkflowRunAttempt(params) {
    lookups.push(params);
    return { data: { total_count: jobs.length, jobs } };
  } } } };
  const fetcher = async (url, request) => {
    assert.equal(url, 'https://o4512532261175296.ingest.de.sentry.io/api/4512532278607952/envelope/');
    assert.equal(request.redirect, 'error');
    const [header, item, event] = request.body.split('\n').map(JSON.parse);
    assert.equal(header.event_id, event.event_id);
    assert.equal(item.type, 'event');
    assert.equal(event.environment, 'production');
    assert.equal(event.level, 'error');
    events.push(event);
    return { ok: true };
  };
  return { events, lookups, report: (overrides = {}) => reportNightlyPhases({ github, context, dsn, fetcher, ...overrides }) };
}

test('an approved writer and a failed API refresh identify separate phases, with no page alert for a skipped step', async () => {
  const { events, lookups, report } = harness([
    { name: 'Seed Data Domains', conclusion: 'failure', logs: 'NEVER_COPY_LOGS' }, cache('failure', 'skipped'),
  ]);
  assert.deepEqual((await report()).map(x => x.phase), ['nightly-ingestion', 'api-cache-refresh']);
  assert.deepEqual(lookups, [{ owner: 'Rodgers31', repo: 'audit_app', run_id: run.id, attempt_number: 1, per_page: 100 }]);
  assert.ok(events.every(event => event.release === sha && event.tags.job_run === String(run.id)));
  assert.doesNotMatch(JSON.stringify(events), /probe|NEVER_COPY_LOGS/);
  assert.deepEqual(events[1].fingerprint, ['auditgava-nightly-phase', 'api-cache-refresh']);
});

test('a failed page refresh after a successful API refresh emits only the page phase', async () => {
  const { events, report } = harness([cache('success', 'failure')]);
  const [receipt] = await report();
  assert.equal(events.length, 1);
  assert.equal(receipt.phase, 'page-cache-refresh');
  assert.equal(events[0].tags.job_stage, receipt.phase);
});

test('a skipped refresh after ingestion or a completed refresh does not falsely alert', async () => {
  const { events, report } = harness([
    { name: 'Post-Run Summary', conclusion: 'failure' }, { name: 'Refresh API Cache and Pages', conclusion: 'skipped', steps: [] },
  ]);
  assert.deepEqual(await report(), []);
  assert.deepEqual(events, []);
});

test('manual probes send three stable, labeled test failures with no writer job lookup', async () => {
  const { events, lookups, report } = harness([]);
  const probeContext = { ...context, eventName: 'workflow_dispatch', payload: {} };
  const first = await report({ context: probeContext });
  assert.deepEqual(first.map(x => x.phase), ['nightly-ingestion', 'api-cache-refresh', 'page-cache-refresh']);
  assert.deepEqual(first, await report({ context: probeContext }));
  assert.equal(new Set(first.map(x => x.eventId)).size, 3);
  assert.ok(events.every(event => event.tags.auditgava_probe === 'incident-routing' && event.release === context.sha));
  assert.deepEqual(lookups, []);
});

test('a foreign source, manual writer, rerun or non-main observer cannot send production alerts', async () => {
  const { lookups, events, report } = harness([]);
  for (const override of [{ head_repository: { full_name: 'other/repo' } }, { actor: { id: 42 } }, { run_attempt: 2 }]) {
    assert.deepEqual(await report({ context: { ...context, payload: { workflow_run: { ...run, ...override } } } }), []);
  }
  await assert.rejects(report({ context: { ...context, ref: 'refs/heads/test' } }), /only on AuditGava main/);
  assert.deepEqual(lookups, []);
  assert.deepEqual(events, []);
});
