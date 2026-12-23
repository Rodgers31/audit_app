import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AuthModal from '@/components/AuthModal';
import NewsletterBanner from '@/components/NewsletterBanner';
import { apiClient } from '@/lib/api/axios';
import { useAuth } from '@/lib/auth/AuthProvider';
import { consentFixtureOrigin } from '@/lib/auth/consent';

jest.mock('@/lib/api/axios', () => ({ apiClient: { post: jest.fn() } }));
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: jest.fn() }));

const actualFetch = global.fetch;
const consentFetch = jest.fn();
const notice = {
  language: 'en', version: 'test-v1', wording: 'Synthetic confirmation notice.',
  privacy_version: 'test-p1', privacy_label: 'Test privacy policy', privacy_path: '/privacy/test-p1',
  sha256: 'a'.repeat(64),
};

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
beforeEach(() => {
  jest.clearAllMocks();
  consentFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ active: false, notice: null }) });
  global.fetch = consentFetch;
});
afterAll(() => { global.fetch = actualFetch; });

async function subscribe() {
  render(<NewsletterBanner />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Subscribe' })).toBeEnabled());
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'reader@example.test' } });
  fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
}

it('keeps the compact public wording and privacy link while the consent offer is dormant', async () => {
  render(<NewsletterBanner />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Subscribe' })).toBeEnabled());
  expect(screen.getByRole('heading', { name: 'Audit and budget updates by email' })).toBeVisible();
  expect(screen.getByText('No account required.')).toBeVisible();
  expect(screen.getByRole('textbox', { name: 'Your email' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/privacy');
  expect(screen.queryByText(/local test|we’ll email you when/i)).toBeNull();
});

it.each([
  ['subscribed', 'You’re subscribed.'],
  ['already_subscribed', 'This email is already subscribed to our newsletter.'],
  ['resubscribed', 'Welcome back! Your subscription has been reactivated.'],
])('reflects the current single-opt-in response %s', async (status, wording) => {
  jest.mocked(apiClient.post).mockResolvedValue({ data: { status } });
  await subscribe();
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(wording));
  expect(apiClient.post).toHaveBeenCalledWith('/newsletter/subscribe', { email: 'reader@example.test' });
  expect(screen.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/privacy');
});

it.each(['pending', 'confirmed', '', null])('refuses unproven success from the real API: %s', async status => {
  jest.mocked(apiClient.post).mockResolvedValue({ data: { status } });
  await subscribe();
  expect(await screen.findByRole('alert')).toHaveTextContent('Please try again');
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  expect(screen.getByRole('textbox', { name: 'Your email' })).toHaveValue('reader@example.test');
});

it('offers the signed-link recovery on refusal and keeps the form usable', async () => {
  jest.mocked(apiClient.post).mockRejectedValue({ response: { status: 403 } });
  await subscribe();
  expect(await screen.findByRole('alert')).toHaveTextContent('Use the signed link');
  expect(screen.getByRole('button', { name: 'Subscribe' })).toBeEnabled();
});

it('shows the reviewed offer and submits only its exact language and fingerprint', async () => {
  consentFetch
    .mockResolvedValueOnce({ ok: true, json: async () => ({ active: true, notice }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'pending' }) });
  await subscribe();
  expect(await screen.findByRole('link', { name: 'Test privacy policy' })).toHaveAttribute('href', '/privacy/test-p1');
  expect(screen.getByText(notice.wording)).toBeVisible();
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('check your inbox to confirm'));
  expect(apiClient.post).not.toHaveBeenCalled();
  expect(consentFetch.mock.calls[1][0]).toMatch(/\/api\/v1\/newsletter\/subscribe$/);
  expect(consentFetch.mock.calls[1][1]).toMatchObject({
    credentials: 'omit', referrerPolicy: 'no-referrer',
    body: JSON.stringify({
      email: 'reader@example.test', notice_version: notice.version, notice_language: notice.language,
      notice_sha256: notice.sha256,
    }),
  });
});

it('does not use the legacy endpoint when the active notice is unavailable', async () => {
  consentFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ active: true, notice: null }) });
  render(<NewsletterBanner />);
  expect(await screen.findByText('The newsletter notice is unavailable in this language.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Subscribe' })).toBeDisabled();
  expect(apiClient.post).not.toHaveBeenCalled();
});

it('reloads a stale notice and keeps the address for a fresh, explicit submission', async () => {
  const replacement = { ...notice, version: 'test-v2', wording: 'New notice for review.', sha256: 'b'.repeat(64) };
  consentFetch
    .mockResolvedValueOnce({ ok: true, json: async () => ({ active: true, notice }) })
    .mockResolvedValueOnce({ ok: false, status: 409 })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ active: true, notice: replacement }) });
  await subscribe();
  expect(await screen.findByText(replacement.wording)).toBeVisible();
  expect(screen.getByRole('textbox')).toHaveValue('reader@example.test');
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  expect(consentFetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1);
});

it('preserves the existing signup call shape and links both policies', async () => {
  const register = jest.fn().mockResolvedValue({ status: 'signed_in' });
  jest.mocked(useAuth).mockReturnValue({ register } as unknown as ReturnType<typeof useAuth>);
  const onClose = jest.fn();
  render(<AuthModal isOpen onClose={onClose} initialMode='register' />);
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
  expect(screen.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/privacy');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Create an account' })).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'reader@example.test' } });
  fireEvent.change(screen.getByLabelText('Password', { exact: true }), { target: { value: 'example-only' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create an account' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(register).toHaveBeenCalledWith('reader@example.test', 'example-only', undefined);
});

it('refuses the fixture outside development even with an explicit loopback URL', () => {
  const previous = process.env.NEXT_PUBLIC_CONSENT_FIXTURE_ORIGIN;
  try {
    process.env.NEXT_PUBLIC_CONSENT_FIXTURE_ORIGIN = 'http://127.0.0.1:8265';
    expect(consentFixtureOrigin('http://127.0.0.1:3265')).toBeNull();
    expect(consentFixtureOrigin('https://preview.example.test')).toBeNull();
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_CONSENT_FIXTURE_ORIGIN;
    else process.env.NEXT_PUBLIC_CONSENT_FIXTURE_ORIGIN = previous;
  }
});

it('keeps sign-in and password reset independent of signup consent', async () => {
  const login = jest.fn().mockRejectedValue(new Error('Invalid login credentials'));
  const resetPassword = jest.fn().mockResolvedValue(undefined);
  const register = jest.fn();
  jest.mocked(useAuth).mockReturnValue({ login, resetPassword, register } as unknown as ReturnType<typeof useAuth>);
  const { container } = render(<AuthModal isOpen onClose={jest.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Use a password instead' }));
  fireEvent.change(container.querySelector('input[type=email]')!, { target: { value: 'reader@example.test' } });
  fireEvent.change(container.querySelector('input[type=password]')!, { target: { value: 'example-only' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(login).toHaveBeenCalledWith('reader@example.test', 'example-only'));
  fireEvent.click(await screen.findByRole('button', { name: 'Forgot your password?' }));
  expect(screen.queryByRole('checkbox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Send password reset link' }));
  await waitFor(() => expect(resetPassword).toHaveBeenCalledWith('reader@example.test'));
  expect(register).not.toHaveBeenCalled();
});
