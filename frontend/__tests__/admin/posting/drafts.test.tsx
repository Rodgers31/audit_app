import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import DraftsPage from '@/app/admin/settings/drafts/DraftsPage';
import api from '@/lib/api/axios';
import { decodeTried } from '@/lib/api/drafts';
import { SocialApiError } from '@/lib/api/social';

const fixtures = jest.requireActual('../../../browser-fixtures/admin-redesign/posting.cjs');
let state: Record<string, unknown> = {};
const mockRun = jest.fn();
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true }) }));
jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
jest.mock('@/lib/hooks/useSocial', () => ({ ...jest.requireActual('@/lib/hooks/useSocial'), useSocialMutation: () => ({ run: mockRun, isPending: false, error: null }) }));

const show = () => render(<QueryClientProvider client={new QueryClient()}><DraftsPage /></QueryClientProvider>);
beforeEach(() => {
  state = {}; mockRun.mockReset();
  (api.get as jest.Mock).mockImplementation(async (path: string) => ({ data: fixtures.answer(new URL(`http://x/api/v1${path}`), state)[1] }));
});
const row = (name: string) => screen.getAllByText(name).map(found => found.closest('li')).find(Boolean)!;

test('a source the server refuses says why, and has no switch', async () => {
  show();
  await screen.findByText('Write drafts for me is off');
  expect(within(row('National Treasury')).queryByRole('switch')).toBeNull();
  expect(row('National Treasury')).toHaveTextContent('Not yet: we don’t keep proof of the day its reports came out.');
  expect(within(row('Auditor-General')).getByRole('switch')).not.toBeChecked();
  expect(row('Auditor-General')).toHaveTextContent('Only when a new report comes out. Its figures can’t be used yet');
});
test('it never says “on” alone while the nightly load writes nothing', async () => {
  state = { drafts: 1, nightly: 'off' };
  show();
  expect(await screen.findByText('Write drafts for me is on, but the nightly load isn’t writing any.')).toBeInTheDocument();
});
test('what the nightly load does is not guessed', async () => {
  state = { drafts: 1, nightly: 'unknown' };
  show();
  expect(await screen.findByText(/we can’t tell yet if the nightly load writes any/)).toBeInTheDocument();
  expect(screen.getAllByText('We can’t tell yet')).toHaveLength(2);
});
test('one source changes and the other choices stay', async () => {
  mockRun.mockResolvedValue({ version: 3, drafts_enabled: false, shadow_enabled: false, source_allowlist: ['cob', 'kra', 'oag'], targets: [] });
  show();
  fireEvent.click(await screen.findByRole('switch', { name: 'Drafts from Auditor-General' }));
  await waitFor(() => expect(screen.getByRole('switch', { name: 'Drafts from Auditor-General' })).toBeChecked());
  expect(mockRun).toHaveBeenCalledWith('/generation/controls', { expected_version: 2, drafts_enabled: false, shadow_enabled: false, source_allowlist: ['cob', 'kra', 'oag'], targets: [], reason: 'Changed in Settings' }, expect.anything(), { method: 'patch' });
});
test('a change somebody else made first is shown, and not overwritten', async () => {
  mockRun.mockRejectedValue(new SocialApiError('VERSION_CONFLICT', 'raw words'));
  show();
  fireEvent.click(await screen.findByRole('switch', { name: 'Write drafts for me' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Somebody changed these while this was open.');
  expect(screen.getByRole('switch', { name: 'Write drafts for me' })).not.toBeChecked();
});
test('“Try it” shows the words and the proof, and writes nothing', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Show me' }));
  expect(await screen.findByText('Nairobi County owes KES 86.9 billion in unpaid bills.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Controller of Budget, p\. 52/ })).toHaveAttribute('href', 'https://cob.go.ke/reports/example.pdf');
  expect(screen.getByText('Would wait for you')).toBeInTheDocument();
  expect(mockRun).not.toHaveBeenCalled(); expect(api.post).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('combobox', { name: 'Source' }), { target: { value: 'kra' } });
  expect(screen.queryByText('Would wait for you')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show me' }));
  expect(await screen.findByText(/It would write nothing today/)).toBeInTheDocument();
});
test('a draft without a safe link to its proof is refused', () => {
  const answer = fixtures.answer(new URL('http://x/api/v1/admin/social/generation/try?source=cob'), {})[1];
  expect(() => decodeTried({ ...answer, proof: { ...answer.proof, url: 'http://cob.go.ke' } })).toThrow();
  expect(() => decodeTried({ ...answer, proof: null })).toThrow();
});
test('the server not answering is not “off”', async () => {
  (api.get as jest.Mock).mockRejectedValue(new Error('x'));
  show();
  expect(await screen.findByText(/we don’t know if drafts are written for you/)).toBeInTheDocument();
  expect(screen.queryByText('Write drafts for me is off')).toBeNull();
});
