import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Layout from '@/app/admin/layout';
import { NIGHTS, WAITING } from '@/app/admin-kit-preview/samples';
import AdminNav from '@/components/admin/AdminNav';
import AdminPageShell from '@/components/admin/AdminPageShell';
import { AdminPage, MENU, TABS, TodaysPage } from '@/components/admin/kit';
import { ADDRESSES, addressOf, sectionOf } from '@/lib/admin/addresses';
import { clock, nightDate, readNight, readNights, zoneName } from '@/lib/admin/nights';
import { readWaiting } from '@/lib/admin/waiting';
import api from '@/lib/api/axios';

let mockPath = '/admin/posts';
let mockAccess = { isAdmin: true, isLoading: false };
jest.mock('next/navigation', () => ({ usePathname: () => mockPath, useRouter: () => ({ replace: jest.fn(), push: jest.fn() }) }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'inert-admin' } }) }));
jest.mock('@/lib/auth/admin', () => ({
  useAdmin: () => mockAccess,
  AdminGuard: ({ children, fallback }: { children: React.ReactNode; fallback?: React.ReactNode }) => mockAccess.isAdmin ? children : fallback,
}));
jest.mock('@/components/ThemeToggle', () => ({ __esModule: true, default: () => <button>Theme</button> }));

const get = api.get as jest.Mock;
function mount(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}
beforeEach(() => {
  mockPath = '/admin/posts'; mockAccess = { isAdmin: true, isLoading: false };
  get.mockReset(); get.mockResolvedValue({ data: WAITING });
});

const app = join(process.cwd(), 'app/admin');
const pages = readdirSync(app, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile() && entry.name === 'page.tsx')
  .map(entry => ['/admin', ...relative(app, entry.parentPath).split(sep)].filter(Boolean).join('/'));

describe('the address list', () => {
  const paths = ADDRESSES.map(entry => entry.path as string);

  test('every address has a page, and every menu item, tab and crumb leads to one', () => {
    paths.forEach(path => expect(pages).toContain(path));
    for (const { href } of [...MENU, ...Object.values(TABS).flat(), ...ADDRESSES.flatMap(entry => ('crumbs' in entry ? [...entry.crumbs] : []))]) expect(pages).toContain(href);
  });

  test('a page that shows its section’s tabs is one of them, but for the page card 7 adds the tab for', () => {
    const tabs = Object.values(TABS).flat().map(tab => tab.href);
    expect(ADDRESSES.filter(entry => 'tabs' in entry && !tabs.includes(entry.path)).map(entry => entry.path)).toEqual(['/admin/data/add']);
  });

  test('a page names the address it is at', () => {
    for (const path of paths.filter(value => value !== '/admin')) {
      const source = readFileSync(join(app, path.slice('/admin'.length), 'page.tsx'), 'utf8');
      expect(source).toContain(`at='${path}'`);
    }
  });

  test('a fixed address wins over one with a changing part', () => {
    expect(addressOf('/admin/posts/new')?.title).toBe('Write a post');
    expect(addressOf('/admin/posts/0000-0011')?.path).toBe('/admin/posts/[postId]');
    expect(addressOf('/admin/posts/scheduled')?.title).toBe('Scheduled');
    expect(addressOf('/admin/etl')).toBeUndefined();
  });

  test('old addresses keep their page, and are under the right menu item', () => {
    for (const [path, section] of Object.entries({
      '/admin/ingestion': 'data', '/admin/ingestion/[jobId]': 'data', '/admin/etl': 'data', '/admin/etl/commands/[commandId]': 'data',
      '/admin/social': 'posts', '/admin/social/new': 'posts', '/admin/social/[postId]': 'posts', '/admin/social/studio': 'posts', '/admin/social/media': 'posts',
      '/admin/social/accounts': 'settings', '/admin/social/automation': 'settings', '/admin/social/privacy': 'settings',
      '/admin/users': 'settings', '/admin/users/[userId]': 'settings', '/admin/audit-log': 'settings', '/admin/corrections': 'readers', '/admin': 'today',
    })) { expect(pages).toContain(path); expect(sectionOf(path)).toBe(section); }
    expect(sectionOf('/status')).toBe('today');
  });

  test('the two addresses Facebook and Instagram return to are where they were', () => {
    for (const name of ['callback', 'platform-callback']) expect(existsSync(join(app, 'social/accounts', name, 'route.ts'))).toBe(true);
  });
});

