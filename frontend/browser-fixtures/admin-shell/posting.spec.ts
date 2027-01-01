import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { session } from './service.cjs';
import { answer } from '../admin-redesign/posting.cjs';
import { GET as operations } from '../admin-redesign/operations';

const signIn = (context: BrowserContext) => context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session('admin'))).toString('base64url'), domain: '127.0.0.1', path: '/' }]);
/** Answers from the made-up posts, and keeps every change the page asks for. Nothing leaves this computer. */
async function pretend(page: Page, state: Record<string, unknown> = {}) {
  const asked: { path: string; body: Record<string, unknown> }[] = [];
  await page.clock.setFixedTime(new Date('2027-01-01T14:00:00Z'));
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname !== '127.0.0.1') return route.abort('blockedbyclient');
    if (!url.pathname.startsWith('/api/v1/')) return route.continue();
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (request.method() !== 'GET') asked.push({ path: url.pathname.replace('/api/v1/admin/social', ''), body: request.postDataJSON() });
    const mine = answer(url, state, request.method(), request.method() === 'GET' ? null : request.postDataJSON());
    if (mine) return route.fulfill({ status: mine[0], json: mine[1], headers });
    const other = await operations(new Request(url));
    return route.fulfill({ status: other.status, contentType: 'application/json', body: await other.text(), headers });
  });
  return asked;
}
test.beforeEach(({ context }) => signIn(context));

for (const width of [1280, 390]) {
  test(`three posts wait, two are ticked, and only two are sent, by keyboard at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const asked = await pretend(page, { waits: 3 });
    await page.goto('/admin/settings');
    const posting = page.getByRole('switch', { name: 'Posting' });
    await expect(posting).not.toBeChecked();
    await posting.focus(); await page.keyboard.press('Space');
    const list = page.getByRole('dialog');
    await expect(list).toBeVisible();
    const posts = list.getByRole('checkbox');
    await expect(posts).toHaveCount(3);
    for (const index of [0, 1, 2]) if (await posts.nth(index).isChecked() !== index < 2) { await posts.nth(index).focus(); await page.keyboard.press('Space'); }
    expect(asked).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden(); await expect(posting).toBeFocused(); expect(asked).toEqual([]);
    await page.keyboard.press('Space');
    for (const index of [0, 1, 2]) if (await posts.nth(index).isChecked() !== index < 2) await posts.nth(index).press('Space');
    const go = list.getByRole('button', { name: 'Turn it on' });
    await go.focus(); await page.keyboard.press('Enter');
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0].path).toBe('/posting/on');
    expect(asked[0].body.posts).toHaveLength(2);
  });
}

for (const width of [1280, 390]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`what was found in a post is shown and agreed to before it is sent, at ${width}px in ${scheme}`, async ({ page }) => {
      if (scheme === 'dark') await page.addInitScript(() => localStorage.setItem('theme', 'dark'));
      await page.setViewportSize({ width, height: 900 });
      const asked = await pretend(page, { waits: 3, warned: true, sender: 'running' });
      await page.goto('/admin/settings');
      await page.getByRole('switch', { name: 'Posting' }).click();
      const list = page.getByRole('dialog'), first = list.getByRole('checkbox').first();
      await expect(list.getByText('Its picture has no description for blind readers. Tick it if that’s all right.')).toBeVisible();
      await expect(first).not.toBeChecked();
      await page.evaluate(async wanted => { await document.fonts.ready; document.documentElement.classList.toggle('dark', wanted); }, scheme === 'dark');
      if (process.env.ADMIN_SHELL_SHOTS) await page.screenshot({ path: `${process.env.ADMIN_SHELL_SHOTS}/turn-on-${width}${scheme === 'dark' ? '-dark' : ''}.png` });
      await first.check(); await list.getByRole('button', { name: 'Turn it on' }).click();
      await expect.poll(() => asked.length).toBe(1);
      expect((asked[0].body.posts as { agreed_warnings: string[] }[]).map(post => post.agreed_warnings)).toEqual([['ALT_TEXT_MISSING'], []]);
    });
  }
}

test('each old address goes to its new page, and a link to one load keeps the load', async ({ page }) => {
  await pretend(page);
  for (const [from, to] of [['studio', '/admin/posts/scheduled'], ['media', '/admin/posts/pictures'], ['accounts', '/admin/settings'], ['automation', '/admin/settings/drafts'],
    ['automation?domain=pending_bills&job=7&next=//evil.example', '/admin/settings/drafts?domain=pending_bills&job=7']] as const) {
    await page.goto(`/admin/social/${from}`);
    await expect(page, from).toHaveURL(to);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  }
});

test('“Try it” reads and never writes', async ({ page }) => {
  const asked = await pretend(page);
  await page.goto('/admin/settings/drafts');
  await page.getByRole('button', { name: 'Show me' }).press('Enter');
  await expect(page.getByText('Would wait for you')).toBeVisible();
  await page.getByRole('combobox', { name: 'Source' }).selectOption('kra');
  await page.getByRole('button', { name: 'Show me' }).click();
  await expect(page.getByText(/It would write nothing today/)).toBeVisible();
  expect(asked).toEqual([]);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`every target on a phone is big enough to press, in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });
    await pretend(page, { planned: 1, posted: 'drawn', waits: 3 });
    for (const address of ['/admin/settings', '/admin/settings/drafts', '/admin/posts/scheduled', '/admin/posts/posted', '/admin/posts/pictures']) {
      await page.goto(address); await page.waitForLoadState('networkidle');
      const small = await page.locator('main').evaluate(main => Array.from(main.querySelectorAll<HTMLElement>('button, select, summary, [role="switch"], [role="tab"]'))
        .map(one => ({ name: one.getAttribute('aria-label') ?? one.textContent?.trim().slice(0, 40), box: (one.closest('label') ?? one).getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0 && box.height > 0 && box.height < 43.5).map(({ name, box }) => `${name} ${Math.round(box.height)}`));
      expect(small, address).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), address).toBe(true);
    }
  });
}
