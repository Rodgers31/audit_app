const assert = require('node:assert/strict');
const { test } = require('node:test');
const { reportIncidents } = require('./sentry_incidents.cjs');

const context = {
  repo: { owner: 'Rodgers31', repo: 'audit_app' }, ref: 'refs/heads/main', eventName: 'schedule',
};
const startAt = '2026-12-05T00:00:00Z';
const issue = {
  id: '165909250', shortId: 'AUDITGAVA-WEB-6', project: { slug: 'auditgava-web' },
  status: 'unresolved', level: 'error', type: 'error', count: '2',
  title: '@everyone PRIVATE_MESSAGE', firstSeen: '2026-12-05T03:39:33Z', lastSeen: '2026-12-05T04:02:34Z',
};
const event = {
  eventID: 'a'.repeat(32), message: 'PRIVATE_MESSAGE', user: { email: 'private@example.invalid' },
  tags: [
    { key: 'environment', value: 'production' }, { key: 'release', value: '8'.repeat(40) },
    { key: 'route', value: '/' }, { key: 'runtime', value: 'browser' },
  ],
  entries: [{ type: 'exception', data: { values: [{ type: 'TypeError', value: 'PRIVATE_STACK',
    stacktrace: { frames: [{ filename: './components/dashboard/MapWithDetailPanel.tsx', lineNo: 18 }] },
  }] } }],
};

function harness({ issues = [issue], latest = event, existing = [] } = {}) {
  const opened = [];
  const listForRepo = () => {};
  const github = {
    paginate(method, args) {
      assert.equal(method, listForRepo);
      assert.equal(args.state, 'all');
      return [...existing, ...opened.map(ticket => ({ ...ticket, user: { login: 'github-actions[bot]' } }))];
    },
    rest: { issues: { listForRepo, create: async ticket => { opened.push(ticket); } } },
  };
  const requests = [];
  const fetcher = async (url, options) => {
    const target = new URL(url);
    requests.push(target);
    assert.equal(target.origin, 'https://sentry.io');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer fixture-only');
    assert.equal(target.searchParams.get('environment'), 'production');
    return Response.json(target.pathname.includes('/events/') ? latest : issues);
  };
  const run = (overrides = {}) => reportIncidents({ github, context, fetcher, token: 'fixture-only', startAt, ...overrides });
  return { run, opened, requests };
}

test('opens one triage issue with safe production metadata and ignores the same group on subsequent runs', async () => {
  const { run, opened, requests } = harness();
  assert.equal(await run(), 1);
  assert.equal(await run(), 0);
  assert.equal(opened.length, 1);
  assert.equal(requests.filter(url => url.pathname.includes('/events/')).length, 1);
  assert.equal(opened[0].title, '[Sentry] AUDITGAVA-WEB-6 · TypeError');
  assert.match(opened[0].body, /\/issues\/165909250\//);
  assert.match(opened[0].body, /MapWithDetailPanel\.tsx#L18/);
  assert.match(opened[0].body, /Route `\/`/);
  assert.match(opened[0].body, /release|Release/);
  assert.doesNotMatch(opened[0].body, /PRIVATE_|private@example\.invalid|@everyone/);
});

test('skips historical, non-production, and unrecognized issues', async () => {
  const { run, opened } = harness({
    issues: [issue, { ...issue, id: '111', firstSeen: '2026-12-04T00:00:00Z' },
      { ...issue, id: '222', project: { slug: 'somewhere-else' } }],
    latest: { ...event, tags: [{ key: 'environment', value: 'preview' }] },
  });
  assert.equal(await run(), 0);
  assert.deepEqual(opened, []);
});

test('files a labeled synthetic check and recognizes its ticket after it is closed', async () => {
  const probe = { ...issue, id: '165988116', shortId: 'AUDITGAVA-WEB-7', type: 'default' };
  const latest = { ...event, entries: [], tags: [...event.tags, { key: 'auditgava_probe', value: 'incident-routing' }] };
  const { run, opened } = harness({ issues: [probe], latest });
  assert.equal(await run(), 1);
  assert.equal(opened[0].title, '[Monitoring test] AUDITGAVA-WEB-7 · Application error');
  assert.deepEqual(opened[0].labels, ['automated']);
  const closed = { ...opened[0], state: 'closed', user: { login: 'github-actions[bot]' } };
  assert.equal(await harness({ issues: [probe], latest, existing: [closed] }).run(), 0);
});

test('an ingestion phase ticket links its original Actions run and ignores unrecognized run values', async () => {
  const group = { ...issue, id: '166045141', shortId: 'AUDITGAVA-INGESTION-4', project: { slug: 'auditgava-ingestion' } };
  const tags = [...event.tags, { key: 'job_stage', value: 'page-cache-refresh' }, { key: 'job_run', value: '47565221519' }];
  const { run, opened } = harness({ issues: [group], latest: { ...event, tags } });
  assert.equal(await run(), 1);
  assert.equal(opened[0].title, '[Sentry] AUDITGAVA-INGESTION-4 · Vercel page cache refresh');
  assert.match(opened[0].body, /actions\/runs\/47565221519/);
  assert.match(opened[0].body, /Failed phase `Vercel page cache refresh`/);
  const unsafe = harness({ issues: [group], latest: { ...event,
    tags: [...tags, { key: 'job_run', value: '../../PRIVATE_PAYLOAD' }] } });
  assert.equal(await unsafe.run(), 1);
  assert.doesNotMatch(unsafe.opened[0].body, /PRIVATE_PAYLOAD|actions\/runs\//);
});

test('refuses to access production from a feature branch or with incomplete credentials', async () => {
  const { run, requests } = harness();
  await assert.rejects(run({ context: { ...context, ref: 'refs/heads/feature' } }), /main/);
  await assert.rejects(run({ token: '' }), /token/);
  await assert.rejects(run({ startAt: 'yesterday' }), /start time/);
  assert.deepEqual(requests, []);
});
