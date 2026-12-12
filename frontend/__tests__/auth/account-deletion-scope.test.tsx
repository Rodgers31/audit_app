import AccountDataActions from '@/components/account/AccountDataActions';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const mockDeleteAccount = jest.fn();
const mockLogout = jest.fn();
const mockReplace = jest.fn();

jest.mock('@/lib/auth/AuthProvider', () => ({
  useAuth: () => ({ deleteAccount: mockDeleteAccount, logout: mockLogout }),
}));
jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: mockReplace }) }));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

it('explains current deletion and backup scope before requesting an explicit confirmation', async () => {
  let completed!: () => void;
  mockDeleteAccount.mockReturnValueOnce(new Promise<void>(resolve => { completed = resolve; }));
  render(<AccountDataActions accountId='synthetic-account' />);
  const scope = 'Deletes your account, watchlist and alerts now. Your newsletter subscription stays as it is. Supabase keeps the last seven daily database backups. A backup made before you delete your account may still contain your data.';
  const launch = screen.getByRole('button', { name: 'Delete my account' });
  expect(launch).toHaveAccessibleDescription(scope);
  fireEvent.click(launch);
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveAccessibleDescription(scope);
  const confirm = within(dialog).getByRole('button', { name: 'Delete my account' });
  expect(confirm).toBeDisabled();
  expect(mockDeleteAccount).not.toHaveBeenCalled();
  fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'DELETE' } });
  fireEvent.click(confirm);
  expect(mockDeleteAccount).toHaveBeenCalledTimes(1);
  expect(mockDeleteAccount).toHaveBeenCalledWith('synthetic-account');
  completed();
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Account deleted'));
});
