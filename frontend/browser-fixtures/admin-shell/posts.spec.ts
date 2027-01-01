import { test, expect, type Page } from '@playwright/test';
import sharp from 'sharp';
import { PostRoom, WAITING_POSTS } from '../admin-redesign/posts';
import { GET as operations } from '../admin-redesign/operations';
import { GET as social } from '../admin-redesign/api';
import { session } from './service.cjs';

const shots = process.env.ADMIN_SHELL_SHOTS;
/** Opens a page with a pretend posts server behind it. Every other write is refused, and every other computer is blocked. */
/** What the pages put in the pretend picture store, by its address there */
const stored = new Map<string, Buffer>();
async function open(page: Page, width: number, address: string, room = new PostRoom(), heldMs = 0) {
  await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
  await page.context().addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session('admin'))).toString('base64url'), domain: '127.0.0.1', path: '/' }]);
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (room.store && url.hostname === `${'a'.repeat(32)}.r2.cloudflarestorage.com`) {
      const id = url.pathname.split('/').at(-2)!, headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'PUT', 'Access-Control-Allow-Headers': '*' };
      if (request.method() === 'PUT') { stored.set(id, request.postDataBuffer()!); return route.fulfill({ status: 200, headers }); }
      return request.method() === 'OPTIONS' ? route.fulfill({ status: 204, headers }) : route.fulfill({ status: 200, contentType: 'image/jpeg', body: stored.get(id), headers });
    }
    if (url.hostname !== '127.0.0.1') return route.abort('blockedbyclient');
    if (!url.pathname.startsWith('/api/v1/')) return route.continue();
    const reading = request.method() === 'GET';
    const answer = await room.answer(new Request(url, { method: request.method(), body: reading ? undefined : request.postData() }))
      ?? (reading ? await (url.pathname.includes('/admin/social/') ? social : operations)(new Request(url)) : Response.json({ detail: 'All writes held' }, { status: 403 }));
    if (heldMs) await new Promise(done => setTimeout(done, heldMs * (0.5 + Math.random())));
    await route.fulfill({ status: answer.status, contentType: 'application/json', body: await answer.text(), headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.goto(address);
  return room;
}
/** The whole page on one tall screen, so a phone's menu is at the foot of the picture and not across its middle. */
const picture = async (page: Page, name: string) => {
  if (!shots) return;
  await page.evaluate(() => document.fonts.ready);
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width, height: await page.evaluate(() => document.documentElement.scrollHeight) });
  await page.screenshot({ path: `${shots}/${name}.png` });
  await page.setViewportSize(size);
};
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

for (const width of [390, 320]) {
  test.describe(`on a ${width}px phone`, () => {
    test.use({ hasTouch: true, isMobile: true });

    test('a post goes from a figure to approved with taps alone, in under a minute, and nothing is sent', async ({ page }) => {
      const room = await open(page, width, '/admin/posts');
      const begun = Date.now();
      await page.getByRole('link', { name: /^Make a post.*72 of every 100/ }).tap();
      await page.getByText('The figure matches the report', { exact: true }).tap();
      await expect(page.getByText('72.3', { exact: true }).first()).toBeVisible();
      await page.getByRole('button', { name: 'Approve', exact: true }).tap();
      await expect(page.getByText('Approved. It waits in Scheduled until you turn posting on.')).toBeVisible();
      const took = Date.now() - begun;
      test.info().annotations.push({ type: 'took', description: `${took} ms, 3 taps` });
      expect(took).toBeLessThan(60_000);
      await expect(page).toHaveURL(/\/admin\/posts$/);
      expect(room.calls.map(call => call.path.replace(/\/posts\/[^/]+/, '/posts/…'))).toEqual(['/posts', '/posts/…/validate', '/posts/…/approve']);
      expect(room.posts.at(-1)!.targets.map(target => target.state)).toEqual(['ready']);
    });

    test('all five menu items can be tapped while the Save bar shows', async ({ page }) => {
      await open(page, width, '/admin/posts/new');
      for (const [label, address] of [['Today', '/admin'], ['Data', '/admin/data'], ['Posts', '/admin/posts'], ['Readers', '/admin/readers/newsletter'], ['Settings', '/admin/settings']] as const) {
        await page.goto('/admin/posts/new');
        const bar = page.getByRole('group', { name: 'Save or approve' });
        await expect(bar).toBeVisible();
        await expect(bar).toHaveCSS('position', 'fixed');
        await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeInViewport({ ratio: 1 });
        await page.getByRole('navigation', { name: 'Admin', exact: true }).getByRole('link', { name: new RegExp(`^${label}`) }).tap();
        await expect(page, label).toHaveURL(new RegExp(`${address}$`));
      }
    });

    test('nothing is wider than the screen, and everything to tap is big enough', async ({ page }) => {
      await open(page, width, nairobi);
      await expect(page.getByText('86,899.38')).toBeVisible();
      await page.getByText('More', { exact: true }).tap();
      await page.getByText('Pick a time', { exact: true }).tap();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const small = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('article[aria-label="One post"] :is(button, select, textarea, input, summary, a)')).filter(el => el.checkVisibility()).flatMap(el => {
        const box = (el.matches('input[type=checkbox], input[type=radio]') ? el.closest('label')! : el).getBoundingClientRect();
        return box.height < 43.5 || box.width < 43.5 ? [`${el.tagName} ${(el.textContent || el.getAttribute('type') || '').slice(0, 40)} ${Math.round(box.width)}x${Math.round(box.height)}`] : [];
      }));
      expect(small).toEqual([]);
    });
  });
}

