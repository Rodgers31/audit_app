const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { phaseNames } = require('./nightly_phase_alerts.cjs');

const repository = 'Rodgers31/audit_app';
const sentryApi = 'https://sentry.io/api/0/organizations/audit-gava';
const projects = {
  'auditgava-web': '4512532278411344',
  'auditgava-api': '4512532278542416',
  'auditgava-ingestion': '4512532278607952',
};
const publicRoutes = new Set(require('../../frontend/e2e/route-coverage.json')
  .filter(route => route.access === 'public').map(({ route }) => route));
const errorTypes = new Set(['Error', 'TypeError', 'RuntimeError', 'ReferenceError', 'RangeError',
  'SyntaxError', 'ValueError', 'HTTPException', 'TimeoutError', 'OperationalError', 'AxiosError', 'ChunkLoadError']);
const runtimes = new Set(['browser', 'node', 'edge']);
const marker = id => `<!-- auditgava-sentry-incident:${id} -->`;
const utcTime = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(value)
  ? Date.parse(value) : NaN;

async function recentIssues(read, startAt) {
  const parameters = new URLSearchParams({ environment: 'production', statsPeriod: '7d', sort: 'new',
    query: 'is:unresolved', per_page: '100' });
  for (const projectId of Object.values(projects)) parameters.append('project', projectId);
  const issues = [];
  for (let page = 0; page < 10; page += 1) {
    const { body, links } = await read('issues', parameters);
    if (!Array.isArray(body)) throw new Error('Sentry returned an invalid issue list.');
    issues.push(...body.filter(issue => utcTime(issue?.firstSeen) >= startAt));
    // Follow only Sentry's opaque cursor against the already constrained URL.
    const nextPage = links.split(',').find(link => /rel="next"/.test(link) && /results="true"/.test(link));
    if (!nextPage || body.some(issue => utcTime(issue?.firstSeen) < startAt)) return issues;
    const cursor = nextPage.match(/cursor="([0-9:-]+)"/)?.[1];
    if (!cursor || cursor === parameters.get('cursor')) throw new Error('Sentry returned an invalid issue cursor.');
    parameters.set('cursor', cursor);
  }
  throw new Error('Sentry issue listing exceeded its page budget.');
}

