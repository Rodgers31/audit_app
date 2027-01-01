import AdminPageShell from '@/components/admin/AdminPageShell';
import { fireEvent, render, screen } from '@testing-library/react';

const back = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ back }), usePathname: () => '/status' }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'inert-admin' } }) }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true, isLoading: false }), AdminGuard: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn() } }));
afterEach(() => { sessionStorage.clear(); jest.clearAllMocks(); });

test('shared admin back link restores the previous list query and scroll through browser history', () => {
  window.history.pushState({}, '', '/admin/users');
  sessionStorage.setItem('auditgava-nav-trail', JSON.stringify([{ pathname: '/admin/users', search: '?page=4', ts: 1 }, { pathname: '/admin/users/123', search: '', ts: 2 }]));
  render(<AdminPageShell title='Person' back={{ href: '/admin/users', label: 'All people' }}>Details</AdminPageShell>);
  fireEvent.click(screen.getByRole('link', { name: /All people/ }));
  expect(back).toHaveBeenCalledTimes(1);
});
