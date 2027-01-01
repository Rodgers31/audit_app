import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Overview from '@/app/admin/page';
import api from '@/lib/api/axios';

let mockSearch = new URLSearchParams();
let mockPath = '/admin';
const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({ usePathname: () => mockPath, useSearchParams: () => mockSearch, useRouter: () => ({ push: mockPush, replace: mockReplace }) }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true, isLoading: false }), AdminGuard: ({ children }: any) => <>{children}</> }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'inert-admin' } }) }));
jest.mock('@/components/layout/PageShell', () => ({ __esModule: true, default: ({ title, subtitle, children }: any) => <main><h1>{title}</h1><p>{subtitle}</p>{children}</main> }));
jest.mock('framer-motion', () => {
  const components: Record<string, any> = {};
  return { motion: new Proxy({}, { get: (_, tag: string) => components[tag] ??= ({ variants, initial, animate, custom, ...props }: any) => React.createElement(tag, props) }) };
});

const audit = { entries: [], total: 0, page: 1, page_size: 25, has_more: false, snapshot_id: 0, as_of: '2026-10-08T00:00:00Z' };
const responses: Record<string, any> = {
  '/admin/ingestion-jobs/stats/summary': { total_jobs: 0, completed: 0, failed: 0, running: 0, pending: 0, completed_with_errors: 0, total_items_processed: 0, total_items_created: 0, total_items_updated: 0, domains: {} },
  '/admin/etl/schedule/summary': { timestamp: '2026-10-08T00:00:00Z', running_today: 1, skipping_today: 5, total_sources: 6, efficiency: { skip_percentage: 83.3, vs_fixed_schedule: '50% reduction' }, sources_to_run: [{ source: 'cob', reason: 'calendar' }] },
  '/admin/etl/health': { timestamp: '2026-10-08T00:00:00Z', scheduler_status: 'healthy', schedule_summary: {} },
  '/admin/users/stats': { total_users: 2, admin_users: 1, new_last_7_days: 0, new_last_30_days: 1 },
  '/admin/audit-log': audit,
  '/admin/ingestion-jobs': { jobs: [], total: 0, page: 1, page_size: 5, has_more: false },
  '/admin/social/system/status': { publishing_enabled: false, worker: { state: 'unavailable', heartbeat_at: null, last_scan_at: null }, queue_counts: { pending: 0 } },
};

beforeEach(() => {
  mockSearch = new URLSearchParams(); mockPath = '/admin'; mockPush.mockReset(); mockReplace.mockReset();
  (api.get as jest.Mock).mockClear();
  (api.get as jest.Mock).mockImplementation(async (path: string) => ({ data: responses[path] }));
});
function mount(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

test('overview does not certify a running worker from scheduler calculation', async () => {
  mount(<Overview />);
  fireEvent.click(screen.getByText('Calendar and system evidence'));
  expect(await screen.findByText(/does not prove worker execution/)).toBeVisible();
  expect(screen.queryByText('Healthy')).not.toBeInTheDocument();
  expect(await screen.findByText(/2 accounts/)).toBeVisible();
  expect(screen.getByRole('link', { name: /Review social drafts/ })).toHaveAttribute('href', '/admin/social');
});

test('available calendar plan with unverified worker does not invent an ETL alert', async () => {
  (api.get as jest.Mock).mockImplementation(async (path: string) => ({ data: path === '/admin/etl/health' ? {
    timestamp: '2026-10-08T00:00:00Z', scheduler_status: 'unverified', plan_status: 'available', worker_status: 'unverified', data_freshness: 'unverified',
  } : responses[path] }));
  mount(<Overview />);
  fireEvent.click(screen.getByText('Calendar and system evidence'));
  expect(await screen.findByText('Calendar calculation: available.')).toBeVisible();
  expect(screen.getByText(/does not prove worker execution/)).toBeVisible();
  expect(screen.queryByText('Calculation unavailable')).not.toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('unavailable calendar plan remains actionable with unverified worker', async () => {
  (api.get as jest.Mock).mockImplementation(async (path: string) => ({ data: path === '/admin/etl/health' ? {
    timestamp: '2026-10-08T00:00:00Z', scheduler_status: 'unverified', plan_status: 'unavailable', worker_status: 'unverified', data_freshness: 'unverified',
  } : responses[path] }));
  mount(<Overview />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Calendar calculation unavailable');
  expect(screen.getByRole('link',{name:'Open Run & recover'})).toHaveAttribute('href','/admin/etl');
});

test('overview explicitly reports unavailable audit and failure evidence', async () => {
  (api.get as jest.Mock).mockImplementation(async (path: string) => {
    if (path === '/admin/audit-log' || path === '/admin/ingestion-jobs') throw Error('inert failure');
    return { data: responses[path] };
  });
  mount(<Overview />);
  expect(await screen.findByText(/Audit evidence unavailable/)).toBeVisible();
  expect(screen.getByText(/Recent failures could not be checked/)).toBeVisible();
});

test('overview rejects malformed numeric counts instead of showing a value', async () => {
  (api.get as jest.Mock).mockImplementation(async (path: string) => ({ data: path === '/admin/users/stats' ? { total_users: -1 } : responses[path] }));
  mount(<Overview />);
  const card = await screen.findByRole('link', { name: /Manage people and access/ });
  await waitFor(() => expect(within(card).getByText(/Evidence unavailable/)).toBeVisible());
  expect(within(card).queryByText('-1')).not.toBeInTheDocument();
});