function ticketFor(issue, event) {
  const tags = new Map(event.tags?.map(({ key, value }) => [key, value]));
  if (tags.get('environment') !== 'production') return null;
  const sha = tags.get('release');
  const release = /^[0-9a-f]{40}$/.test(sha) ? sha : null;
  const route = tags.get('route');
  const runtime = tags.get('runtime');
  const sample = /^[0-9a-f]{32}$/.test(event.eventID) ? event.eventID : null;
  const permalink = `https://audit-gava.sentry.io/issues/${issue.id}/`;
  const exception = event.entries?.find(entry => entry.type === 'exception')?.data?.values?.at(-1);
  const ingestion = issue.project.slug === 'auditgava-ingestion';
  const stage = tags.get('job_stage');
  const phase = ingestion && Object.hasOwn(phaseNames, stage) ? phaseNames[stage] : null;
  const runId = tags.get('job_run');
  const errorType = phase || (errorTypes.has(exception?.type) ? exception.type :
    ingestion ? 'Scheduled job failure' : 'Application error');
  const probe = tags.get('auditgava_probe') === 'incident-routing';
  const frames = exception?.stacktrace?.frames ?? [];
  // Only link to existing public source paths. Never copy raw strings from Sentry.
  const frame = release && frames.findLast(({ filename, lineNo }) =>
    /^\.\/(?:app|components|lib|src)\/(?:[\w()[\]-]+\/)*[\w.-]+\.[jt]sx?$/.test(filename) &&
    Number.isSafeInteger(lineNo) && lineNo > 0 && lineNo < 100000 &&
    existsSync(join(__dirname, '../../frontend', filename)));
  const lines = [marker(issue.id), '', probe
    ? 'This is a synthetic production alert and ticket-routing check.'
    : 'A new production issue was recorded by Sentry.', '',
    `- Project \`${issue.project.slug}\``,
    `- Issue group \`${issue.shortId}\``,
    `- First seen \`${new Date(utcTime(issue.firstSeen)).toISOString()}\` UTC`,
  ];
  if (Number.isFinite(utcTime(issue.lastSeen))) lines.push(`- Most recent event \`${new Date(utcTime(issue.lastSeen)).toISOString()}\` UTC`);
  if (/^\d{1,12}$/.test(issue.count)) lines.push(`- Occurrences at filing \`${issue.count}\``);
  if (runtimes.has(runtime)) lines.push(`- Runtime \`${runtime}\``);
  if (publicRoutes.has(route)) lines.push(`- Route \`${route}\``);
  if (phase) lines.push(`- Failed phase \`${phase}\``);
  if (phase && /^[1-9][0-9]{0,17}$/.test(runId)) lines.push(`- [GitHub Actions run](https://github.com/${repository}/actions/runs/${runId})`);
  if (release) lines.push(`- Release [\`${release}\`](https://github.com/${repository}/commit/${release})`);
  if (frame) {
    const file = `frontend/${frame.filename.slice(2)}`;
    const encoded = file.split('/').map(encodeURIComponent).join('/');
    lines.push(`- Application frame [\`${file}:${frame.lineNo}\`](https://github.com/${repository}/blob/${release}/${encoded}#L${frame.lineNo})`);
  }
  lines.push('', `[Sentry issue and event history](${permalink})`);
  if (sample) lines.push(`[Example event](${permalink}events/${sample}/)`);
  return {
    title: `[${probe ? 'Monitoring test' : 'Sentry'}] ${issue.shortId} · ${errorType}`,
    body: lines.join('\n'), labels: probe ? ['automated'] : ['bug', 'automated'],
  };
}

async function reportIncidents({ github, context, token, startAt, fetcher = fetch }) {
  const { owner, repo } = context.repo;
  if (`${owner}/${repo}` !== repository || context.ref !== 'refs/heads/main' ||
      !['schedule', 'workflow_dispatch'].includes(context.eventName)) {
    throw new Error('Sentry incidents can only be filed by the main monitoring workflow.');
  }
  if (!token) throw new Error('The Sentry incident read token is missing.');
  if (!Number.isFinite(utcTime(startAt))) throw new Error('The Sentry incident start time must be in UTC.');
  const read = async (path, parameters) => {
    const response = await fetcher(`${sentryApi}/${path}/?${parameters}`, {
      headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Sentry incident API returned HTTP ${response.status}.`);
    return { body: await response.json(), links: response.headers.get('link') ?? '' };
  };
  const groups = await recentIssues(read, utcTime(startAt));
  const args = { owner, repo };
  const existing = await github.paginate(github.rest.issues.listForRepo, {
    ...args, state: 'all', labels: 'automated', per_page: 100,
  });
  const seen = new Set(existing.filter(issue => issue.user?.login === 'github-actions[bot]')
    .map(issue => /^<!-- auditgava-sentry-incident:(\d+) -->/.exec(issue.body)?.[1]));
  let opened = 0;
  for (const issue of groups.toReversed()) {
    const project = issue?.project?.slug;
    if (!Object.hasOwn(projects, project) || !/^\d{1,16}$/.test(issue.id) ||
        !new RegExp(`^${project.toUpperCase()}-[0-9A-Z]{1,12}$`).test(issue.shortId) ||
        !['error', 'fatal'].includes(issue.level) || issue.status !== 'unresolved' || seen.has(issue.id)) continue;
    const parameters = new URLSearchParams({ environment: 'production' });
    const { body: event } = await read(`issues/${issue.id}/events/latest`, parameters);
    const ticket = ticketFor(issue, event);
    if (!ticket) continue;
    await github.rest.issues.create({ ...args, ...ticket });
    seen.add(issue.id);
    opened += 1;
    if (opened === 6) break;
  }
  return opened;
}

module.exports = { reportIncidents };
