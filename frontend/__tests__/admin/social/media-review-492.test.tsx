import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SocialMedia from '@/components/admin/social/SocialMedia';
import AddPicture from '@/components/admin/pictures/AddPicture';
import { addPicture, drawFiles } from '../../../tests/addPicture';
import api from '@/lib/api/axios';
import { decodeMediaAsset, decodeMediaCapabilities, decodeMediaUsage, MediaCapabilities, MediaMime } from '@/lib/api/socialMedia';

jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: '00000000-0000-4000-8000-000000000001' } }) }));
const get = api.get as jest.Mock, post = api.post as jest.Mock;
function capabilities(allowed: MediaMime[], reason: string | null = null): MediaCapabilities {
  return { upload_available: allowed.length > 0, library_available: true, allowed_mime_types: allowed, max_image_bytes: 10485760, max_video_bytes: 52428800, unavailable_reason: reason };
}
function mount(tree: React.ReactNode) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{tree}</QueryClientProvider>);
}
beforeEach(() => jest.clearAllMocks());

test.each([
  { allowed: ['image/jpeg', 'image/png', 'video/mp4'], words: 'Use a JPEG or PNG picture, or an MP4 video.' },
  { allowed: ['image/jpeg', 'image/png'], words: 'Use a JPEG or PNG picture.' },
] as { allowed: MediaMime[]; words: string }[])('what can be added follows what the store takes: $allowed', async ({ allowed, words }) => {
  get.mockResolvedValue({ data: capabilities(allowed) });
  mount(<AddPicture onAdded={jest.fn()} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Choose a file' })).toBeEnabled());
  const input = screen.getByLabelText('Choose a file', { selector: 'input' });
  expect(input).toHaveAttribute('accept', allowed.join(','));
  fireEvent.change(input, { target: { files: [new File(['x'], 'plan.gif', { type: 'image/gif' })] } });
  expect(screen.getByRole('alert')).toHaveTextContent(words);
});

test('an open panel stops taking uploads when the store goes off', async () => {
  drawFiles(); get.mockResolvedValue({ data: capabilities(['image/png']) });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><SocialMedia label='Post' media={[]} onChange={jest.fn()} /></QueryClientProvider>);
  await addPicture({ save: false });
  get.mockResolvedValue({ data: capabilities([], 'Required media inspectors are unavailable.') });
  await act(async () => { await qc.invalidateQueries(); });
  expect(await screen.findByText('Pictures can’t be saved yet. The picture store is off.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save it' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Save it' }));
  expect(post).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Close' })).toBeEnabled();
});

const usage = { asset: { id: '00000000-0000-4000-8000-000000000101', version: 3, filename: 'proof.png', state: 'ready', mime_type: 'image/png', byte_size: 4, sha256: 'a'.repeat(64), width: 2, height: 2, duration_ms: null, default_alt_text: null, safe_error: null, created_at: '2026-10-18T00:00:00Z' }, references: [], total: 0, page: 1, page_size: 20, has_more: false, archive_eligible: true, archive_reason: 'x' };
test.each([{ ...usage, total: 1 }, { ...usage, has_more: true }, { ...usage, page_size: true }, { ...usage, extra: 'not allowed' }])('which posts use a picture is refused in another shape: %#', input => {
  expect(() => decodeMediaUsage(usage)).not.toThrow();
  expect(() => decodeMediaUsage(input)).toThrow();
});

test.each([...Array.from({ length: 32 }, (_, i) => i), 127])('client rejects filename control U+%i already rejected at the request boundary', codepoint => {
  expect(() => decodeMediaAsset({ id: '00000000-0000-4000-8000-000000000101', version: 1, filename: `bad${String.fromCharCode(codepoint)}.png`, state: 'pending', mime_type: null, byte_size: null, sha256: null, width: null, height: null, duration_ms: null, default_alt_text: null, safe_error: null, created_at: new Date().toISOString() })).toThrow('The media service returned an invalid response.');
});

const contradictory = [
  { ...capabilities([]), upload_available: true },
  { ...capabilities(['image/png']), upload_available: false },
  { ...capabilities(['image/png']), upload_available: 1 },
  { ...capabilities(['image/png']), library_available: 'true' },
  { ...capabilities(['image/png']), allowed_mime_types: ['image/png', 'image/png'] },
  { ...capabilities(['image/png']), allowed_mime_types: ['image/svg+xml'] },
  { ...capabilities(['image/png']), max_image_bytes: 0 },
  { ...capabilities(['image/png']), max_video_bytes: 52428801 },
];
test.each(contradictory)('contradictory capabilities fail closed in decoder and mounted editor: %#', async data => {
  expect(() => decodeMediaCapabilities(data)).toThrow('The media service returned an invalid response.');
  get.mockResolvedValue({ data });
  mount(<SocialMedia label='Master' media={[]} onChange={jest.fn()} />);
  await waitFor(() => expect(screen.getByText('We can’t tell right now if pictures can be added. The ones here are kept.')).toBeInTheDocument());
  const button = screen.getByRole('button', { name: 'Add a picture or video' });
  expect(button).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Pick one you added before' })).toBeDisabled();
  fireEvent.click(button);
  expect(screen.queryByText('Drop a picture or video here')).not.toBeInTheDocument();
  expect(post).not.toHaveBeenCalled();
});
import '../../../tests/socialRecoveryCrypto';
