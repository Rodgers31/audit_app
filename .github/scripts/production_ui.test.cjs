const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { checks, readSmokeReport, reportIssue } = require('./production_ui.cjs');

function runResult(status) {
  return { status, attachments: [{ name: 'anonymous-browser-ready' }] };
}

function browserReport(overrides = {}) {
  const specs = [...checks.keys()].map(title => ({
    title,
    tests: [{
      expectedStatus: 'passed',
      results: [runResult('passed')],
      status: 'expected',
      ...overrides[title],
    }],
  }));
  return { errors: [], suites: [{ specs }], stats: {
    expected: specs.filter(spec => spec.tests[0].status === 'expected').length,
    unexpected: specs.filter(spec => spec.tests[0].status === 'unexpected').length,
    flaky: specs.filter(spec => spec.tests[0].status === 'flaky').length,
    skipped: 0,
  } };
}

test('distinguishes confirmed failures, retries and healthy checks', () => {
  assert.deepEqual(readSmokeReport(browserReport()), { failed: [], flaky: [] });
  assert.deepEqual(readSmokeReport(browserReport({
    'audit-headline': { status: 'unexpected', results: [runResult('failed'), runResult('timedOut')] },
    'page:/about': { status: 'flaky', results: [runResult('failed'), runResult('passed')] },
  })), { failed: ['audit-headline'], flaky: ['page:/about'] });
});

test('CLI logs only allowlisted retry IDs from a complete report', t => {
  const dir = mkdtempSync(join(tmpdir(), 'production-ui-retries-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const reportPath = join(dir, 'results.json');
  const outputPath = join(dir, 'github-output');
  const retry = {
    status: 'flaky',
    results: [{
      ...runResult('failed'),
      errors: [{ message: 'https://fixture.invalid/member/fixture-body' }],
    }, runResult('passed')],
  };
  writeFileSync(reportPath, JSON.stringify(browserReport({
    'page:/about': retry,
    'government-disclosure': retry,
  })));
  const run = spawnSync(process.execPath, [require.resolve('./production_ui.cjs'), reportPath, '0'], {
    encoding: 'utf8',
    env: { GITHUB_OUTPUT: outputPath },
  });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, '');
  assert.deepEqual(run.stdout.trim().split('\n'), [
    `Production UI checks: ${checks.size - 2} passed, 0 failed, 2 passed on retry.`,
    'Production UI check IDs passed on retry: ["government-disclosure","page:/about"]',
  ]);
  assert.equal(readFileSync(outputPath, 'utf8'),
    'conclusion={"failed":[],"flaky":["government-disclosure","page:/about"]}\n');
});

test('refuses incomplete, skipped, startup and out-of-inventory results', () => {
  const report = browserReport();
  report.suites[0].specs.pop();
  assert.throws(() => readSmokeReport(report), /incomplete/);
  assert.throws(() => readSmokeReport(browserReport({
    'page:/about': { expectedStatus: 'skipped', results: [{ status: 'skipped' }] },
  })), /ready anonymous browser/);
  assert.throws(() => readSmokeReport(browserReport({
    'audit-headline': { status: 'unexpected', results: [{ status: 'failed' }, { status: 'failed' }] },
  })), /ready anonymous browser/);
  const unknown = browserReport();
  unknown.suites[0].specs[0].title = 'untrusted title';
  assert.throws(() => readSmokeReport(unknown), /unknown or duplicate/);
});

const context = {
  repo: { owner: 'Rodgers31', repo: 'audit_app' },
  ref: 'refs/heads/main',
  eventName: 'schedule',
  runId: 100,
  sha: 'a'.repeat(40),
};

test('creates one incident, updates it, and closes it after a clean full run', async () => {
  let issued;
  const github = {
    paginate: async () => [
      { ...issued, user: { login: 'arbitrary-user' }, number: 19 },
      ...(issued ? [issued] : []),
    ],
    rest: { issues: {
      listForRepo: () => undefined,
      create: async ({ title, body, labels }) => {
        assert.equal(issued, undefined);
        assert.deepEqual(labels, ['bug', 'automated']);
        issued = { number: 43, title, body, user: { login: 'github-actions[bot]' } };
      },
      update: async ({ issue_number, body, state }) => {
        assert.equal(issue_number, issued.number);
        issued = { ...issued, body, state };
      },
    } },
  };
  await reportIssue({ github, context, conclusion: { failed: ['audit-headline'], flaky: [] } });
  assert.match(issued.body, /public audit summary API/);
  assert.match(issued.body, /actions\/runs\/100/);
  await reportIssue({ github, context: { ...context, runId: 200 }, conclusion: { failed: ['page:/about'], flaky: [] } });
  assert.match(issued.body, /actions\/runs\/200/);
  assert.doesNotMatch(issued.body, /audit-headline/);
  await reportIssue({ github, context, conclusion: { failed: [], flaky: ['audit-headline'] } });
  assert.equal(issued.state, undefined);
  await reportIssue({ github, context: { ...context, runId: 300 }, conclusion: { failed: [], flaky: [] } });
  assert.equal(issued.state, 'closed');
  assert.match(issued.body, /Recovery run and evidence.*actions\/runs\/300/);
});

test('rejects unknown check IDs and execution from pull requests before any issue call', async () => {
  const conclusion = { failed: ['anything from a browser response'], flaky: [] };
  await assert.rejects(reportIssue({ context, conclusion }), /invalid checks/);
  await assert.rejects(reportIssue({
    context: { ...context, eventName: 'pull_request' },
    conclusion: { failed: ['audit-headline'], flaky: [] },
  }), /main monitoring workflow/);
});
