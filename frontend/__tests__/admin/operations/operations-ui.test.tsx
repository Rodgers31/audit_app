import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import api from '@/lib/api/axios';
import Etl from '@/app/admin/etl/page';
import { ETL_SOURCES } from '@/lib/admin/etl';

jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: jest.fn(), push: jest.fn() }), useSearchParams: () => new URLSearchParams() }));
jest.mock('@/components/layout/PageShell', () => ({ __esModule: true, default: ({ title, subtitle, children }: any) => <main><h1>{title}</h1><p>{subtitle}</p>{children}</main> }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true, isLoading: false }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'inert-operations-admin' } }) }));
const get = api.get as jest.Mock;
const post = api.post as jest.Mock;
const timestamp = '2026-10-08T12:00:00Z';
export const job = { id:1, domain:'audits', status:'completed', dry_run:true, started_at:timestamp,
  finished_at:timestamp, duration_seconds:0, items_processed:3, items_created:2, items_updated:1,
  errors:[], error_count:0, metadata:{}, diagnostics_redacted:true, created_at:timestamp };
const manual = { available:false, reason:'No dedicated worker dispatch is connected. No job was accepted.' };
export const plan = { timestamp, evidence:'calendar_plan', manual_trigger:manual, summary:{ sources_running_today:1,
  sources_skipping_today:5, total_sources:6, skip_percentage:83.3, efficiency_vs_fixed_schedule:'92% fewer planned checks than fixed schedule',
  sources_to_run:[{source:'oag',reason:'Synthetic plan'}], sources_not_running:ETL_SOURCES.filter(source=>source!=='oag') },
  sources:Object.fromEntries(ETL_SOURCES.map(source=>[source,{should_run:source==='oag', should_run_now:source==='oag',
    reason:source==='oag'?'Synthetic plan':`${source} deferred`, next_run:null, next_reason:'Synthetic next', current_period:'default'}])) };
export const health = {timestamp, scheduler_status:'unverified', plan_status:'available', worker_status:'unverified',
  data_freshness:'unverified', schedule_summary:null, manual_trigger:manual};

function mount(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions:{queries:{retry:false}, mutations:{retry:false}} });
  return {qc, ...render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>)};
}
beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(document, 'visibilityState', { configurable:true, value:'visible' });
});
afterEach(() => jest.useRealTimers());

test('calendar planning never renders running or healthy worker claims and unavailable controls cannot dispatch', async () => {
  get.mockImplementation(async path => ({data:path.endsWith('/health')?health:plan}));
  mount(<Etl />);
  await screen.findByText('Synthetic plan');
  expect(screen.getByText('Planned today')).toBeInTheDocument();
  expect(screen.queryByText('Running today')).not.toBeInTheDocument();
  expect(screen.queryByText('Scheduler health')).not.toBeInTheDocument();
  expect(screen.getAllByRole('button',{name:'Trigger'})).toHaveLength(6);
  expect(screen.getAllByRole('button',{name:'Dry-run'})).toHaveLength(6);
  screen.getAllByRole('button',{name:'Trigger'}).forEach(button=>expect(button).toBeDisabled());
  screen.getAllByRole('button',{name:'Dry-run'}).forEach(button=>expect(button).toBeDisabled());
  expect(screen.getByText(/This calendar predicts source checks/)).toBeInTheDocument();
  expect(post).not.toHaveBeenCalled();
});

test('malformed schedule and health are recoverable errors', async () => {
  get.mockResolvedValue({data:{timestamp,summary:{},sources:{}}}); mount(<Etl />);
  await screen.findByText('Could not load schedule.');
  expect(screen.getByText('Could not load execution evidence.')).toBeInTheDocument();
});

test('an initially hidden run page awaits its first read without claiming empty or failed results', async () => {
  Object.defineProperty(document, 'visibilityState', { configurable:true, value:'hidden' });
  mount(<Etl />);
  await act(async () => {});
  expect(get).not.toHaveBeenCalled();
  expect(screen.queryByText('Could not load schedule.')).not.toBeInTheDocument();
});
