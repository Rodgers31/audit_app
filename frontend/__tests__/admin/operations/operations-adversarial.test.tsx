import { integer, parseIngestionJob, parseIngestionList } from '@/lib/admin/ingestion';

const timestamp = '2026-10-08T12:00:00Z';
const job = { id: 1, domain: 'audits', status: 'completed', dry_run: true, started_at: timestamp,
  finished_at: timestamp, duration_seconds: 0, items_processed: 3, items_created: 2, items_updated: 1,
  errors: [], error_count: 0, metadata: {}, diagnostics_redacted: true, created_at: timestamp };
const list = { jobs: [job], total: 1, page: 1, page_size: 20, has_more: false };

test('all numeric guards reject NaN, infinities, booleans, null, strings, negatives and unsafe integers', () => {
  const hostile = [NaN, Infinity, -Infinity, true, false, null, undefined, '', '1', -1, Number.MAX_SAFE_INTEGER + 1];
  for (const value of hostile) {
    expect(() => integer(value)).toThrow();
    for (const key of ['id', 'items_processed', 'items_created', 'items_updated', 'error_count']) expect(() => parseIngestionJob({ ...job, [key]: value })).toThrow();
    for (const key of ['total', 'page', 'page_size']) expect(() => parseIngestionList({ ...list, [key]: value }, { page: 1, page_size: 20 })).toThrow();
  }
  expect(() => parseIngestionJob({ ...job, id: 0 })).toThrow();
});

test('absent, primitive, empty, unknown or contradictory job and page shapes fail closed', () => {
  for (const raw of [null, undefined, [], {}, true, '', 1]) {
    expect(() => parseIngestionJob(raw)).toThrow();
    expect(() => parseIngestionList(raw, { page: 1, page_size: 20 })).toThrow();
  }
  for (const mutation of [ { status: 'queued' }, { status: 'healthy' }, { dry_run: 1 }, { diagnostics_redacted: false },
    { diagnostics_redacted: 'true' }, { duration_seconds: NaN }, { duration_seconds: Infinity }, { duration_seconds: -1 },
    { errors: {} }, { errors: [false] }, { errors: ['secret'], error_count: 0 }, { errors: [], error_count: 1 },
    { metadata: [] }, { domain: '../../private' }, { finished_at: false }, { started_at: '' } ]) {
    expect(() => parseIngestionJob({ ...job, ...mutation })).toThrow();
  }
  for (const mutation of [ { page: 2 }, { page_size: 10 }, { has_more: true }, { has_more: 'false' },
    { jobs: [] }, { jobs: [job, job], total: 2 }, { total: 0 }, { jobs: {} } ]) {
    expect(() => parseIngestionList({ ...list, ...mutation }, { page: 1, page_size: 20 })).toThrow();
  }
});

test('redaction never transfers attacker strings or arbitrary metadata into the parsed job', () => {
  const raw = { ...job, status: 'failed', error_count: 7, errors: ['PRIVATE_ERROR'], metadata: {
    token: 'PRIVATE_TOKEN', nested: { credentials: 'PRIVATE' }, source_mode: 'fixture', manual_trigger: true,
    dropped_by_global_budget: false, dry_run: true, since: timestamp,
  } };
  const parsed = parseIngestionJob(raw);
  expect(JSON.stringify(parsed)).not.toMatch(/PRIVATE/);
  expect(parsed.error_count).toBe(7);
  expect(parsed.errors).toHaveLength(1);
  expect(parsed.metadata).toEqual({ source_mode: 'fixture', manual_trigger: true, dropped_by_global_budget: false, dry_run: true, since: timestamp });
});

