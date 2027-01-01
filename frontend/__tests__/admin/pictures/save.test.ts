import { FIGURES } from '@/app/admin-kit-preview/samples';
import { pictureName } from '@/lib/admin/pictureMatch';
import { pictureSizes } from '@/lib/admin/pictureFit';
import { fetchPicture, pictureWords, storePicture } from '@/lib/admin/savePicture';
import { putMediaFile, socialMediaApi, type MediaCapabilities } from '@/lib/api/socialMedia';
import { SocialApiError } from '@/lib/api/social';
import { FIGURES as HARD } from '@/browser-fixtures/admin-redesign/figures.cjs';

jest.mock('@/lib/api/socialMedia', () => ({ putMediaFile: jest.fn(), socialMediaApi: { initiate: jest.fn(), complete: jest.fn() } }));
jest.mock('@/lib/api/socialCommandRecovery', () => ({ mediaFileDigest: async () => 'a'.repeat(64) }));
const initiate = jest.mocked(socialMediaApi.initiate), complete = jest.mocked(socialMediaApi.complete), put = jest.mocked(putMediaFile);

const actor = '00000000-0000-4000-8000-000000000001', id = '00000000-0000-4000-8000-0000000000aa';
const on: MediaCapabilities = { upload_available: true, library_available: true, allowed_mime_types: ['image/jpeg', 'image/png'], max_image_bytes: 10 * 1024 * 1024, max_video_bytes: 1, unavailable_reason: null };
const file = new File(['picture'], 'auditgava-sample-big-big.jpg', { type: 'image/jpeg' });
const words = pictureWords(FIGURES.big);

beforeEach(() => {
  jest.clearAllMocks(); sessionStorage.clear();
  let next = 0;
  jest.spyOn(crypto, 'randomUUID').mockImplementation(() => `00000000-0000-4000-8000-${String(next += 1).padStart(12, '0')}` as ReturnType<typeof crypto.randomUUID>);
  initiate.mockResolvedValue({ asset: { id, version: 1 } } as never);
  complete.mockResolvedValue({ id, state: 'ready' } as never);
  put.mockResolvedValue(undefined);
});
afterEach(() => jest.restoreAllMocks());

it('saves it with the figure’s own words for blind readers', async () => {
  await storePicture({ file, words, actor, capabilities: on });
  expect(initiate.mock.calls[0][0]).toEqual({ filename: file.name, declared_mime_type: 'image/jpeg', declared_size: file.size,
    alt_text: 'Nairobi County owes KES 86.9 billion in unpaid bills. Controller of Budget, p. 52.' });
  expect(complete).toHaveBeenCalledWith(id, 1, expect.any(String), undefined);
});

it('finishes the same upload after a lost answer, and never takes the space twice', async () => {
  complete.mockRejectedValueOnce(new SocialApiError('NETWORK', 'lost', [], [], true));
  await expect(storePicture({ file, words, actor, capabilities: on })).rejects.toThrow('lost');
  await storePicture({ file, words, actor, capabilities: on });
  expect(initiate).toHaveBeenCalledTimes(1);
  expect(put).toHaveBeenCalledTimes(1);
  expect(complete.mock.calls[1][2]).toBe(complete.mock.calls[0][2]);
});

it('asks for nothing while the store is off, or for a file it can’t take', async () => {
  await expect(storePicture({ file, words, actor, capabilities: { ...on, upload_available: false, allowed_mime_types: [] } })).rejects.toThrow('Pictures can’t be saved yet.');
  await expect(storePicture({ file: new File(['x'], 'a.gif', { type: 'image/gif' }), words, actor, capabilities: on })).rejects.toThrow('a JPEG or PNG picture');
  await expect(storePicture({ file, words, actor, capabilities: { ...on, max_image_bytes: 2 } })).rejects.toThrow('under');
  expect(initiate).not.toHaveBeenCalled();
});

it('asks our server by key, and sends none of the words', async () => {
  const name = pictureName(FIGURES.note, 'bar');
  const answer = { ok: true, headers: new Headers({ 'content-type': 'image/jpeg', 'x-picture-name': name }), blob: async () => new Blob(['x']) };
  const ask = jest.fn().mockResolvedValue(answer);
  const before = globalThis.fetch; globalThis.fetch = ask as never;
  try {
    expect((await fetchPicture(FIGURES.note, 'bar')).name).toBe(name);
    expect(name).toMatch(/^auditgava-sample-note-[0-9a-f]{8}-bar\.jpg$/);
    expect(ask.mock.calls[0][0]).toBe('/admin/posts/pictures/file?key=sample%3Anote&style=bar');
    // The site drew another number than the page shows.
    ask.mockResolvedValueOnce({ ...answer, headers: new Headers({ 'content-type': 'image/jpeg', 'x-picture-name': pictureName({ ...FIGURES.note, picture: { ...FIGURES.note.picture, parts: FIGURES.note.picture.parts.map(part => ({ ...part, value: '1' })) } }, 'bar') }) });
    await expect(fetchPicture(FIGURES.note, 'bar')).rejects.toThrow('This figure changed on the site');
    ask.mockResolvedValueOnce({ ...answer, ok: false });
    await expect(fetchPicture(FIGURES.note, null)).rejects.toThrow('We couldn’t make the picture');
  } finally { globalThis.fetch = before; }
});

describe('the size of the words', () => {
  it('keeps the drawn sizes for the five drawn figures', () => {
    for (const figure of Object.values(FIGURES)) expect(pictureSizes(figure.picture).scale).toBe(1);
  });
  it('shrinks a long one until it fits, and never to nothing', () => {
    for (const { picture } of HARD) expect(pictureSizes(picture).scale).toBeGreaterThan(0.5);
    const long = HARD.find(figure => figure.key === 'fixture:big:Elgeyo Marakwet County Executive')!;
    // 0.36 of the height for each letter would be 54.9, and run off the edge.
    expect(pictureSizes(long.picture).big).toBeLessThan(52);
  });
});

describe('what the store says about itself', () => {
  const { decodePictureSpace } = jest.requireActual('@/lib/api/socialMedia') as typeof import('@/lib/api/socialMedia');
  const off = { can_send: false, reason: 'store_off', text: 'Pictures can’t be sent yet. The picture store is off.', saved: 0, used_bytes: 0, limit_bytes: 10, your_used_bytes: 0, your_limit_bytes: 5, count_agrees: true, unfinished: [], unfinished_total: 0, unfinished_bytes: 0 };
  it('reads it, and refuses one that says yes and no at once', () => {
    expect(decodePictureSpace(off)).toEqual(off);
    expect(() => decodePictureSpace({ ...off, can_send: true })).toThrow();
    expect(() => decodePictureSpace({ ...off, unfinished_total: 1 })).toThrow();
    expect(() => decodePictureSpace({ ...off, used_bytes: null })).toThrow();
  });
});
