import '../../../tests/socialRecoveryCrypto';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import FIGURES from '@/browser-fixtures/admin-redesign/post-figures.json';
import { PostRoom, WAITING_POSTS } from '@/browser-fixtures/admin-redesign/posts';
import NewPost from '@/components/admin/posts/NewPost';
import { readFigure } from '@/components/admin/posts/posts';
import { resolveContent } from '@/components/admin/social/socialDocument';
import { SocialEditorPage } from '@/components/admin/social/SocialWorkspace';
import { pictureName, shownBy, stillShows } from '@/lib/admin/pictureMatch';
import { pictureWords } from '@/lib/admin/savePicture';
import type { PictureStyle } from '@/components/admin/kit/types';
import { prepare, serve, show } from '../../../tests/postRoom';

const push = jest.fn();
let address = '';
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams(address), usePathname: () => '/admin/posts' }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: true }) }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: '00000000-0000-4000-8000-000000000001' } }) }));

const [bills, debt] = FIGURES.map(readFigure), post = WAITING_POSTS[0].id;
let room: PostRoom, site: typeof bills[], draws: boolean;
/** Our own server draws the picture of the figure as the site has it now. The store takes any file. */
const fetched = jest.fn(async (path: string) => {
  if (!path.startsWith('/admin/posts/pictures/file?')) return { ok: true, status: 200 };
  const asked = new URL(path, 'http://site.test').searchParams, figure = site.find(given => given.key === asked.get('key'))!;
  return { ok: draws, headers: new Headers({ 'content-type': 'image/jpeg', 'x-picture-name': pictureName(figure, asked.get('style') as PictureStyle | null) }), blob: async () => new Blob(['drawn']) };
});
const before = globalThis.fetch;
afterAll(() => { globalThis.fetch = before; });
beforeEach(() => {
  jest.clearAllMocks(); sessionStorage.clear(); prepare();
  room = new PostRoom(false, true); address = ''; site = [bills, debt]; draws = true; serve(room); globalThis.fetch = fetched as never;
});

const words = () => screen.getByLabelText<HTMLTextAreaElement>('Words');
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const tick = async () => fireEvent.click(await screen.findByRole('checkbox', { name: /The figure matches the report/ }));
const instagram = () => screen.getByRole('checkbox', { name: /^Instagram/ });
const sent = () => room.calls.map(({ method, path }) => `${method} ${path.replace(/\/0000[0-9a-f-]+/g, '/…')}`);
const saved = (id = post) => room.posts.find(given => given.id === id)!;
const approved = async () => { press('Approve'); await waitFor(() => expect(push).toHaveBeenCalledWith('/admin/posts')); };
/** A saved post that has the picture of a figure in it, as an earlier approval or "Save for later" left it. */
function withSaved(figure = bills, text = bills.words) {
  const held = room.hold(pictureName(figure), pictureWords(figure)), given = saved();
  given.document.master = { ...given.document.master, text, media: [{ asset_id: held.id, alt_text: held.default_alt_text, caption_asset_id: null }] };
  given.document.targets[0].format = 'image';
  return held;
}
const edit = async () => { show(<SocialEditorPage postId={post} />); await screen.findByLabelText('Words'); };

