import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import HealthPage from '@/app/admin/health/page';
import { HEALTH, MORNINGS } from '@/browser-fixtures/admin-redesign/today';
import api from '@/lib/api/axios';
import { databaseLine, emailsLine, errorsLine, everythingLine, githubLine, readHealth, visitorsLine, websiteLine, type Health } from '@/lib/admin/health';

jest.mock('next/navigation', () => ({ usePathname: () => '/admin/health', redirect: jest.fn() }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn() } }));
let mockIsAdmin = true;
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: mockIsAdmin, isLoading: false }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'inert-admin' } }) }));

const get = api.get as jest.Mock;
const now = () => new Date().toISOString();
const show = (...healths: (Partial<Health> | Error)[]) => {
  let asked = 0;
  get.mockImplementation(async (path: string) => {
    if (path !== '/admin/health') throw Error('not in this test');
    const given = healths[Math.min(asked++, healths.length - 1)];
    if (given instanceof Error) throw given;
    return { data: { ...HEALTH, checked_at: now(), ...given } };
  });
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 0, gcTime: 0 } } })}><HealthPage /></QueryClientProvider>);
};
const row = (name: string) => within(screen.getByText(name, { selector: 'b' }).closest('li')!);
beforeEach(() => { get.mockReset(); mockIsAdmin = true; });

