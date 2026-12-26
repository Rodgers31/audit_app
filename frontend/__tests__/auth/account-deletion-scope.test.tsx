import AccountDataActions from '@/components/account/AccountDataActions';
import { LangProvider } from '@/lib/i18n/LangProvider';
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

afterEach(() => {
  localStorage.removeItem('auditgava-lang');
  mockDeleteAccount.mockReset();
});

it.each([
  {
    lang: 'en', label: 'Delete my account', completedText: 'Account deleted',
    scope: 'Your account, what you follow and your alerts are deleted now. Your newsletter subscription stays as it is. Supabase makes a backup copy of AuditGava’s app database each day and keeps the last seven. An earlier copy of that database may still have app data linked to your account.',
  },
  {
    lang: 'sw', label: 'Futa akaunti yangu', completedText: 'Akaunti imefutwa',
    scope: 'Akaunti yako, unachofuatilia na arifa zitafutwa sasa. Usajili wako wa jarida hautabadilika. Supabase huhifadhi nakala saba za hivi karibuni za hifadhidata ya programu ya AuditGava, moja kwa kila siku. Nakala ya awali ya hifadhidata hiyo huenda bado ina data ya programu inayohusishwa na akaunti yako.',
  },
  {
    lang: 'plain', label: 'Delete my account', completedText: 'Account deleted',
    scope: 'Your account, what you follow and your alerts are deleted now. Your newsletter subscription stays as it is. Supabase makes a backup copy of AuditGava’s app database each day and keeps the last seven. An earlier copy of that database may still have app data linked to your account.',
  },
])('explains the app database backup scope and requires confirmation in $lang', async ({
  lang, label, completedText, scope,
}) => {
  localStorage.setItem('auditgava-lang', lang);
  let completed!: () => void;
  mockDeleteAccount.mockReturnValueOnce(new Promise<void>(resolve => { completed = resolve; }));
  render(<LangProvider><AccountDataActions accountId='synthetic-account' /></LangProvider>);
  const launch = screen.getByRole('button', { name: label });
  expect(launch).toHaveAccessibleDescription(scope);
  fireEvent.click(launch);
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveAccessibleDescription(scope);
  const confirm = within(dialog).getByRole('button', { name: label });
  expect(confirm).toBeDisabled();
  expect(mockDeleteAccount).not.toHaveBeenCalled();
  fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'DELETE' } });
  fireEvent.click(confirm);
  expect(mockDeleteAccount).toHaveBeenCalledTimes(1);
  expect(mockDeleteAccount).toHaveBeenCalledWith('synthetic-account');
  completed();
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(completedText));
});
