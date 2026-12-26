const { appendFileSync, readFileSync } = require('node:fs');

const routes = require('../../frontend/e2e/route-coverage.json');
const interactions = require('../../frontend/browser-fixtures/production-smoke/checks.json');
const checks = new Map([
  ...routes.filter(({ access }) => access === 'public').map(({ route, sample, heading, sections, destination }) => [
    `page:${route}`,
    {
      route: sample,
      expected: [
        `HTTP 200, heading “${heading}”`,
        ...(destination ? [`redirect to ${destination}`] : []),
        ...(sections ? [`sections “${sections.join('”, “')}”`] : []),
        ...(route === '/reports/[domain]/[documentId]' ? ['a clear unavailable message for an unpinned report'] : []),
      ].join(', ') + '.',
    },
  ]),
  ...Object.entries(interactions),
]);

const issueTitle = 'Production UI checks failed';
const marker = '<!-- auditgava-production-ui:v1 -->';

function readSmokeReport(report) {
  if (!Array.isArray(report?.errors) || report.errors.length || !Array.isArray(report.suites)) {
    throw new Error('Production browser report is missing or has a runner error.');
  }
  const seen = new Set();
  const failed = [];
  const flaky = [];
  let passed = 0;
  function visit({ specs, suites = [] }) {
    for (const spec of specs) {
      const { title, tests } = spec;
      if (!checks.has(title) || seen.has(title) || tests?.length !== 1) {
        throw new Error('Production browser report has an unknown or duplicate check.');
      }
      seen.add(title);
      const { expectedStatus, results, status } = tests[0];
      if (expectedStatus !== 'passed' || !Array.isArray(results) ||
          !results.length || results.length > 2 || results.some(result =>
            !['passed', 'failed', 'timedOut'].includes(result.status) ||
            !result.attachments?.some(attachment => attachment.name === 'anonymous-browser-ready'),
          )) {
        throw new Error('A production check did not finish with a ready anonymous browser.');
      }
      const successful = results.filter(result => result.status === 'passed').length;
      if (status === 'expected' && results.length === 1 && successful === 1) passed += 1;
      else if (status === 'unexpected' && results.length === 2 && successful === 0) failed.push(title);
      else if (status === 'flaky' && results.length === 2 && successful === 1 && results[1].status === 'passed') flaky.push(title);
      else throw new Error('Production browser verdict conflicts with its recorded attempts.');
    }
    suites.forEach(visit);
  }
  report.suites.forEach(visit);
  const { stats } = report;
  if (seen.size !== checks.size || stats?.expected !== passed || stats?.unexpected !== failed.length ||
      stats?.flaky !== flaky.length || stats?.skipped !== 0) {
    throw new Error('Production browser report is incomplete.');
  }
  return { failed: failed.sort(), flaky: flaky.sort() };
}

async function reportIssue({ github, context, conclusion }) {
  const { owner, repo } = context.repo;
  if (`${owner}/${repo}` !== 'Rodgers31/audit_app' || context.ref !== 'refs/heads/main' ||
      !['schedule', 'workflow_dispatch'].includes(context.eventName)) {
    throw new Error('Production issues can only be managed by the main monitoring workflow.');
  }
  const { failed, flaky } = conclusion;
  if (!Array.isArray(failed) || !Array.isArray(flaky) ||
      failed.length + flaky.length > checks.size ||
      new Set([...failed, ...flaky]).size !== failed.length + flaky.length ||
      [...failed, ...flaky].some(id => !checks.has(id))) {
    throw new Error('Production browser conclusion includes invalid checks.');
  }
  if (!failed.length && flaky.length) return;

  const args = { owner, repo };
  const open = await github.paginate(github.rest.issues.listForRepo, {
    ...args, state: 'open', labels: 'automated', per_page: 100,
  });
  const current = open.find(issue => issue.user?.login === 'github-actions[bot]' &&
    issue.title === issueTitle && issue.body?.startsWith(marker));
  const runUrl = `https://github.com/${owner}/${repo}/actions/runs/${context.runId}`;
  if (!failed.length) {
    if (current) await github.rest.issues.update({
      ...args, issue_number: current.number, state: 'closed', state_reason: 'completed',
      body: `${current.body}\n\nAll production UI checks passed on the first attempt. [Recovery run and evidence](${runUrl})`,
    });
    return;
  }

  const body = [
    marker,
    'The following checks failed twice in a fresh anonymous Chromium session on the public site.',
    '',
    ...failed.map(id => {
      const { route, expected } = checks.get(id);
      return `- \`${route}\` (\`${id}\`). Expected ${expected}`;
    }),
    '',
    `[Latest run, Playwright trace and screenshots](${runUrl})`,
    '',
    `Test commit \`${context.sha}\`. To reproduce, run the production Playwright config for the listed checks.`,
  ].join('\n');

  if (current) await github.rest.issues.update({ ...args, issue_number: current.number, body });
  else await github.rest.issues.create({ ...args, title: issueTitle, body, labels: ['bug', 'automated'] });
}

if (require.main === module) {
  const [file, rawExitCode] = process.argv.slice(2);
  const conclusion = readSmokeReport(JSON.parse(readFileSync(file, 'utf8')));
  const { failed, flaky } = conclusion;
  if (Number(rawExitCode) !== (failed.length ? 1 : 0)) {
    throw new Error('Playwright exit code conflicts with the completed report.');
  }
  appendFileSync(process.env.GITHUB_OUTPUT, `conclusion=${JSON.stringify(conclusion)}\n`);
  console.log(`Production UI checks: ${checks.size - failed.length - flaky.length} passed, ${failed.length} failed, ${flaky.length} passed on retry.`);
  if (flaky.length) console.log(`Production UI check IDs passed on retry: ${JSON.stringify(flaky)}`);
  if (failed.length) process.exitCode = 1;
}

module.exports = { checks, readSmokeReport, reportIssue };
