import List from '@/app/admin/social/page';
import One from '@/app/admin/social/[postId]/page';
import New from '@/app/admin/social/new/page';

jest.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`to ${to}`); } }));
const search = (query: Record<string, string | string[] | undefined> = {}) => Promise.resolve(query);

test('each old address leads to its new one, and keeps what was asked for', async () => {
  await expect(List({ searchParams: search() })).rejects.toThrow(/^to \/admin\/posts$/);
  await expect(List({ searchParams: search({ view: 'old', q: 'a b', none: undefined }) })).rejects.toThrow(/^to \/admin\/posts\?view=old&q=a\+b$/);
  await expect(New({ searchParams: search() })).rejects.toThrow(/^to \/admin\/posts\/new$/);
  await expect(One({ params: Promise.resolve({ postId: 'abc' }), searchParams: search({ queue: '?view=old' }) })).rejects.toThrow(/^to \/admin\/posts\/abc\?queue=%3Fview%3Dold$/);
});

test('an odd post number can’t lead anywhere else', async () => {
  await expect(One({ params: Promise.resolve({ postId: '../../x?y' }), searchParams: search() })).rejects.toThrow(/^to \/admin\/posts\/\.\.%2F\.\.%2Fx%3Fy$/);
});
