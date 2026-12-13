const { createHash } = require('node:crypto');

const repository = 'Rodgers31/audit_app';
const seedWorkflow = 236444319;
const refreshJob = 'Refresh API Cache and Pages';
const backendStep = 'Invalidate the API\'s response caches';
const pagesStep = 'Revalidate the prerendered pages';
const failed = new Set(['failure', 'timed_out', 'startup_failure']);
const ingestionJobs = new Set([
  'Validate source selection before any writer', 'Data Source Health Check', 'Verify Accepted Database',
  'Seed Data Domains', 'Bootstrap Reference Data', 'Validate Data Integrity',
]);
const phaseNames = {
  'nightly-ingestion': 'Nightly ingestion',
  'api-cache-refresh': 'Render API cache refresh',
  'page-cache-refresh': 'Vercel page cache refresh',
};

function failedPhases(jobs) {
  const phases = [];
  if (jobs.some(job => ingestionJobs.has(job.name) && failed.has(job.conclusion))) phases.push('nightly-ingestion');
  const refresh = jobs.find(job => job.name === refreshJob);
  if (failed.has(refresh?.conclusion)) {
    const steps = refresh.steps ?? [];
    const backend = steps.find(step => step.name === backendStep);
    const pages = steps.find(step => step.name === pagesStep);
    // The page phase can run only after the backend phase. A refresh setup
    // failure belongs to the API phase because the page phase was blocked.
    if (backend?.conclusion !== 'success') phases.push('api-cache-refresh');
    else if (failed.has(pages?.conclusion) || pages?.conclusion === 'cancelled') phases.push('page-cache-refresh');
  }
  return phases;
}

function approvedNightly(run) {
  return run?.workflow_id === seedWorkflow && run.path === '.github/workflows/seed.yml' &&
    run.repository?.full_name === repository && run.head_repository?.full_name === repository &&
    run.status === 'completed' && failed.has(run.conclusion) && run.run_attempt === 1 &&
    /^[0-9a-f]{40}$/.test(run.head_sha) && Number.isSafeInteger(run.id) && run.id > 0 &&
    (run.event === 'schedule' && run.head_branch === 'main' ||
      run.event === 'workflow_dispatch' && run.actor?.id === 41898282 &&
      run.head_branch === `ingestion-release-${run.head_sha}`);
}

function probeJobs() {
  const step = (name, conclusion) => ({ name, conclusion });
  return [
    [{ name: 'Seed Data Domains', conclusion: 'failure' }],
    [{ name: refreshJob, conclusion: 'failure', steps: [step(backendStep, 'failure'), step(pagesStep, 'skipped')] }],
    [{ name: refreshJob, conclusion: 'failure', steps: [step(backendStep, 'success'), step(pagesStep, 'failure')] }],
  ];
}

async function sendPhase({ phase, runId, sha, probe, dsn, fetcher }) {
  const target = new URL(dsn);
  if (target.protocol !== 'https:' || !/^o\d+\.ingest(?:\.[a-z0-9-]+)?\.sentry\.io$/.test(target.hostname) ||
      target.pathname !== '/4512532278607952' || !/^[0-9a-f]{32}$/.test(target.username) ||
      target.password || target.port || target.search || target.hash) throw new Error('Invalid ingestion DSN.');
  const eventId = createHash('sha256').update(`auditgava-nightly:${runId}:${phase}`).digest('hex').slice(0, 32);
  const title = probe ? `AuditGava monitoring test · ${phaseNames[phase]} · ${runId}` : `${phaseNames[phase]} failed`;
  const event = {
    event_id: eventId, timestamp: new Date().toISOString(), platform: 'other',
    environment: 'production', level: 'error', release: sha,
    fingerprint: probe ? ['auditgava-nightly-probe', phase, String(runId)] : ['auditgava-nightly-phase', phase],
    tags: { job_stage: phase, job_run: String(runId), ...(probe ? { auditgava_probe: 'incident-routing' } : {}) },
    exception: { values: [{ type: 'RuntimeError', value: title }] },
  };
  const envelope = [JSON.stringify({ event_id: eventId, dsn }), JSON.stringify({ type: 'event' }),
    JSON.stringify(event)].join('\n');
  const response = await fetcher(`${target.origin}/api${target.pathname}/envelope/`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-sentry-envelope' }, body: envelope,
    redirect: 'error', signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Sentry refused the ${phase} event (HTTP ${response.status}).`);
  return { phase, eventId };
}

async function reportNightlyPhases({ github, context, dsn, fetcher = fetch }) {
  const { owner, repo } = context.repo;
  if (`${owner}/${repo}` !== repository || context.ref !== 'refs/heads/main') {
    throw new Error('Nightly monitoring runs only on AuditGava main.');
  }
  const probe = context.eventName === 'workflow_dispatch';
  const run = context.payload.workflow_run;
  if (!probe && (context.eventName !== 'workflow_run' || !approvedNightly(run))) return [];

  let phases;
  if (probe) phases = probeJobs().flatMap(failedPhases);
  else {
    const { data } = await github.rest.actions.listJobsForWorkflowRunAttempt({ owner, repo, run_id: run.id,
      attempt_number: run.run_attempt, per_page: 100 });
    if (!Array.isArray(data.jobs) || data.total_count !== data.jobs.length || data.jobs.length >= 100) {
      throw new Error('Incomplete nightly workflow job inventory.');
    }
    phases = failedPhases(data.jobs);
  }
  const sha = probe ? context.sha : run.head_sha;
  const runId = probe ? context.runId : run.id;
  if (!Number.isSafeInteger(runId) || runId < 1 || !/^[0-9a-f]{40}$/.test(sha)) throw new Error('Invalid run identity.');
  const sent = await Promise.allSettled(phases.map(phase => sendPhase({ phase, runId, sha, probe, dsn, fetcher })));
  const failure = sent.find(result => result.status === 'rejected');
  if (failure) throw failure.reason;
  return sent.map(result => result.value);
}

module.exports = { phaseNames, reportNightlyPhases };