test('the whole check works from the keyboard', async ({ page }) => {
  const room = await open(page, 1280, nairobi);
  await expect(page.getByText('86,899.38')).toBeVisible();
  const reach = async (matches: (el: Element) => boolean) => {
    for (let press = 0; press < 80; press += 1) { await page.keyboard.press('Tab'); if (await page.evaluate(`(${matches})(document.activeElement)`)) return; }
    throw new Error('The keyboard never got there');
  };
  await reach(el => el.matches('input[type=checkbox]') && !!el.closest('label')?.textContent?.includes('The figure matches the report'));
  expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).toBe('solid');
  await page.keyboard.press('Space');
  await reach(el => el.textContent === 'Approve');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Approved. It waits in Scheduled until you turn posting on.')).toBeVisible();
  expect(room.posts[0].editorial_state).toBe('approved');
  await picture(page, 'approved-1280');
});

for (const width of [1280, 390]) {
  test(`dark, and with motion off, at ${width}px`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => { localStorage.setItem('theme', 'dark'); });
    await open(page, width, '/admin/posts');
    await expect(page.getByRole('heading', { name: '3 to check' })).toBeVisible();
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    await picture(page, `posts-${width}-dark`);
    await page.goto(nairobi);
    await expect(page.getByText('86,899.38')).toBeVisible();
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    await picture(page, `check-${width}-dark`);
  });
}

