import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import api from '@/lib/api/axios';
import Etl from '@/app/admin/etl/page';
import { integer, parseIngestionJob, parseIngestionList } from '@/lib/admin/ingestion';
import { ETL_SOURCES, parseEtlHealth, parseSchedule } from '@/lib/admin/etl';

jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: jest.fn(), push: jest.fn() }), useSearchParams: () => new URLSearchParams() }));
jest.mock('@/components/layout/PageShell', () => ({ __esModule: true, default: ({ title, subtitle, children }: any) => <main><h1>{title}</h1><p>{subtitle}</p>{children}</main> }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true, isLoading: false }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'inert-adversarial-admin' } }) }));
const get = api.get as jest.Mock;
const post = api.post as jest.Mock;
const timestamp = '2026-10-08T12:00:00Z';
const job = { id: 1, domain: 'audits', status: 'completed', dry_run: true, started_at: timestamp,
  finished_at: timestamp, duration_seconds: 0, items_processed: 3, items_created: 2, items_updated: 1,
  errors: [], error_count: 0, metadata: {}, diagnostics_redacted: true, created_at: timestamp };
const list = { jobs: [job], total: 1, page: 1, page_size: 20, has_more: false };
const manual = { available: false, reason: 'Dedicated dispatch unavailable. No job was accepted.' };
const plan = { timestamp, evidence: 'calendar_plan', manual_trigger: manual, summary: { sources_running_today: 1,
  sources_skipping_today: 5, total_sources: 6, skip_percentage: 83.3, efficiency_vs_fixed_schedule: '92% fewer planned checks',
  sources_to_run: [{ source: 'oag', reason: 'Synthetic plan' }], sources_not_running: ETL_SOURCES.filter(source=>source!=='oag') },
  sources: Object.fromEntries(ETL_SOURCES.map(source=>[source,{should_run:source==='oag', should_run_now:source==='oag',
    reason:source==='oag'?'Synthetic plan':`${source} deferred`, next_run:null, next_reason:'Next', current_period:'default'}])) };
const health = { timestamp, scheduler_status: 'unverified', plan_status: 'available', worker_status: 'unverified', data_freshness: 'unverified', manual_trigger: manual };

function mount(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
}
beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
});
afterEach(() => jest.useRealTimers());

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
    expect(() => parseSchedule(raw)).toThrow();
    expect(() => parseEtlHealth(raw)).toThrow();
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

test('calendar summaries reject false execution evidence, hostile counts and contradictory identities', () => {
  for (const value of [NaN, Infinity, -Infinity, true, false, -1, null, '1']) {
    for (const key of ['sources_running_today', 'sources_skipping_today', 'total_sources', 'skip_percentage']) expect(() => parseSchedule({ ...plan, summary: { ...plan.summary, [key]: value } })).toThrow();
  }
  expect(() => parseSchedule({ ...plan, evidence: 'running' })).toThrow();
  expect(() => parseSchedule({ ...plan, sources: {} })).toThrow();
  expect(() => parseSchedule({ ...plan, sources: { unknown: plan.sources.oag } })).toThrow();
  expect(() => parseSchedule({ ...plan, sources: { oag: { ...plan.sources.oag, should_run_now: false } } })).toThrow();
  expect(() => parseSchedule({ ...plan, summary: { ...plan.summary, sources_to_run: [{ source: 'cob', reason: 'Synthetic plan' }] } })).toThrow();
  for (const key of ['scheduler_status', 'worker_status', 'data_freshness']) expect(() => parseEtlHealth({ ...health, [key]: 'healthy' })).toThrow();
});

test('health rejects array and object plan statuses instead of coercing their identities', () => {
  for (const plan_status of [['available'], ['unavailable'], { toString: () => 'available' }]) {
    expect(() => parseEtlHealth({ ...health, plan_status })).toThrow();
  }
});

test('malformed calendar responses recover through the rendered Refresh action', async () => {
  let malformed = true;
  get.mockImplementation(async path => ({ data: malformed ? {} : path.endsWith('/health') ? health : plan }));
  mount(<Etl />); await screen.findByText('Could not load schedule.');
  expect(screen.getByText('Could not load execution evidence.')).toBeInTheDocument();
  malformed = false; fireEvent.click(screen.getByRole('button', { name: /^Refresh(?: updates| outcome)?$/ }));
  await screen.findByText('Synthetic plan');
  expect(screen.queryByText('Could not load execution evidence.')).not.toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Trigger' })).toHaveLength(6);
  expect(screen.getAllByRole('button', { name: 'Dry-run' })).toHaveLength(6);
  screen.getAllByRole('button', { name: 'Trigger' }).forEach(button=>expect(button).toBeDisabled());
  screen.getAllByRole('button', { name: 'Dry-run' }).forEach(button=>expect(button).toBeDisabled());
  expect(post).not.toHaveBeenCalled();
});

test('calendar refresh failures hide old planned counts and never acknowledge execution', async () => {
  let failed = false;
  get.mockImplementation(async path => {
    if (failed) throw { response: { status: 500, data: { detail: 'PRIVATE_ERROR' } } };
    return { data: path.endsWith('/health') ? health : plan };
  });
  mount(<Etl />); await screen.findByText('Synthetic plan');
  failed = true; fireEvent.click(screen.getByRole('button', { name: /^Refresh(?: updates| outcome)?$/ }));
  await screen.findByText('Could not load schedule.');
  expect(screen.queryByText('Synthetic plan')).not.toBeInTheDocument();
  expect(screen.queryByText('1/6')).not.toBeInTheDocument();
  expect(screen.queryByText('PRIVATE_ERROR')).not.toBeInTheDocument();
  expect(post).not.toHaveBeenCalled();
});
