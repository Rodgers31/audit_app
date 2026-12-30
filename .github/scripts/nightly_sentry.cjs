'use strict';

const {createHash, randomUUID} = require('node:crypto');
const fs = require('node:fs');
const {assess, currentRun, verifyRefresh} = require('./seed_notifications.cjs');

// One slot per UTC day. The 02:00 slot also covers Sunday's 03:00 writer
// and GitHub's queue. The weekly critical path includes bootstrap.
const config = {
  schedule: {type: 'crontab', value: '0 2 * * *'},
  timezone: 'UTC',
  checkin_margin: 120,
  max_runtime: 120,
  failure_issue_threshold: 1,
  recovery_threshold: 1,
};

function terminalStatus(env) {
  try {
    const needs = JSON.parse(env.PIPELINE_NEEDS);
    const context = {
      sha: env.GITHUB_SHA,
      runId: env.GITHUB_RUN_ID,
      runAttempt: env.GITHUB_RUN_ATTEMPT,
      expectedGenerator: createHash('sha256').update(fs.readFileSync('backend/seeding/current_run.py')).digest('hex'),
    };
    // A required-source hold can authorize a refresh of other data while
    // leaving the nightly failed. Use the writer's existing phase grading.
    const receipt = currentRun(needs, context);
    // The nightly checks run after the data is written and turn the run red in
    // its last job, so the alarm asks for their result by name.
    return verifyRefresh(needs, context) && assess(needs, {}, receipt).problems.length === 0 &&
      needs.validate.outputs?.nightly_checks === 'success' ? 'ok' : 'error';
  } catch {
    return 'error';
  }
}

async function checkIn(phase, env) {
  if (!env.SENTRY_INGESTION_DSN) {
    console.warn('::warning::Nightly Sentry DSN is unconfigured.');
    return;
  }
  const dsn = new URL(env.SENTRY_INGESTION_DSN);
  if (dsn.protocol !== 'https:' || !/^o\d+\.ingest(?:\.[a-z0-9-]+)?\.sentry\.io$/.test(dsn.hostname) ||
      dsn.port || !/^\/[1-9]\d*$/.test(dsn.pathname) || !/^[0-9a-f]{32}$/.test(dsn.username) ||
      dsn.password || dsn.search || dsn.hash) {
    throw new Error('Invalid ingestion DSN');
  }
  const endpoint = dsn.origin + '/api' + dsn.pathname + '/cron/nightly-ingestion/';
  const key = Buffer.from(dsn.username + ':').toString('base64');
  const start = phase === 'start';
  if (!start && phase !== 'finish') throw new Error('Unknown check-in phase');
  const id = start ? randomUUID() : env.SENTRY_CHECK_IN_ID;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) throw new Error('Invalid check-in ID');
  const payload = {
    check_in_id: id,
    environment: 'production',
    status: start ? 'in_progress' : terminalStatus(env),
  };
  if (start) payload.monitor_config = config;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Authorization: 'Basic ' + key},
    body: JSON.stringify(payload),
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (response.status !== 202) throw new Error('Check-in refused');
  if (start) fs.appendFileSync(env.GITHUB_OUTPUT, 'check_in_id=' + id + '\n');
  console.log('Nightly Sentry check-in accepted for processing (' + payload.status + ').');
}

checkIn(process.argv[2], process.env).catch(() => {
  // Transport is best-effort. Never print the exception, DSN, or job data.
  console.warn('::warning::Nightly Sentry check-in delivery unconfirmed.');
});
