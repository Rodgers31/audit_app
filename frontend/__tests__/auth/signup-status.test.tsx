import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import AuthModal from '@/components/AuthModal';
import { LangProvider } from '@/lib/i18n/LangProvider';

const mockRegister = jest.fn();

jest.mock('@/lib/auth/AuthProvider', () => ({
  useAuth: () => ({ register: mockRegister }),
}));

function fillAndSubmit(container: HTMLElement, signupLabel = 'Create an account') {
  fireEvent.change(container.querySelector('input[type=email]')!, { target: { value: 'reader@example.test' } });
  fireEvent.change(container.querySelector('input[type=password]')!, { target: { value: 'example-only' } });
  fireEvent.click(screen.getByRole('button', { name: signupLabel }));
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

beforeEach(() => {
  mockRegister.mockReset();
  localStorage.removeItem('auditgava-lang');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

it('keeps pending signup open and focuses the localized confirmation instructions', async () => {
  localStorage.setItem('auditgava-lang', 'sw');
  mockRegister.mockResolvedValue({ status: 'confirmation_pending' });
  const onClose = jest.fn();
  const { container } = render(<LangProvider><AuthModal isOpen onClose={onClose} initialMode='register' /></LangProvider>);

  fillAndSubmit(container, 'Fungua akaunti');
  const status = await screen.findByRole('status');
  expect(status).toHaveTextContent('Ukipokea kiungo cha kuthibitisha');
  expect(status).toHaveFocus();
  expect(container.querySelector('input[type=password]')).toBeNull();
  expect(onClose).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Rudi kwenye ukurasa wa kuingia' }));
  expect(screen.getByRole('button', { name: 'Sign In' })).toBeEnabled();
  expect(container.querySelector('input[type=password]')).toHaveValue('');
});

it('preserves the optional display name and closes immediately signed-in signup', async () => {
  mockRegister.mockResolvedValue({ status: 'signed_in' });
  const onClose = jest.fn();
  const { container } = render(<AuthModal isOpen onClose={onClose} initialMode='register' />);
  fireEvent.change(screen.getByLabelText('Display name (optional)'), { target: { value: 'Reader' } });
  fillAndSubmit(container);
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(mockRegister).toHaveBeenCalledWith('reader@example.test', 'example-only', 'Reader');
  expect(screen.queryByRole('status')).toBeNull();
});

it('does not replace a later sign-in view with an older signup confirmation', async () => {
  let complete!: (result: { status: 'confirmation_pending' }) => void;
  mockRegister.mockReturnValue(new Promise(resolve => { complete = resolve; }));
  const onClose = jest.fn();
  const { container } = render(<AuthModal isOpen onClose={onClose} initialMode='register' />);
  fillAndSubmit(container);
  fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));
  await act(async () => { complete({ status: 'confirmation_pending' }); });
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByRole('button', { name: 'Sign In' })).toBeEnabled();
  expect(onClose).not.toHaveBeenCalled();
});
