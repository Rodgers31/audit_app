import { test, expect, type APIRequestContext } from '@playwright/test';
import { createHash, createHmac } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

/**
 * The second program that can start loads is switched off, and its page is gone. Its server code stays for now,
 * so what this file proved through the page is asked of the real routes, worker and database directly.
 */
const fixture = 'http://127.0.0.1:8163';
const actor = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
function tokenFor(uid = actor) {
  const input = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + encode({
    sub: uid, email: 'coordinator@example.invalid', exp: 4102444800, aud: 'authenticated',
    role: 'authenticated', session_id: 'inert-coordinator-session',
  });
  return input + '.' + createHmac('sha256', 'batch7-coordinator-inert-signing-key-for-local-tests').update(input).digest('base64url');
}
const auth = { Authorization: 'Bearer ' + tokenFor() };
const generatorSha = createHash('sha256').update(readFileSync(__filename)).digest('hex');

async function state(request: APIRequestContext) {
  return (await request.get(fixture + '/fixture/state')).json();
}
async function config(request: APIRequestContext, data: Record<string, unknown>) {
  expect((await request.post(fixture + '/fixture/config', { data })).status()).toBe(200);
}
async function capability(request: APIRequestContext) {
  const response = await request.get(fixture + '/api/v1/admin/etl/dispatch', { headers: auth });
  expect(response.status()).toBe(200);
  return response.json();
}
async function activate(request: APIRequestContext, mode = 'normal') {
  await config(request, { enabled: true, mode });
  expect((await request.post(fixture + '/fixture/worker/start')).status()).toBe(200);
  await expect.poll(async () => (await capability(request)).available).toBe(true);
  return capability(request);
}
async function accept(request: APIRequestContext, generation: string, dry_run = true, key = crypto.randomUUID()) {
  return request.post(fixture + '/api/v1/admin/etl/trigger/oag', {
    headers: { ...auth, 'Idempotency-Key': key }, data: { dry_run, dispatch_generation: generation },
  });
}
async function terminal(request: APIRequestContext, id: string, expected = 'completed') {
  await expect.poll(async () => {
    const response = await request.get(fixture + '/api/v1/admin/etl/commands/' + id, { headers: auth });
    return (await response.json()).status;
  }).toBe(expected);
}
const jobs = { commands: 0, audits: 0, jobs: 0, effects: 0 };
async function one(request: APIRequestContext, id: string) {
  const response = await request.get(fixture + '/api/v1/admin/etl/commands/' + id, { headers: auth });
  expect(response.status()).toBe(200);
  return response.json();
}

test.beforeEach(async ({ request }) => {
  expect((await request.post(fixture + '/fixture/reset')).status()).toBe(200);
});
test.afterEach(async ({ request }, info) => {
  const observed = JSON.stringify({
    generated_by: 'frontend/e2e/batch7_coordinator_integration/batch7_coordinator_integration.spec.ts',
    generator_sha256: generatorSha, generated_at: new Date().toISOString(),
    target_commit: process.env.BATCH7_COORDINATOR_TARGET_SHA ?? null, test: info.title, verdict: info.status, state: await state(request),
  }, null, 2);
  const observedPath = info.outputPath('actual-postgresql-observations.json');
  writeFileSync(observedPath, observed + '\n');
  expect(JSON.parse(readFileSync(observedPath, 'utf8')).generator_sha256).toBe(generatorSha);
  await info.attach('actual-postgresql-observations', { path: observedPath, contentType: 'application/json' });
  expect((await request.post(fixture + '/fixture/worker/stop')).status()).toBe(200);
});

test('switched off, it refuses, and writes no job and no history', async ({ request }) => {
  const response = await accept(request, crypto.randomUUID(), false);
  expect(response.status()).toBe(503);
  expect(response.headers()['cache-control']).toBe('private, no-store');
  expect((await state(request)).counts).toEqual(jobs);
});

test('a real run completes once, with who asked for it and its record', async ({ request }) => {
  const ready = await activate(request);
  const unsupported = await request.post(fixture + '/api/v1/admin/etl/trigger/knbs', {
    headers: { ...auth, 'Idempotency-Key': crypto.randomUUID() }, data: { dry_run: false, dispatch_generation: ready.generation },
  });
  expect(unsupported.status()).toBe(503);
  expect((await state(request)).counts).toEqual(jobs);
  const legacyHealth = await request.get(fixture + '/api/v1/admin/etl/health', { headers: auth });
  expect(legacyHealth.status()).toBe(200);
  expect((await legacyHealth.json()).manual_trigger).toMatchObject({
    available: false,
    reason: 'Calendar endpoints do not dispatch work or verify worker readiness. Use dedicated dispatch capability and command receipts for execution evidence.',
  });
  const response = await accept(request, ready.generation, false);
  expect(response.status()).toBe(202);
  const id = (await response.json()).command.id;
  await terminal(request, id);
  const actual = await state(request);
  expect(actual.counts).toEqual({ commands: 1, audits: 1, jobs: 1, effects: 1 });
  expect(actual.audits[0]).toEqual({ actor_id: actor, action: 'etl.trigger', target_id: id, payload: { dry_run: false } });
  expect(actual.observations[0]).toMatchObject({ status: 'COMPLETED', dry_run: false, command_id: id, items_created: 1 });
});

