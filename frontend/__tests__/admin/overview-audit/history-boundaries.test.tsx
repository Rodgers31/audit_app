import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Audit from '@/app/admin/audit-log/page';
import api from '@/lib/api/axios';

let mockActor = 'actor-A';
let mockIsAdmin = true;
jest.mock('next/navigation', () => ({ usePathname: () => '/admin', useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: mockIsAdmin, isLoading: false }), AdminGuard: ({ children }: any) => <>{children}</> }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: mockActor } }) }));
jest.mock('@/components/layout/PageShell', () => ({ __esModule: true, default: ({ title, children }: any) => <main><h1>{title}</h1>{children}</main> }));
jest.mock('framer-motion', () => {
  const components: Record<string, any> = {};
  return { motion: new Proxy({}, { get: (_, tag: string) => components[tag] ??= ({ variants, initial, animate, custom, ...props }: any) => React.createElement(tag, props) }) };
});

const audit = (actor: string) => ({ entries: [{ id: 1, actor_id: actor, actor_email: `${actor}@example.invalid`, action: 'users.send_reset', target_type: 'user', target_id: 'target', payload: {}, created_at: '2026-10-08T00:00:00Z' }], total: 1, page: 1, page_size: 25, has_more: false, snapshot_id: 1, as_of: '2026-10-08T00:00:00Z' });

beforeEach(() => { mockActor = 'actor-A'; mockIsAdmin = true; (api.get as jest.Mock).mockReset(); });
function mount(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const wrap = (child: React.ReactNode) => <QueryClientProvider client={qc}>{child}</QueryClientProvider>;
  return { ...render(wrap(node)), qc, update: (child: React.ReactNode) => wrap(child) };
}

test('audit rereads for the next administrator with no prior actor row', async () => {
  (api.get as jest.Mock).mockImplementation(async () => ({ data: audit(mockActor) }));
  const view = mount(<Audit />);
  expect(await screen.findByText('actor-A')).toBeVisible();
  mockActor = 'actor-B'; view.rerender(view.update(<Audit />));
  expect(await screen.findByText('actor-B')).toBeVisible();
  expect(screen.queryByText('actor-A')).not.toBeInTheDocument();
});

test('inactive access cannot manually refresh private queries', async () => {
  mockIsAdmin = false;
  mount(<Audit />);
  const refresh = screen.queryByRole('button', { name: /Refresh/ });
  if(refresh){expect(refresh).toBeDisabled();fireEvent.click(refresh);}else expect(screen.getByText('Admin access required.')).toBeInTheDocument();
  expect(api.get).not.toHaveBeenCalled();
});
