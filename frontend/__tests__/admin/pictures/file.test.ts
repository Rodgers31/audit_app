/** @jest-environment node */
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { FIGURES } from '@/app/admin-kit-preview/samples';
import type { PostFigure } from '@/components/admin/kit/types';
import { pictureInStyle, stylesFor } from '@/lib/admin/pictureStyles';
import { readFigures } from '@/lib/admin/postFigures';
import { pictureFile } from '@/lib/server/pictureFile';

const mockGetUser = jest.fn(), mockGetSession = jest.fn(), mockProfile = jest.fn();
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: mockGetUser, getSession: mockGetSession },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mockProfile }) }) }),
  }),
}));
// Jest can't load the real one. The browser tests draw with it: admin-shell/pictures.spec.ts.
jest.mock('next/og', () => ({
  ImageResponse: function Drawn(drawing: { props: { figure: unknown } }, { width, height, fonts }: { width: number; height: number; fonts: { data: Buffer }[] }) {
    if (fonts.some(font => font.data.readUInt32BE(0) !== 0x00010000)) throw new Error('a font it can’t read');
    const words = JSON.stringify(drawing.props.figure);
    const red = Array.from(words).reduce((total, letter) => (total * 31 + letter.charCodeAt(0)) % 251, 7);
    return { arrayBuffer: () => jest.requireActual('sharp')({ create: { width, height, channels: 3, background: { r: red, g: 90, b: 90 } } }).png().toBuffer() };
  },
}));
import { GET } from '@/app/admin/posts/pictures/file/route';

const user = { id: 'person-1' };
const figures = Object.values(FIGURES);
const one = (address: string) => {
  const found = figures.find(figure => figure.key === new URL(address).searchParams.get('key'));
  return found ? Response.json(found) : Response.json({ detail: 'gone' }, { status: 404 });
};
const ask = (query: string) => GET(new Request(`http://site.test/admin/posts/pictures/file?${query}`));
const key = encodeURIComponent(FIGURES.big.key);
let server: jest.SpyInstance;

beforeEach(() => {
  mockGetUser.mockResolvedValue({ data: { user }, error: null });
  mockGetSession.mockResolvedValue({ data: { session: { user, access_token: 'pass-1' } }, error: null });
  mockProfile.mockResolvedValue({ data: { id: user.id, roles: ['admin'] } });
  server = jest.spyOn(globalThis, 'fetch').mockImplementation(async address => one(String(address)));
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('the picture file', () => {
  it.each(figures.map(figure => [figure.picture.style, figure] as const))('is a 1080 square JPEG for the %s style', async (_style, figure) => {
    const file = await pictureFile(figure), facts = await sharp(file).metadata();
    expect([facts.format, facts.width, facts.height]).toEqual(['jpeg', 1080, 1080]);
    expect(file.length).toBeLessThan(1024 * 1024);
  }, 30_000);

  it('draws what the figure says, so two figures never make the same file', async () => {
    const print = async (figure: PostFigure) => createHash('sha256').update(await pictureFile(figure)).digest('hex');
    const other = { ...FIGURES.big, picture: { ...FIGURES.big.picture, big: 'KES 5.5 trillion' } };
    expect(await print(FIGURES.big)).toBe(await print(FIGURES.big));
    expect(await print(other)).not.toBe(await print(FIGURES.big));
  }, 30_000);
});

describe('who can have it', () => {
  it('sends the admin a private JPEG and asks our server with their own sign-in', async () => {
    const answer = await ask(`key=${key}`);
    expect(answer.status).toBe(200);
    expect(answer.headers.get('content-type')).toBe('image/jpeg');
    expect(answer.headers.get('cache-control')).toBe('private, no-store');
    expect(server.mock.calls[0][0]).toMatch(/\/api\/v1\/admin\/post-figures\/one\?key=sample%3Abig$/);
    expect(server.mock.calls[0][1].headers).toEqual({ Authorization: 'Bearer pass-1' });
  }, 30_000);

  it('refuses nobody signed in, a made-up login and a normal account, before any figure is read', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    expect((await ask(`key=${key}`)).status).toBe(401);
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error: { message: 'bad jwt' } });
    expect((await ask(`key=${key}`)).status).toBe(401);
    mockProfile.mockResolvedValueOnce({ data: { id: user.id, roles: ['citizen'] } });
    expect((await ask(`key=${key}`)).status).toBe(403);
    expect(server).not.toHaveBeenCalled();
  });

  it('passes on a refusal from our server without its reason', async () => {
    server.mockResolvedValueOnce(Response.json({ detail: 'secret host db-1' }, { status: 403 }));
    const answer = await ask(`key=${key}`);
    expect(answer.status).toBe(503);
    expect(await answer.text()).not.toContain('db-1');
  });
});

describe('what it draws', () => {
  it.each(['', 'key=', `key=${key}&key=other`, `key=${key}&words=Anything`, `key=${key}&style=poster`, `key=${'a'.repeat(201)}`])(
    'takes a key and a style and nothing else (%s)', async query => {
      expect((await ask(query)).status).toBe(400);
      expect(server).not.toHaveBeenCalled();
    });

  it('never draws another figure when the key is gone', async () => {
    expect((await ask('key=sample%3Agone')).status).toBe(404);
  });

  it('never draws it when our server answers with another one', async () => {
    server.mockResolvedValueOnce(Response.json(FIGURES.note));
    expect((await ask(`key=${key}`)).status).toBe(503);
  });

  it('refuses a style the figure has nothing for', async () => {
    expect((await ask(`key=${key}&style=stamp`)).status).toBe(422);
    expect((await ask(`key=${key}&style=bar`)).status).toBe(422);
  });
});

describe('another style', () => {
  it('uses only words and sizes the figure came with', () => {
    expect(stylesFor(FIGURES.big)).toEqual(['big']);
    expect(stylesFor(FIGURES.receipt)).toEqual(['receipt']);
    expect(stylesFor(FIGURES.note)).toEqual(['note', 'big', 'receipt', 'bar']);
    const bar = pictureInStyle({ ...FIGURES.bar, proof: { ...FIGURES.bar.proof, shown: '25' } }, 'big')!;
    expect(bar).toMatchObject({ top: 'Narok owes suppliers', big: '25', bottom: 'shillings for every 100 in a year’s budget', parts: [] });
  });
  it('never makes up a verdict, or a share from half the sizes', () => {
    for (const figure of figures) if (figure.picture.style !== 'stamp') expect(pictureInStyle(figure, 'stamp')).toBeNull();
    const half = { ...FIGURES.note, picture: { ...FIGURES.note.picture, parts: [{ label: 'Debt', value: '72', amount: 72 }, { label: 'Rest', value: '28' }] } };
    expect(pictureInStyle(half, 'bar')).toBeNull();
  });
});

it('refuses a list it can’t read', () => {
  expect(() => readFigures({ page: 1, pages: 1, figures: [{ ...FIGURES.big, early: 'no' }] })).toThrow();
  expect(() => readFigures({ page: 1, pages: 1, figures: [{ ...FIGURES.big, picture: { ...FIGURES.big.picture, style: 'poster' } }] })).toThrow();
  expect(() => readFigures([])).toThrow();
});
