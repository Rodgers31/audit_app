import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AlertsPage from '@/app/admin/settings/alerts/page';
import { ALERT_SETTINGS } from '@/browser-fixtures/admin-redesign/today';
import api from '@/lib/api/axios';
import { readAlerts } from '@/lib/admin/alerts';

jest.mock('next/navigation', () => ({ usePathname: () => '/admin/settings/alerts' }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn(), patch: jest.fn() } }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true, isLoading: false }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'inert-admin' } }) }));
jest.mock('@/components/ThemeToggle', () => ({ __esModule: true, default: () => null }));

const get = api.get as jest.Mock, patch = api.patch as jest.Mock;
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
let saved = { ...ALERT_SETTINGS, time_zone: zone };
async function show(more: object = {}) {
  saved = { ...ALERT_SETTINGS, time_zone: zone, ...more };
  get.mockImplementation(async (path: string) => { if (path === '/admin/alerts') return { data: saved }; throw Error('not in this test'); });
  patch.mockImplementation(async (_: string, sent: { choice: string; on: boolean }) => { saved = { ...saved, choices: { ...saved.choices, [sent.choice]: sent.on } }; return { data: saved }; });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 0, gcTime: 0 } } })}><AlertsPage /></QueryClientProvider>);
  await screen.findByText('Email me when');
}
const box = (name: string) => within(screen.getByRole('region', { name }));
beforeEach(() => { get.mockReset(); patch.mockReset(); });

test('five things to tick, and the note as it would read now', async () => {
  await show();
  expect(box('Alerts').getAllByRole('checkbox').map(tick => tick.closest('label')!.textContent)).toEqual([
    'The night’s load didn’t start', 'The site is down', 'A source misses three nights in a rowOne bad night fixes itself, so it only goes in the morning note',
    'A post didn’t go out', 'A post has waited a week']);
  for (const tick of box('Alerts').getAllByRole('checkbox')) expect(tick).toBeChecked();
  const morning = box('A note every morning');
  for (const words of ['At 7:00 am, good news or bad', 'From AuditGava, 7:00 am', ALERT_SETTINGS.note.subject, ...ALERT_SETTINGS.note.lines]) expect(morning.getByText(words)).toBeVisible();
  expect(morning.getByRole('switch', { name: 'A note every morning' })).toBeChecked();
  expect(screen.queryByText(/A reader reports a mistake/)).not.toBeInTheDocument();
  expect(screen.queryByText('Emails are off.')).not.toBeInTheDocument();
});

test('a change is saved at once, and the page says so', async () => {
  await show();
  fireEvent.click(screen.getByRole('checkbox', { name: /The site is down/ }));
  expect(await box('Alerts').findByText('Saved')).toBeVisible();
  expect(patch).toHaveBeenCalledWith('/admin/alerts', { choice: 'site_down', on: false, time_zone: zone });
  expect(screen.getByRole('checkbox', { name: /The site is down/ })).not.toBeChecked();
  fireEvent.click(screen.getByRole('switch', { name: 'A note every morning' }));
  expect(await box('A note every morning').findByText('Saved')).toBeVisible();
  expect(box('Alerts').queryByText('Saved')).not.toBeInTheDocument();
});

test('a change that was not saved goes back, and the page says so', async () => {
  await show();
  patch.mockRejectedValue(Error('down'));
  const tick = screen.getByRole('checkbox', { name: /The site is down/ });
  fireEvent.click(tick);
  expect(await screen.findByText('That wasn’t saved. Try again.')).toBeVisible();
  expect(tick).toBeChecked();
});

test('two quick changes are both kept', async () => {
  await show();
  await act(async () => {
    fireEvent.click(screen.getByRole('checkbox', { name: /The site is down/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /A post has waited a week/ }));
  });
  await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
  await screen.findByText('Saved');
  expect(screen.getByRole('checkbox', { name: /The site is down/ })).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: /A post has waited a week/ })).not.toBeChecked();
});

test.each([['switched_off', /Nothing is sent until they are turned on, on the server/], ['no_email', /The server has no email settings yet/]])('while emails are off it says so: %s', async (off, words) => {
  await show({ off });
  expect(screen.getByText('Emails are off.').closest('div')).toHaveTextContent(words);
  expect(screen.getByRole('checkbox', { name: /The site is down/ })).toBeEnabled();
});

test('7:00 am somewhere else is named', async () => {
  await show({ time_zone: zone === 'Asia/Kathmandu' ? 'America/Chicago' : 'Asia/Kathmandu' });
  expect(screen.getByText(/^At 7:00 am, .+ time, good news or bad$/)).toBeVisible();
});

test('a note that can’t be worked out is not made up', async () => {
  await show({ note: null });
  expect(screen.getByText('We can’t show the note right now.')).toBeVisible();
});

test('with no server it does not show a single box as ticked', async () => {
  get.mockRejectedValue(Error('down'));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 0, gcTime: 0 } } })}><AlertsPage /></QueryClientProvider>);
  expect(await screen.findByRole('alert')).toHaveTextContent('We can’t reach the server, so we don’t know which emails you get.');
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
});

test.each([{ choices: { ...ALERT_SETTINGS.choices, morning: 'yes' } }, { off: 'maybe' }, { note: { subject: 1, lines: [] } }, { note: { subject: 'x', lines: 'x' } }])('a wrong shape is refused: %j', wrong => {
  expect(() => readAlerts({ ...ALERT_SETTINGS, ...wrong })).toThrow();
});