describe('the picked picture goes out with the post', () => {
  test('a picture picked in another style is made, saved, checked and approved with the post, on both accounts', async () => {
    address = `figure=${debt.key}&style=bar`;
    show(<NewPost />);
    await tick();
    expect(instagram()).toBeChecked();
    expect(screen.queryByText(/Pictures can’t be sent yet/)).toBeNull();
    await approved();
    expect(sent()).toEqual(['POST /media/uploads', 'POST /media/uploads/…/complete', 'POST /posts', 'POST /posts/…/validate', 'POST /posts/…/approve']);
    expect(fetched.mock.calls[0][0]).toBe(`/admin/posts/pictures/file?${new URLSearchParams({ key: debt.key, style: 'bar' })}`);
    const [picture] = room.pictures, made = room.posts.at(-1)!;
    expect(picture).toMatchObject({ filename: pictureName(debt, 'bar'), default_alt_text: pictureWords(debt) });
    expect(made.document.master.media).toEqual([{ asset_id: picture.id, alt_text: pictureWords(debt), caption_asset_id: null }]);
    expect(made.document.targets.map(target => target.format)).toEqual(['image', 'image']);
    expect(room.calls.at(-1)!.body.revision_id).toBe(made.revision_id);
  });

  test('a saved post gets its picture when it is approved, and Instagram can be ticked', async () => {
    await edit();
    expect(instagram()).toBeEnabled();
    fireEvent.click(instagram()); await tick(); await approved();
    expect(sent()).toEqual(['POST /media/uploads', 'POST /media/uploads/…/complete', 'PATCH /posts/…', 'POST /posts/…/validate', 'POST /posts/…/approve']);
    expect(saved().document.targets.map(target => target.format)).toEqual(['image', 'image']);
  });

  test('a picture the post has already is not made again', async () => {
    const held = withSaved();
    await edit(); await tick(); await approved();
    expect(sent()).toEqual(['POST /posts/…/validate', 'POST /posts/…/approve']);
    expect(saved().document.master.media[0].asset_id).toBe(held.id);
  });

  test('it can be left out, and put back', async () => {
    withSaved();
    await edit();
    await screen.findByRole('button', { name: 'Another style' });
    press('Leave the picture out');
    expect(screen.getByText('No picture goes out with this post.')).toBeVisible();
    expect(screen.getByRole('checkbox', { name: /^Instagram/ })).toBeDisabled();
    press('Put the picture back'); press('Leave the picture out');
    await tick(); await approved();
    expect(saved().document).toMatchObject({ master: { media: [] }, targets: [{ format: 'text' }] });
    expect(room.pictures).toHaveLength(1);
  });
});