describe('the menu', () => {
  const posts = () => screen.getAllByRole('link', { name: /^Posts/ });

  test('has five items in the header and the same five along the bottom, and nothing else', async () => {
    mount(<AdminNav />);
    const [header, bottom] = screen.getAllByRole('navigation', { name: 'Admin' });
    const names = ['Today', 'Data', 'Posts', 'Readers', 'Settings'];
    await waitFor(() => expect(posts()[0]).toHaveAccessibleName('Posts 3 to check'));
    for (const nav of [header, bottom]) expect(within(nav).getAllByRole('link').map(link => link.textContent?.replace(/\d.*/, ''))).toEqual(names);
    posts().forEach(link => expect(link).toHaveAttribute('aria-current', 'page'));
  });

  test.each([
    ['none waits', { ...WAITING, posts_to_check: { count: 0, oldest_at: null } }],
    ['that part failed', { ...WAITING, posts_to_check: null }],
    ['the answer is not the promised shape', { ...WAITING, posts_to_check: { count: '3', oldest_at: null } }],
  ])('shows no count when %s', async (_, data) => {
    get.mockResolvedValue({ data });
    mount(<AdminNav />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    await act(async () => { await new Promise(done => setTimeout(done, 20)); });
    posts().forEach(link => expect(link).toHaveAccessibleName('Posts'));
  });
});

describe('a page in the frame', () => {
  test('one question serves the menu and the tabs', async () => {
    mount(<Layout><AdminPage at='/admin/posts'>inside</AdminPage></Layout>);
    expect(await screen.findByRole('link', { name: 'To check 3 to check' })).toHaveAttribute('aria-current', 'page');
    expect(get).toHaveBeenCalledTimes(1);
  });

  test('today’s page inside it brings no second title and no second menu', () => {
    mount(<Layout><AdminPage at='/admin/health'><TodaysPage><AdminNav /><AdminPageShell title='System status' subtitle='28 actions recorded.' back={{ href: '/admin', label: 'Overview' }}>Its content</AdminPageShell></TodaysPage></AdminPage></Layout>);
    expect(screen.getAllByRole('heading', { level: 1 }).map(title => title.textContent)).toEqual(['Is the site OK?']);
    expect(screen.getAllByRole('navigation', { name: 'Admin' })).toHaveLength(2);
    expect(screen.getByText('Its content')).toBeInTheDocument();
    expect(screen.getByText('28 actions recorded.')).toBeInTheDocument(); // the old line can hold a live count
  });

  test('only Settings has your account and the light and dark switch at its foot', () => {
    const view = mount(<AdminPage at='/admin/settings/alerts'>inside</AdminPage>);
    expect(screen.getByRole('link', { name: 'Account' })).toHaveAttribute('href', '/account');
    expect(screen.getByRole('button', { name: 'Theme' })).toBeInTheDocument();
    view.unmount(); mount(<AdminPage at='/admin/posts'>inside</AdminPage>);
    expect(screen.queryByRole('link', { name: 'Account' })).not.toBeInTheDocument();
  });

  test.each(['/admin/posts', '/admin/settings/privacy', '/admin/data'])('while we check who is asking, %s has its title and tabs, no link, and asks for nothing', path => {
    mockPath = path; mockAccess = { isAdmin: false, isLoading: true };
    mount(<Layout><p>Private</p></Layout>);
    const address = addressOf(path);
    if (address) {
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(address.title!);
      TABS[address.section as 'posts'].forEach(tab => expect(screen.getByText(tab.label)).toBeInTheDocument());
    }
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByText('Private')).not.toBeInTheDocument();
    expect(get).not.toHaveBeenCalled();
  });
});

describe('the answers', () => {
  test('the promised shapes are read as they are', () => {
    expect(readWaiting(WAITING)).toEqual(WAITING);
    expect(readNights({ nights: NIGHTS, next_due_at: '2027-01-02T02:00:00Z', github: 'ok', github_asked_at: null }).nights).toEqual(NIGHTS);
  });

  test('a part that failed stays unknown, never 0', () => {
    expect(readWaiting({ posts_to_check: null, findings_held_back: null, mistakes: null, github: null }))
      .toEqual({ posts_to_check: null, findings_held_back: null, mistakes: null, github: null });
    const night = { ...NIGHTS[1], checks: null, pages_refreshed: null, github: 'unreadable', github_asked_at: null };
    expect(readNight(night)).toMatchObject({ checks: null, pages_refreshed: null });
  });

  test.each([
    ['a count that does not match its sources', { sources_loaded: 14 }], ['a total that does not match', { sources_total: 16 }],
    ['an unknown state', { state: 'fine' }], ['a time with no zone', { due_at: '2026-12-30 02:00' }], ['words for yes', { pages_refreshed: 'yes' }],
  ])('a night with %s is refused', (_, wrong) => {
    expect(() => readNight({ ...NIGHTS[1], ...wrong })).toThrow();
  });

  test('a night is named by the evening it was due where the reader is', () => {
    expect(nightDate('2026-12-30T02:00:00Z', 'America/Chicago')).toBe('29 December');
    expect(nightDate('2026-12-30T02:00:00Z', 'Africa/Nairobi')).toBe('30 December');
    expect(clock('2026-12-30T02:10:00Z', 'America/Chicago')).toBe('8:10 pm');
    expect(clock('2026-12-30T15:00:00Z', 'America/Chicago')).toBe('9:00 am');
    expect(zoneName('America/Chicago')).toBe('Central time');
    expect(zoneName('Africa/Nairobi')).toBe('East Africa time');
  });
});