test('every line, as drawn', async () => {
  show({ github: MORNINGS.Main.health.github });
  expect(await screen.findByText('Checked just now. Everything a reader needs is working.')).toBeVisible();
  const lines: [string, string, string, string, string][] = [
    ['Website', 'Up', 'auditgava.com and auditgava.org both open.', 'Open the website', 'https://www.auditgava.com/'],
    ['Server', 'Up', 'It answers the website’s requests.', 'Open Render', 'https://dashboard.render.com/'],
    ['Database', 'Up', '9,539 findings, 47 counties, 102 loans.', 'Open Supabase', 'https://supabase.com/dashboard'],
    ['GitHub', 'Locked', 'The account is locked over billing. The nightly load and new versions can’t run.', 'Open billing', 'https://github.com/settings/billing'],
    ['Error log', '0 new', 'Nothing new since yesterday.', 'Open Sentry', 'https://audit-gava.sentry.io/issues/'],
    ['Visitors', 'Normal', 'No sudden jump from robots.', 'Open Vercel', 'https://vercel.com/'],
  ];
  for (const [name, value, note, button, href] of lines) {
    expect(row(name).getByText(value)).toBeVisible();
    expect(row(name).getByText(note)).toBeVisible();
    const link = row(name).getByRole('link', { name: button });
    expect(link.getAttribute('href')).toContain(href);
    expect(link).toHaveAttribute('target', '_blank');
  }
  const version = within(screen.getByRole('region', { name: 'Version' }));
  expect(version.getByText('On the site since').nextSibling).toHaveTextContent(/^\d+ December, \d+:\d\d [ap]m$/);
  expect(version.getByText('Ready and waiting').nextSibling).toHaveTextContent('1 update');
  expect(version.getByText('What holds it').nextSibling).toHaveTextContent('GitHub is locked');
  expect(screen.getByText('You get an email when the site goes down or the load doesn’t start.')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Change alerts' })).toHaveAttribute('href', '/admin/settings/alerts');
});

test('without the keys, two lines say "Not connected yet" and keep their button', async () => {
  show({ errors: { state: 'not_connected', found: null }, visitors: { state: 'not_connected', now: null }, version: { ...HEALTH.version, state: 'not_connected', since: null } });
  await screen.findByText(/^Checked just now/);
  for (const [name, button] of [['Error log', 'Open Sentry'], ['Visitors', 'Open Vercel']]) {
    expect(row(name).getByText('Not connected yet')).toBeVisible();
    expect(row(name).getByRole('link', { name: button })).toBeVisible();
  }
  expect(screen.queryByText('0 new')).not.toBeInTheDocument();
  expect(screen.queryByText('Normal')).not.toBeInTheDocument();
  expect(screen.getByText('On the site since').nextSibling).toHaveTextContent('Not connected yet');
  expect(screen.queryByText('What holds it')).not.toBeInTheDocument();
});

test('while the server is looking it asks again by itself', async () => {
  show({ checked_at: null, checking: true, website: { state: 'unknown', addresses: [] } }, {});
  expect(await screen.findByText('We are checking now.')).toBeVisible();
  expect(row('Website').getByText('Can’t tell')).toBeVisible();
  expect(await screen.findByText(/^Checked just now/, {}, { timeout: 4_000 })).toBeVisible();
});

test('"Check again" has the server look again', async () => {
  show({});
  await screen.findByText(/^Checked just now/);
  const button = screen.getByRole('button', { name: 'Check again' });
  await waitFor(() => expect(button).toBeEnabled());
  get.mockClear();
  fireEvent.click(button);
  await waitFor(() => expect(get).toHaveBeenCalledWith('/admin/health', { params: { again: true }, signal: undefined }));
  await waitFor(() => expect(button).toBeEnabled());
});

test('with no server nothing is called up', async () => {
  show(Error('down'));
  expect(await screen.findByRole('alert')).toHaveTextContent('We can’t reach the server, so we don’t know if the site is OK.');
  expect(screen.queryByText('Up')).not.toBeInTheDocument();
  expect(screen.getByText('We can’t tell right now.')).toBeVisible();
});

test('an old check says when it was', async () => {
  show({ checked_at: new Date(Date.now() - 10 * 60_000).toISOString() });
  expect(await screen.findByText(/^Checked at \d+:\d\d [ap]m\. Everything a reader needs is working\.$/)).toBeVisible();
});

describe('the other answers', () => {
  const org = (one: 'up' | 'down', two: 'up' | 'down'): Health['website'] => ({ state: 'down', addresses: [{ address: 'auditgava.com', state: one }, { address: 'auditgava.org', state: two }] });
  test('the website', () => {
    expect(websiteLine({ ...HEALTH, website: org('up', 'down') })).toEqual({ value: 'Down', tone: 'bad', note: 'auditgava.org doesn’t open.' });
    expect(websiteLine({ ...HEALTH, website: org('down', 'down') }, true).note).toBe('Neither address opens');
    expect(everythingLine({ ...HEALTH, website: org('up', 'down') })).toBe('The website doesn’t open for everybody.');
  });
  test('the database', () => {
    const database = { state: 'down', findings: null, counties: null, loans: null } as const;
    expect(databaseLine({ ...HEALTH, database })).toEqual({ value: 'Down', tone: 'bad', note: 'It doesn’t answer.' });
    expect(everythingLine({ ...HEALTH, database })).toBe('The database doesn’t answer, so pages have no new figures.');
  });
  test.each([['on_time', 'Working', 'Started on time'], ['late', 'Working', 'Started late'], ['not_started', 'Didn’t start', 'The last load'], [null, 'Working', 'Answering']] as const)('GitHub %s', (last_load, value, note) => {
    expect(githubLine({ ...HEALTH, github: { state: 'ok', asked_at: null, last_load } }, true)).toMatchObject({ value, note });
  });
  test('GitHub that can’t be read', () => {
    expect(githubLine({ ...HEALTH, github: null }).note).toBe('We can’t tell right now.');
    expect(githubLine({ ...HEALTH, github: { state: 'unreadable', asked_at: null, last_load: null } }).tone).toBe('unsure');
  });
  test('the error log and the visitors', () => {
    expect(errorsLine({ ...HEALTH, errors: { state: 'ok', found: { new: 1, more: false } } })).toEqual({ value: '1 new', tone: 'bad', note: '1 new problem since yesterday.' });
    expect(errorsLine({ ...HEALTH, errors: { state: 'ok', found: { new: 100, more: true } } }).note).toBe('At least 100 new problems since yesterday.');
    expect(errorsLine({ ...HEALTH, errors: { state: 'unknown', found: null } }).value).toBe('Can’t tell');
    expect(visitorsLine({ ...HEALTH, visitors: { state: 'ok', now: 'jump' } }).note).toBe('Many more robots than usual are on the site.');
    expect(visitorsLine({ ...HEALTH, visitors: { state: 'unknown', now: null } }).value).toBe('Can’t tell');
  });
  test.each([[{ site_down: false, load_not_started: false }, 'You don’t get an email yet when the site goes down or the load doesn’t start.'],
    [{ site_down: true, load_not_started: false }, 'You get an email when the site goes down. You don’t get one when the load doesn’t start.'],
    [{ site_down: false, load_not_started: true }, 'You get an email when the load doesn’t start. You don’t get one when the site goes down.'],
    [null, 'We can’t tell right now if you get an email.']])('the emails %j', (emails, words) => { expect(emailsLine({ ...HEALTH, emails })).toBe(words); });
  test.each([{ website: { state: 'fine', addresses: [] } }, { database: { ...HEALTH.database, loans: -1 } }, { checking: 'no' }, { checked_at: 'yesterday' }, { errors: { state: 'ok', found: 0 } }, { emails: { site_down: 1 } }])('a wrong shape is refused: %j', wrong => {
    expect(() => readHealth({ ...HEALTH, ...wrong })).toThrow(/^Invalid admin/);
  });
});

test('somebody who is no longer an admin asks for nothing', () => {
  mockIsAdmin = false;
  show({});
  expect(get).not.toHaveBeenCalled();
});

test('the old address sends the reader here', async () => {
  const { redirect } = jest.requireMock('next/navigation');
  const { default: Status } = await import('@/app/status/page');
  Status();
  expect(redirect).toHaveBeenCalledWith('/admin/health');
});