test('the states that are easy to miss', async ({ page }) => {
  const room = await open(page, 1280, nairobi);
  await expect(page.getByText('86,899.38')).toBeVisible();
  await page.getByText('More', { exact: true }).click();
  await picture(page, 'more-1280');
  // Someone else saves it first.
  room.posts[0].version += 1;
  room.posts[0].revision_id = '00000000-0000-4000-8000-000000000999';
  room.posts[0].document.master.text = 'Words from the other admin.';
  await page.getByRole('textbox', { name: 'Words' }).fill('My own words.');
  await page.getByRole('button', { name: 'Save for later' }).click();
  await page.getByRole('button', { name: 'See both' }).click();
  await expect(page.getByRole('heading', { name: 'Theirs' })).toBeVisible();
  await picture(page, 'both-1280');
  await page.getByRole('button', { name: 'Use theirs' }).click();
  await expect(page.getByRole('textbox', { name: 'Words' })).toHaveValue('Words from the other admin.');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('textbox', { name: 'Words' })).toHaveValue('My own words.');
  await page.getByRole('button', { name: 'Drop it' }).click();
  await expect(page.getByRole('dialog', { name: 'Why drop it?' })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/drop-1280.png` });
});

test('nothing waiting, and a server that does not answer', async ({ page }) => {
  const room = new PostRoom(); room.posts = [];
  await open(page, 1280, '/admin/posts', room);
  await expect(page.getByRole('heading', { name: 'You’re done' })).toBeVisible();
  await picture(page, 'done-1280');
  room.answer = async () => Response.json({ detail: 'down' }, { status: 503 });
  await page.reload();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/0 to check/)).toHaveCount(0);
  await picture(page, 'down-1280');
});

for (const width of [1280, 390]) {
  test(`nothing moves while the pages load at ${width}px`, async ({ page }) => {
    await page.addInitScript(() => {
      const seen = window as unknown as { moved: number }; seen.moved = 0;
      new PerformanceObserver(list => { for (const entry of list.getEntries() as unknown as { value: number }[]) seen.moved += entry.value; }).observe({ type: 'layout-shift', buffered: true });
    });
    await open(page, width, '/admin/posts', new PostRoom(), 250);
    for (const [address, there] of [['/admin/posts', /^3 to check$/], [nairobi, /^Where and when|^3Where and when/], ['/admin/posts/new', /Where and when/], ['/admin/posts/new?figure=debt-payments%3A2025%2F26', /Where and when/]] as const) {
      await page.goto(address);
      await expect(page.getByRole('heading', { name: there })).toBeVisible();
      await page.waitForTimeout(900);
      expect(await page.evaluate(() => (window as unknown as { moved: number }).moved), address).toBeLessThanOrEqual(0.01);
    }
  });
}

const dark = (page: Page) => page.addInitScript(() => { localStorage.setItem('theme', 'dark'); new MutationObserver(() => { if (!document.documentElement.classList.contains('dark')) document.documentElement.classList.add('dark'); }).observe(document, { attributes: true, subtree: true, attributeFilter: ['class'] }); });
for (const width of [1280, 390]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the picture is made by our own server and goes out with the post, at ${width}px in ${scheme}`, async ({ page }) => {
      if (scheme === 'dark') await dark(page);
      const end = scheme === 'dark' ? '-dark' : '';
      const room = await open(page, width, '/admin/posts/new?figure=debt-payments%3A2025%2F26&style=bar', new PostRoom(false, true));
      await expect(page.getByRole('textbox', { name: 'Words' })).toHaveValue(/^72 of every 100 shillings/);
      await expect(page.getByRole('checkbox', { name: /^Instagram/ })).toBeChecked();
      await picture(page, `write-picture-${width}${end}`);
      await page.getByText('The figure matches the report', { exact: true }).click();
      await page.getByRole('button', { name: 'Approve', exact: true }).click();
      await expect(page.getByText('Approved. It waits in Scheduled until you turn posting on.')).toBeVisible();
      const made = room.posts.at(-1)!, [media] = made.document.master.media, file = stored.get(media.asset_id)!;
      expect(made.document.targets.map(target => target.format)).toEqual(['image', 'image']);
      expect(media.alt_text).toBe('72 of every 100 shillings the government raised went to debt in 2025/26. Treasury, 2025/26, p. 34, early figure.');
      expect(await sharp(file).metadata()).toMatchObject({ format: 'jpeg', width: 1080, height: 1080 });

      // The same post again: its own saved picture is there, and comes off as soon as the number changes.
      await page.goto(`/admin/posts/${made.id}`);
      await expect(page.getByRole('region', { name: 'How the post will look' }).getByRole('img', { name: /^72 of every 100/ })).toHaveJSProperty('complete', true);
      await picture(page, `check-picture-${width}${end}`);
      await page.getByRole('textbox', { name: 'Words' }).fill('27 of every 100 shillings the government raised in 2025/26 went to paying debt.');
      await expect(page.getByText('The words don’t say this figure any more, so its picture is left out.')).toBeVisible();
      await picture(page, `check-changed-${width}${end}`);
      await page.getByRole('button', { name: 'Save for later' }).click();
      await expect(page.getByText('Saved. It waits in To check.')).toBeVisible();
      expect(room.posts.at(-1)!.document.master.media).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}

test('the small pictures under “Ideas from the site” keep their words inside', async ({ page }) => {
  await open(page, 1280, '/admin/posts');
  const ideas = page.getByRole('region', { name: 'Ideas from the site' }).or(page.locator('section', { has: page.getByRole('heading', { name: 'Ideas from the site' }) })).first();
  await expect(ideas.getByRole('img')).toHaveCount(4);
  await page.evaluate(() => document.fonts.ready);
  const over = await ideas.getByRole('img').evaluateAll(all => all.flatMap(one => {
    const edge = one.getBoundingClientRect();
    return Array.from(one.querySelectorAll('*')).filter(part => part.childElementCount === 0 && part.textContent).flatMap(part => { const box = part.getBoundingClientRect(); return box.right > edge.right + 0.5 || box.bottom > edge.bottom + 0.5 || box.left < edge.left - 0.5 ? [part.textContent] : []; });
  }));
  expect(over).toEqual([]);
  if (shots) await ideas.screenshot({ path: `${shots}/ideas-1280.png` });
});
