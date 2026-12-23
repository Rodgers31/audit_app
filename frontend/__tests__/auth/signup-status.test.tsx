import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import AuthModal from '@/components/AuthModal';
import { LangProvider } from '@/lib/i18n/LangProvider';

const mockRegister = jest.fn();
const actualFetch = global.fetch;
const consentFetch = jest.fn();

jest.mock('@/lib/auth/AuthProvider', () => ({
  useAuth: () => ({ register: mockRegister }),
}));

async function fillAndSubmit(container: HTMLElement, signupLabel = 'Create an account') {
  const submit = screen.getByRole('button', { name: signupLabel });
  await waitFor(() => expect(submit).toBeEnabled());
  fireEvent.change(container.querySelector('input[type=email]')!, { target: { value: 'reader@example.test' } });
  fireEvent.change(container.querySelector('input[type=password]')!, { target: { value: 'example-only' } });
  await act(async () => { fireEvent.click(submit); });
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

beforeEach(() => {
  mockRegister.mockReset();
  consentFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ active: false, notice: null }) });
  global.fetch = consentFetch;
  localStorage.removeItem('auditgava-lang');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());
afterAll(() => { global.fetch = actualFetch; });

it('keeps pending signup open and focuses the localized confirmation instructions', async () => {
  localStorage.setItem('auditgava-lang', 'sw');
  mockRegister.mockResolvedValue({ status: 'confirmation_pending' });
  const onClose = jest.fn();
  const { container } = render(<LangProvider><AuthModal isOpen onClose={onClose} initialMode='register' /></LangProvider>);

  await fillAndSubmit(container, 'Fungua akaunti');
  const status = await screen.findByRole('status');
  expect(status).toHaveTextContent('Ukipokea kiungo cha kuthibitisha');
  expect(status).toHaveFocus();
  expect(container.querySelector('input[type=password]')).toBeNull();
  expect(onClose).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Rudi kwenye ukurasa wa kuingia' }));
  expect(screen.getByRole('button', { name: 'Nitumie kiungo cha kuingia' })).toBeEnabled();
  expect(container.querySelector('input[type=password]')).toBeNull();
});

it('preserves the optional display name and closes immediately signed-in signup', async () => {
  mockRegister.mockResolvedValue({ status: 'signed_in' });
  const onClose = jest.fn();
  const { container } = render(<AuthModal isOpen onClose={onClose} initialMode='register' />);
  fireEvent.change(screen.getByLabelText('Display name (optional)'), { target: { value: 'Reader' } });
  await fillAndSubmit(container);
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(mockRegister).toHaveBeenCalledWith('reader@example.test', 'example-only', 'Reader');
  expect(screen.queryByRole('status')).toBeNull();
});

it('does not replace a later sign-in view with an older signup confirmation', async () => {
  let complete!: (result: { status: 'confirmation_pending' }) => void;
  mockRegister.mockReturnValue(new Promise(resolve => { complete = resolve; }));
  const onClose = jest.fn();
  const { container } = render(<AuthModal isOpen onClose={onClose} initialMode='register' />);
  await fillAndSubmit(container);
  fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));
  await act(async () => { complete({ status: 'confirmation_pending' }); });
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByRole('button', { name: 'Email me a sign-in link' })).toBeEnabled();
  expect(onClose).not.toHaveBeenCalled();
});

it('shows the exact active notice and sends only the issued intent to Supabase signup', async () => {
  const notice = {
    version: 'synthetic-v1', language: 'en', wording: 'I am 18 or older. I agree to the account terms and acknowledge the privacy notice. Read',
    terms_version: 't1', terms_path: '/terms/t1', terms_label: 'Test terms',
    privacy_version: 'p1', privacy_path: '/privacy/p1', privacy_label: 'Test privacy',
    sha256: 'a'.repeat(64),
  };
  const token = 'b'.repeat(64);
  consentFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ active: true, notice }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ token }) });
  mockRegister.mockResolvedValue({ status: 'confirmation_pending' });
  const { container } = render(<AuthModal isOpen onClose={jest.fn()} initialMode='register' />);
  const checkbox = await screen.findByRole('checkbox');
  expect(checkbox).not.toBeChecked();
  expect(checkbox).toHaveAccessibleName(/^I am 18 or older\. I agree to the account terms and acknowledge the privacy notice\. Read Test terms and Test privacy\s*\.$/);
  expect(screen.getByRole('link', { name: 'Test terms' })).toHaveAttribute('href', '/terms/t1');
  expect(screen.getByRole('link', { name: 'Test privacy' })).toHaveAttribute('href', '/privacy/p1');
  expect(screen.getByRole('button', { name: 'Create an account' })).toBeDisabled();
  expect(mockRegister).not.toHaveBeenCalled();
  fireEvent.click(checkbox);
  await fillAndSubmit(container);
  expect(await screen.findByRole('status')).toBeVisible();
  expect(JSON.parse(consentFetch.mock.calls[1][1].body)).toEqual({
    email: 'reader@example.test', accepted: true, notice_version: notice.version,
    notice_language: notice.language, notice_sha256: notice.sha256,
  });
  expect(mockRegister).toHaveBeenCalledWith('reader@example.test', 'example-only', undefined, token);
});

it('withholds signup if the active offer lacks a notice in the selected language', async () => {
  consentFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ active: true, notice: null }) });
  render(<AuthModal isOpen onClose={jest.fn()} initialMode='register' />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Please try again.');
  expect(screen.getByRole('button', { name: 'Create an account' })).toBeDisabled();
  expect(mockRegister).not.toHaveBeenCalled();
});

it('refreshes an expired signup offer and requires agreement to the replacement notice', async () => {
  const oldNotice = {
    version: 'synthetic-v1', language: 'en', wording: 'Earlier rehearsal agreement.',
    terms_version: 't1', terms_path: '/terms/t1', terms_label: 'Test terms',
    privacy_version: 'p1', privacy_path: '/privacy/p1', privacy_label: 'Test privacy',
    sha256: 'a'.repeat(64),
  };
  const notice = { ...oldNotice, version: 'synthetic-v2', wording: 'Replacement rehearsal agreement.', sha256: 'b'.repeat(64) };
  consentFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ active: true, notice: oldNotice }) })
    .mockResolvedValueOnce({ ok: false, status: 409 })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ active: true, notice }) });
  const { container } = render(<AuthModal isOpen onClose={jest.fn()} initialMode='register' />);
  fireEvent.click(await screen.findByRole('checkbox'));
  await fillAndSubmit(container);
  expect(await screen.findByText(notice.wording)).toBeVisible();
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  expect(screen.getByRole('button', { name: 'Create an account' })).toBeDisabled();
  expect(mockRegister).not.toHaveBeenCalled();
});