test('a dry run goes through the real runner and its change is rolled back', async ({ request }) => {
  const ready = await activate(request, 'before');
  const response = await accept(request, ready.generation);
  expect(response.status()).toBe(202);
  const id = (await response.json()).command.id;
  await expect.poll(async () => (await state(request)).markers.length).toBe(1);
  expect((await one(request, id)).status).toBe('running');
  await config(request, { mode: 'normal' });
  await terminal(request, id);
  const actual = await state(request);
  expect(actual.counts).toEqual({ commands: 1, audits: 1, jobs: 1, effects: 0 });
  expect(actual.observations[0]).toMatchObject({ status: 'COMPLETED', dry_run: true, command_id: id, items_created: 1 });
  expect(actual.audits[0].payload).toEqual({ dry_run: true });
});

test('asking again with the same key after the worker is gone gives the first receipt, and starts nothing', async ({ request }) => {
  const ready = await activate(request, 'before');
  const key = crypto.randomUUID();
  const first = await accept(request, ready.generation, true, key);
  expect(first.status()).toBe(202);
  const id = (await first.json()).command.id;
  await expect.poll(async () => (await state(request)).markers.length).toBe(1);
  await config(request, { expire_worker: true });
  await expect.poll(async () => (await capability(request)).available).toBe(false);
  const again = await accept(request, ready.generation, true, key);
  expect((await again.json()).command.id).toBe(id);
  await terminal(request, id, 'interrupted');
  expect((await state(request)).counts).toEqual({ commands: 1, audits: 1, jobs: 1, effects: 0 });
});

test('a worker that started again refuses what was asked of the one before', async ({ request }) => {
  const initial = await activate(request);
  expect((await request.post(fixture + '/fixture/worker/stop')).status()).toBe(200);
  expect((await request.post(fixture + '/fixture/worker/start')).status()).toBe(200);
  await expect.poll(async () => (await capability(request)).available).toBe(true);
  const fresh = (await capability(request)).generation;
  expect(fresh).not.toBe(initial.generation);
  expect((await accept(request, initial.generation)).status()).toBe(409);
  expect((await state(request)).counts).toEqual(jobs);
  const response = await accept(request, fresh);
  expect(response.status()).toBe(202);
  await terminal(request, (await response.json()).command.id);
});

test('its records filter and page as asked', async ({ request }) => {
  const ready = await activate(request);
  for (let n = 0; n < 3; n++) {
    const response = await accept(request, ready.generation);
    expect(response.status()).toBe(202);
    await terminal(request, (await response.json()).command.id);
  }
  const list = async (query: string) => (await request.get(fixture + '/api/v1/admin/etl/commands?' + query, { headers: auth })).json();
  const second = await list('source=oag&status=completed&page_size=1&page=2');
  expect(second).toMatchObject({ total: 3, page: 2, page_size: 1, has_more: true });
  expect(second.entries).toHaveLength(1);
  expect(await one(request, second.entries[0].id)).toMatchObject({ id: second.entries[0].id, status: 'completed' });
  expect(await list('page=99')).toMatchObject({ total: 3, entries: [], has_more: false });
});

test('a run that fails says so, without the raw error', async ({ request }) => {
  const ready = await activate(request, 'failure');
  const response = await accept(request, ready.generation);
  const id = (await response.json()).command.id;
  await terminal(request, id, 'failed');
  const actual = await state(request);
  expect(actual.counts).toEqual({ commands: 1, audits: 1, jobs: 1, effects: 0 });
  expect(actual.observations[0]).toMatchObject({ status: 'FAILED', command_id: id });
  expect(JSON.stringify(await one(request, id))).not.toContain('Inert coordinator domain failure');
});

test('a run whose worker disappears is interrupted, and its source stays taken', async ({ request }) => {
  const ready = await activate(request, 'after');
  const response = await accept(request, ready.generation, false);
  const id = (await response.json()).command.id;
  await expect.poll(async () => (await state(request)).markers.some((value: { stage: string }) => value.stage === 'committed')).toBe(true);
  await request.post(fixture + '/fixture/worker/pause-supervisor');
  await config(request, { expire_worker: true });
  await terminal(request, id, 'interrupted');
  const actual = await state(request);
  expect(actual.counts).toEqual({ commands: 1, audits: 1, jobs: 1, effects: 1 });
  expect(actual.domains[0].command_id).toBe(id);
});

test('a login that is wrong, or no longer an admin’s, starts nothing', async ({ request }) => {
  const ready = await activate(request);
  const ask = (Authorization: string) => request.post(fixture + '/api/v1/admin/etl/trigger/oag', {
    headers: { Authorization, 'Idempotency-Key': crypto.randomUUID() }, data: { dry_run: true, dispatch_generation: ready.generation },
  });
  expect((await ask('Bearer invalid-local-signature')).status()).toBe(401);
  await config(request, { profile_role: 'citizen' });
  expect((await ask(auth.Authorization)).status()).toBe(403);
  expect((await state(request)).counts).toEqual(jobs);
  await config(request, { profile_role: 'admin' });
  const response = await ask(auth.Authorization);
  expect(response.status()).toBe(202);
  await terminal(request, (await response.json()).command.id);
});