describe('an old number never goes out in a picture', () => {
  test('a changed number never goes out with the old picture', async () => {
    withSaved();
    await edit();
    fireEvent.change(words(), { target: { value: bills.words.replace('86.9', '68.9') } });
    await tick(); await approved();
    expect(saved().document.master).toEqual(expect.objectContaining({ text: bills.words.replace('86.9', '68.9'), media: [] }));
  });

  test.each([['the amount', '86.9', '68.9'], ['what it is counted in', 'billion', 'million'], ['the place', 'Nairobi', 'Mombasa']])('words that change %s take the picture off and say so', async (_, from, to) => {
    withSaved();
    await edit();
    await screen.findByRole('button', { name: 'Another style' });
    fireEvent.change(words(), { target: { value: bills.words.replaceAll(from, to) } });
    expect(screen.getByText('The words don’t say this figure any more, so its picture is left out.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Another style' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: /^Instagram/ })).toBeDisabled();
    await tick(); await approved();
    expect(saved().document).toMatchObject({ master: { media: [] }, targets: [{ format: 'text' }] });
    expect(sent()).toEqual(['PATCH /posts/…', 'POST /posts/…/validate', 'POST /posts/…/approve']);
  });

  test('another figure gets its own picture, and the first one is not sent', async () => {
    const old = room.hold(pictureName(bills), pictureWords(bills));
    address = `figure=${bills.key}&picture=${old.id}`;
    show(<NewPost />);
    await screen.findByRole('button', { name: 'Another style' });
    fireEvent.click(screen.getByRole('button', { name: /72 of every 100/ }));
    await tick(); await approved();
    const [media, ...more] = room.posts.at(-1)!.document.master.media;
    expect(more).toEqual([]); expect(media.asset_id).not.toBe(old.id);
    expect(room.pictures.find(picture => picture.id === media.asset_id)!.filename).toBe(pictureName(debt));
  });

  test('a saved post whose words and picture differ loses the picture when it opens', async () => {
    withSaved(bills, bills.words.replace('86.9', '87.2'));
    await edit();
    expect(await screen.findByText('Its old picture came off, because it doesn’t show what the post says now.')).toBeVisible();
    press('Save for later');
    await waitFor(() => expect(saved().document.master.media).toEqual([]));
  });

  test('different words on Instagram don’t go out beside the picture of the figure', async () => {
    withSaved(); saved().document.targets.push({ account_id: room.accounts[1].id, format: 'image', overrides: { text: { mode: 'replace', value: bills.words.replace('86.9', '12.1') } } });
    await edit(); await tick();
    expect(await screen.findByText('The words on Instagram say something else than the picture, and it needs one.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
  });

  test('different words on Instagram are saved without the picture, and Facebook keeps it', async () => {
    const held = withSaved(), other = bills.words.replace('86.9', '12.1');
    saved().document.targets.push({ account_id: room.accounts[1].id, format: 'image', overrides: { text: { mode: 'replace', value: other } } });
    await edit();
    await screen.findByText('The words on Instagram say something else than the picture, and it needs one.');
    fireEvent.change(screen.getByLabelText('Hashtags'), { target: { value: '#NairobiCounty' } });
    press('Save for later');
    await waitFor(() => expect(sent()).toEqual(['PATCH /posts/…']));
    const document = saved().document, [facebook, insta] = document.targets.map(target => ({ format: target.format, ...resolveContent(document.master, target) }));
    expect(facebook).toMatchObject({ format: 'image', text: bills.words, media: [{ asset_id: held.id }] });
    expect(insta).toMatchObject({ format: 'text', text: other, media: [] });
  });

  test('a figure that changed on the site while the page was open is not drawn into the post', async () => {
    await edit(); await tick();
    site = [{ ...bills, picture: { ...bills.picture, big: 'KES 91.4B' } }, debt];
    press('Approve');
    expect(await screen.findByRole('alert')).toHaveTextContent('This figure changed on the site after you opened it.');
    expect(sent()).toEqual([]);
  });

  test('the owner’s own picture stays when the figure changes', async () => {
    const own = room.hold('market.jpg', 'A market with no roof.');
    address = `picture=${own.id}`;
    show(<NewPost />);
    fireEvent.click(await screen.findByRole('button', { name: /72 of every 100/ }));
    await tick(); await approved();
    expect(room.posts.at(-1)!.document.master.media).toEqual([{ asset_id: own.id, alt_text: 'A market with no roof.', caption_asset_id: null }]);
    expect(fetched.mock.calls.filter(([path]) => path.startsWith('/admin/'))).toEqual([]);
  });
});

describe('when a picture can’t go', () => {
  test('while the store is off, Facebook gets the words and the link, and Instagram says why not', async () => {
    room.store = false; address = `figure=${debt.key}&style=bar`;
    show(<NewPost />);
    await tick();
    expect(instagram()).toBeDisabled();
    expect(instagram().closest('label')!).toHaveTextContent('Connected. It needs a picture, and this post has none that can be sent yet'); expect(instagram()).toBeVisible();
    expect(screen.getByText('Pictures can’t be sent yet. This goes out with its words and its link.')).toBeVisible();
    await approved();
    expect(sent()).toEqual(['POST /posts', 'POST /posts/…/validate', 'POST /posts/…/approve']);
    expect(room.posts.at(-1)!.document).toMatchObject({ master: { media: [] }, targets: [{ format: 'text' }] });
    expect(fetched).not.toHaveBeenCalled();
  });

  test('a picture that can’t be made stops the approval, and never the words', async () => {
    draws = false;
    await edit(); await tick(); press('Approve');
    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t make the picture. Try again.');
    expect(sent()).toEqual([]);
    fireEvent.change(words(), { target: { value: `${bills.words} More.` } });
    press('Save for later');
    expect(await screen.findByText('Saved without its picture, because we couldn’t make it. We try again when you approve.')).toBeVisible();
    expect(saved().document.master).toMatchObject({ text: `${bills.words} More.`, media: [] });
  });

  test('Instagram is not ticked for a post that has no picture', async () => {
    saved().document.master.text = 'The national spending report is out.';
    await edit();
    expect(instagram()).toBeDisabled();
    expect(instagram().closest('label')).toHaveTextContent(/It needs a picture, and this post has none$/);
  });
});

describe('the link from Pictures', () => {
  test.each(['style=poster', 'style=receipt', 'picture=nothing', 'picture=00000000-0000-4000-8000-00000000dead'])('%s is ignored, and the page opens as always', async more => {
    address = `figure=${debt.key}&${more}`;
    show(<NewPost />);
    await waitFor(() => expect(words().value).toBe(debt.words));
    expect(screen.queryByRole('alert')).toBeNull();
    await tick(); await approved();
    const offered = more === 'style=receipt' ? 'receipt' : null;
    expect(room.pictures[0].filename).toBe(pictureName(debt, offered as PictureStyle | null));
  });
});

test('every figure’s picture matches its own words, and no other figure’s', () => {
  const all = FIGURES.map(readFigure);
  for (const figure of all) {
    expect(all.filter(other => stillShows(other.words, figure.sentence)).map(other => other.key)).toEqual([figure.key]);
    expect(shownBy({ filename: pictureName(figure), default_alt_text: pictureWords(figure) })).toEqual({ style: figure.picture.style, sentence: figure.sentence.replace(/\.$/, '') });
  }
});
