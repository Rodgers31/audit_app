import SocialComposer from '@/components/admin/social/SocialComposer';
import api from '@/lib/api/axios';
import { SocialPost } from '@/lib/api/social';
import { socialKeys } from '@/lib/hooks/useSocial';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { accounts, actorId, deliverySystem, post, publicationReceipt, target, validation } from '../../../tests/socialFixtures';

jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: '00000000-0000-4000-8000-000000000001' } }) }));
jest.mock('@/components/admin/social/GeneratedEvidence', () => () => null);
const get = api.get as jest.Mock, send = api.post as jest.Mock;
let current: SocialPost;
const clients: QueryClient[] = [];
function mount(p = post()) {
  current = p;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  clients.push(qc); qc.setQueryData(socialKeys.detail(actorId, p.id), p);
  render(<QueryClientProvider client={qc}><SocialComposer initialPost={p} accounts={accounts} system={deliverySystem()} /></QueryClientProvider>);
  return qc;
}
async function update(qc: QueryClient, p: SocialPost) {
  current = p;
  await act(async () => { qc.setQueryData(socialKeys.detail(actorId, p.id), p); });
}
beforeEach(() => {
  jest.clearAllMocks(); window.history.replaceState({}, '', '/admin/social');
  get.mockImplementation(async (path: string) => ({ data: path.endsWith('/media/capabilities') ? { upload_available: false, library_available: true, allowed_mime_types: [], max_image_bytes: 10485760, max_video_bytes: 52428800, unavailable_reason: null } : current }));
  send.mockImplementation(async (path: string) => ({ data: path.endsWith('/validate') ? validation(current) : current }));
});
afterEach(() => { cleanup(); clients.splice(0).forEach(qc => qc.clear()); });

test('own generated publication reconciles its clean delivery version without inventing a new content revision or clearing human review', async () => {
  const p = post({ origin_type: 'generated', editorial_state: 'pending_review' });
  send.mockImplementation(async (path: string) => {
    if (path.endsWith('/validate')) return { data: validation(current) };
    const due = new Date().toISOString();
    current = post({ ...current, version: current.version + 1, editorial_state: 'approved', targets: [{ ...target('queued'), next_action_at: due }], publication: { revision_id: current.revision_id, scheduled_for: due, schedule_timezone: 'UTC', requested_local_time: due.slice(0, -1) } });
    return { data: publicationReceipt(current) };
  });
  mount(p);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Post it now' })).toBeEnabled());
  fireEvent.click(await screen.findByRole('checkbox', { name: /The figure matches the report/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Post it now' }));
  await screen.findByText(/Sending to 1 account/);
  await screen.findByText(/^Approved\. It goes out .* If you change the words/);
  expect(screen.queryByRole('button', { name: 'Use theirs' })).not.toBeInTheDocument();
  expect(screen.queryByText(/newer.*(revision|post version) is available/i)).not.toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: /The figure matches the report/ })).toBeChecked();
  expect(screen.queryByRole('link', { name: /View Facebook post/ })).not.toBeInTheDocument();
  expect(send.mock.calls.map(([path]) => path.split('/').at(-1))).toEqual(['validate', 'publish']);
});

test('clean same-revision status refresh updates the post version without resetting input or attestation', async () => {
  const p = post(), qc = mount(p);
  fireEvent.click(await screen.findByRole('checkbox', { name: /The figure matches the report/ }));
  await update(qc, post({ ...p, version: 2, editorial_state: 'approved', targets: [target('ready')], publication: {} }));
  await screen.findByText(/^Approved\. It goes out once posting is on/);
  expect(screen.getByLabelText('Words')).toHaveValue(p.document.master.text);
  expect(screen.getByRole('checkbox', { name: /The figure matches the report/ })).toBeChecked();
  expect(screen.queryByRole('button', { name: 'Use theirs' })).not.toBeInTheDocument();
  expect(send).not.toHaveBeenCalled();
});

test('same-revision delivery refresh preserves dirty local text and explicit stale review', async () => {
  const p = post(), qc = mount(p);
  fireEvent.change(screen.getByLabelText('Words'), { target: { value: 'Keep this local edit.' } });
  await update(qc, post({ ...p, version: 2, editorial_state: 'pending_review' }));
  expect(screen.getByLabelText('Words')).toHaveValue('Keep this local edit.');
  expect(await screen.findByText(/The other admin saved it at/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save for later' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'See both' }));
  expect(within(screen.getByRole('heading', { name: 'Yours' }).parentElement!).getByText('Keep this local edit.')).toBeVisible();
});

test.each(['new revision', 'conflicting content'])('%s cannot silently overwrite a clean draft', async change => {
  const p = post(), qc = mount(p);
  await update(qc, post({ ...p, version: 2, ...(change === 'new revision' ? { revision_id: '00000000-0000-4000-8000-000000000042' } : { document: { ...p.document, master: { ...p.document.master, text: 'Different saved content.' } } }) }));
  expect(screen.getByLabelText('Words')).toHaveValue(p.document.master.text);
  await screen.findByText(/The other admin saved it at/);
  expect(screen.getByRole('button', { name: 'Use theirs' })).toBeEnabled();
});

test('an in-flight command defers clean status reconciliation until its response settles', async () => {
  let finish: (value: unknown) => void = () => { throw new Error('Validation did not start'); };
  const p = post(), qc = mount(p);
  send.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  fireEvent.click(screen.getByRole('button', { name: 'Save and check' }));
  await update(qc, post({ ...p, version: 2, editorial_state: 'pending_review' }));
  expect(screen.queryByRole('button', { name: 'Drop it' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Use theirs' })).not.toBeInTheDocument();
  await act(async () => { finish({ data: validation(p) }); });
  await screen.findByRole('button', { name: 'Drop it' });
  expect(screen.queryByRole('button', { name: 'Use theirs' })).not.toBeInTheDocument();
});


test('a generated ready authorization still validates the refreshed post version before human publication', async () => {
  const p=post({origin_type:'generated',editorial_state:'pending_review'}),qc=mount(p);
  await waitFor(()=>expect(send).toHaveBeenCalledTimes(1));
  await update(qc,post({...p,version:2,editorial_state:'approved',targets:[target('ready')],publication:{scheduled_for:null}}));
  await screen.findByText(/^Approved\. It goes out once posting is on/);
  await waitFor(()=>expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls.map(([path,body])=>({action:path.split('/').at(-1),version:body.expected_version}))).toEqual([{action:'validate',version:1},{action:'validate',version:2}]);
  await waitFor(()=>expect(screen.getByRole('button',{name:'Post it now'})).toBeEnabled());
});
