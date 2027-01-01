import { test, expect, type Page } from '@playwright/test';
import { PostRoom, WAITING_POSTS } from '../admin-redesign/posts';
import { GET as operations } from '../admin-redesign/operations';
import { GET as social } from '../admin-redesign/api';
import { session } from './service.cjs';

const shots = process.env.ADMIN_SHELL_SHOTS;
/** Opens a page with a pretend posts server behind it. Every other write is refused, and every other computer is blocked. */
async function open(page: Page, width: number, address: string, room = new PostRoom()) {
  await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
  await page.context().addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session('admin'))).toString('base64url'), domain: '127.0.0.1', path: '/' }]);
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname !== '127.0.0.1') return route.abort('blockedbyclient');
    if (!url.pathname.startsWith('/api/v1/')) return route.continue();
    const reading = request.method() === 'GET';
    const answer = await room.answer(new Request(url, { method: request.method(), body: reading ? undefined : request.postData() }))
      ?? (reading ? await (url.pathname.includes('/admin/social/') ? social : operations)(new Request(url)) : Response.json({ detail: 'All writes held' }, { status: 403 }));
    await route.fulfill({ status: answer.status, contentType: 'application/json', body: await answer.text(), headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.goto(address);
  return room;
}
const picture = async (page: Page, name: string) => { if (shots) { await page.evaluate(() => document.fonts.ready); await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); } };
const nairobi = `/admin/posts/${WAITING_POSTS[0].id}`;

for (const width of [1280, 390]) {
  test(`the three pages as drawn at ${width}px`, async ({ page }) => {
    await open(page, width, '/admin/posts');
    await expect(page.getByRole('heading', { name: '3 to check' })).toBeVisible();
    await picture(page, `posts-${width}`);
    await page.goto(nairobi);
    await expect(page.getByText('86,899.38')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy to a new post' })).toBeVisible();
    await picture(page, `check-${width}`);
    await page.goto('/admin/posts/new?figure=' + encodeURIComponent('debt-payments:2025/26'));
    await expect(page.getByRole('textbox', { name: 'Words' })).toHaveValue(/^72 of every 100 shillings/);
    await picture(page, `write-${width}`);
  });
}
