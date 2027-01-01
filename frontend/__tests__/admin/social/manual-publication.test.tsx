import SocialComposer from '@/components/admin/social/SocialComposer';
import api from '@/lib/api/axios';
import { SocialSystemStatus } from '@/lib/api/social';
import { socialKeys } from '@/lib/hooks/useSocial';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { accounts, actorId, post, publicationReceipt, system, validation } from '../../../tests/socialFixtures';

jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: '00000000-0000-4000-8000-000000000001' } }) }));
const get = api.get as jest.Mock, send = api.post as jest.Mock;
function mount(status: SocialSystemStatus = system, connected = accounts) {
  const p = post(), qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  qc.setQueryData(socialKeys.detail(actorId, p.id), p);
  const tree = render(<QueryClientProvider client={qc}><SocialComposer initialPost={p} accounts={connected} system={status} /></QueryClientProvider>);
  return { ...tree, qc };
}
function healthy() { return { ...system, worker: { state: 'idle', heartbeat_at: new Date().toISOString(), last_scan_at: new Date().toISOString() } }; }
beforeEach(() => {
  jest.clearAllMocks(); window.history.replaceState({}, '', '/admin/social');
  get.mockImplementation(async (path: string) => ({ data: path.endsWith('/media/capabilities') ? { upload_available: false, library_available: true, allowed_mime_types: [], max_image_bytes: 10485760, max_video_bytes: 52428800, unavailable_reason: 'Private uploads are paused for launch acceptance.' } : post() }));
  send.mockImplementation(async (path: string) => ({ data: path.endsWith('/validate') ? validation(post()) : publicationReceipt(post()) }));
});

test('manual media and publication are visible without expanding secondary controls', async () => {
  mount();
  expect(screen.getByRole('button', { name: 'Pick one you added before' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Approve' })).toBeVisible();
  expect(await screen.findByText('New pictures and videos can’t be added yet. You can still pick one you added before.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Add a picture or video' })).toBeDisabled();
});

test('publication readiness explains system, account, worker and saved-validation holds', async () => {
  mount({ ...system, publishing_enabled: false }, [{ ...accounts[0], publishing_enabled: false, connection_state: 'disconnected' }]);
  fireEvent.click(screen.getByText('More'));
  const reasons = screen.getByRole('region', { name: 'One step at a time' });
  expect(within(reasons).getByText(/Posting is off/)).toBeVisible();
  expect(within(reasons).getByText(/AuditGava test Page: posting to this account is off/)).toBeVisible();
  expect(within(reasons).getByText(/AuditGava test Page: this account isn’t connected/)).toBeVisible();
  expect(within(reasons).getByText(/We can’t tell if the part that sends posts is running/)).toBeVisible();
  expect(within(reasons).getByText(/Save and check it first/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Post it now' })).toHaveAccessibleDescription(/Posting is off/);
  expect(send).not.toHaveBeenCalled();
});

test.each(['stale', 'stopped', 'unavailable'])('%s worker blocks immediate delivery but permits a valid future schedule', async state => {
  mount({ ...healthy(), worker: { ...healthy().worker, state } });
  fireEvent.click(screen.getByRole('button', { name: 'Save and check' }));
  await screen.findByText(/Nothing to fix/);
  expect(screen.getByRole('button', { name: 'Post it now' })).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/^Pick a time/));
  fireEvent.change(screen.getByLabelText('Day and time'), { target: { value: '2099-01-05T10:00' } });
  expect(screen.getByRole('button', { name: 'Schedule it' })).toBeEnabled();
  expect(send.mock.calls.every(([path]) => path.endsWith('/validate'))).toBe(true);
});

test('worker freshness expires while the composer stays open', async () => {
  jest.useFakeTimers();
  try {
    mount({ ...healthy(), worker: { state: 'active', heartbeat_at: new Date().toISOString(), last_scan_at: new Date().toISOString() } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and check' }));
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Post it now' })).toBeEnabled();
    act(() => { jest.advanceTimersByTime(45_001); });
    expect(screen.getByRole('button', { name: 'Post it now' })).toBeDisabled();
    fireEvent.click(screen.getByText('More'));
    expect(screen.getByText(/hasn’t reported lately/)).toBeVisible();
  } finally { jest.useRealTimers(); }
});

test('human publication accepts queued receipt without claiming remote publication', async () => {
  mount(healthy());
  fireEvent.click(screen.getByRole('button', { name: 'Save and check' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Post it now' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Post it now' }));
  await screen.findByText(/Sending to 1 account/);
  expect(send.mock.calls.find(([path]) => path.endsWith('/publish'))?.[1]).toMatchObject({ expected_version: 1, revision_id: post().revision_id });
  expect(screen.queryByRole('link', { name: /View Facebook post/ })).not.toBeInTheDocument();
});


test('media availability never offers uploads when only the inspected library is available', async () => {
  get.mockImplementation(async (path: string) => ({ data: path.endsWith('/media/capabilities') ? { upload_available: false, library_available: true, allowed_mime_types: [], max_image_bytes: 10485760, max_video_bytes: 52428800, unavailable_reason: null } : post() }));
  mount();
  expect(await screen.findByText('New pictures and videos can’t be added yet. You can still pick one you added before.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Add a picture or video' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Pick one you added before' })).toBeEnabled();
});


test('server review-attestation refusal explains the missing human review before retry', async () => {
  send.mockImplementation(async (path: string) => {
    if (path.endsWith('/validate')) return { data: validation(post()) };
    throw { isAxiosError: true, response: { status: 422, data: { detail: { code: 'REVIEW_ATTESTATION_REQUIRED', message: 'Review facts and sources before publishing.', request_id: actorId, retryable: false, field_errors: [], target_errors: [] } } } };
  });
  mount(healthy());
  fireEvent.click(screen.getByRole('button', { name: 'Save and check' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Post it now' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Post it now' }));
  await screen.findByText(/Tick “The figure matches the report” first, and name/);
  expect(screen.getByRole('button', { name: 'Post it now' })).toBeDisabled();
  fireEvent.click(screen.getByText('More'));
  expect(within(screen.getByRole('region', { name: 'One step at a time' })).getByText(/This kind of post needs it/)).toBeVisible();
  fireEvent.click(screen.getByRole('checkbox', { name: /The figure matches the report/ }));
  expect(screen.getByRole('button', { name: 'Post it now' })).toBeEnabled();
});
