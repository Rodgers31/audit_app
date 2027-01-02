import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import { port, session } from './service.cjs';
import { GET as operations } from '../admin-redesign/operations';
import { GET as social } from '../admin-redesign/api';

export async function authenticate(context: BrowserContext, role = 'admin') {
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session(role))).toString('base64url'), domain: '127.0.0.1', path: '/' }]);
}
export async function inertReads(page: Page) {
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname !== '127.0.0.1') return route.abort('blockedbyclient');
    if (!url.pathname.startsWith('/api/v1/')) return route.continue();
    if (request.method() !== 'GET') return route.fulfill({ status: 403, json: { detail: 'All writes held' } });
    const response = await (url.pathname.includes('/admin/social/') ? social : operations)(new Request(url));
    await route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text(), headers: { 'Access-Control-Allow-Origin': '*' } });
  });
}
export async function reachable(page: Page, selector: string) {
  const target = page.locator(selector);
  await expect(target).toBeVisible();
  await target.scrollIntoViewIfNeeded();
  expect(await target.evaluate(el => {
    for (let node: Element | null = el; node; node = node.parentElement) {
      if (Number(getComputedStyle(node).opacity) === 0) return false;
    }
    return true;
  }), `${selector} and its ancestors must be painted`).toBe(true);
  expect(await target.evaluate(el => {
    const r = el.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return top === el || el.contains(top);
  }), `${selector} must receive pointer input without another header covering it`).toBe(true);
}

for (const width of [1728, 375]) {
  test(`generated copy preparation remains truthful at ${width}px`, async ({ page, context }, testInfo) => {
    await page.setViewportSize({ width, height: 960 });
    await authenticate(context);
    const id = '00000000-0000-4000-8000-000000000011';
    await page.route(`**/api/v1/admin/social/posts/${id}`, async route => {
      if (route.request().method() !== 'GET') return route.fulfill({ status: 403, json: { detail: 'All writes held' } });
      const response = await social(new Request(route.request().url()));
      const draft = await response.json();
      draft.document.master.hashtags = [];
      draft.document.targets = [{ ...draft.document.targets[0], overrides: {} }];
      await route.fulfill({ status: 200, json: draft, headers: { 'Access-Control-Allow-Origin': '*' } });
    });
    await page.goto(`/admin/social/${id}`);
    await expect(page).toHaveURL(new RegExp(`/admin/posts/${id}$`));
    await expect(page.getByText('The words need some work', { exact: true })).toBeVisible();
    await expect(page.getByRole('list', { name: 'What the words still need' })).toContainText('add a hashtag');
    await expect(page.getByText(/source references are prepared/)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('copy-needs-preparation.png') });
  });
}

test.beforeEach(async ({ page }) => { await inertReads(page); });

test('reachability refuses transparent controls and covering headers', async ({ page }) => {
  const link = '<a id="target" href="/admin/social" style="display:block;width:180px;height:44px">Social</a>';
  await page.setContent(link);
  await reachable(page, '#target');
  for (const html of [link.replace('display:block', 'opacity:0;display:block'), `<div style="opacity:0">${link}</div>`]) {
    await page.setContent(html);
    await expect(reachable(page, '#target')).rejects.toThrow(/must be painted/);
  }
  await page.setContent(`${link}<div style="position:fixed;inset:0;background:white;z-index:99">Covering header</div>`);
  await expect(reachable(page, '#target')).rejects.toThrow(/must receive pointer input/);
});

const MENU = [
  ['Today', '/admin', /load/],
  ['Data', '/admin/data', 'Data'],
  ['Posts', '/admin/posts', 'Posts'],
  ['Readers', '/admin/readers', 'Readers'],
  ['Settings', '/admin/settings', 'Settings'],
] as const;
/** The one set of five items that shows at this width: in the header, or along the bottom of a phone. */
const menu = (page: Page) => page.getByRole('navigation', { name: 'Admin', exact: true });
const pictures = async (page: Page, name: string) => {
  if (process.env.ADMIN_SHELL_SHOTS) await page.screenshot({ path: `${process.env.ADMIN_SHELL_SHOTS}/${name}.png`, fullPage: true });
};

for (const { width, height, by } of [
  { width: 1280, height: 900, by: 'mouse' }, { width: 1280, height: 900, by: 'keyboard' },
  { width: 768, height: 900, by: 'mouse' },
  { width: 390, height: 844, by: 'touch' }, { width: 390, height: 844, by: 'keyboard' }, { width: 320, height: 568, by: 'touch' },
]) {
  test(`the five menu items work at ${width}px by ${by}`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport: { width, height }, hasTouch: by === 'touch' });
    await authenticate(context);
    const page = await context.newPage();
    await inertReads(page);
    await page.goto('/admin');
    await expect(menu(page)).toHaveCount(1);
    await expect(menu(page).getByRole('link')).toHaveText([/Today/, /Data/, /Posts/, /Readers/, /Settings/]);
    await expect(menu(page).getByRole('link', { name: 'Posts 3 to check' })).toBeVisible();
    // From the last back to the first, so that every one of them is a real change of page.
    for (const [label, address, title] of [...MENU].reverse()) {
      const item = menu(page).getByRole('link', { name: new RegExp(`^${label}`) });
      const box = (await item.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
      if (by === 'keyboard') {
        await page.locator('body').evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        for (let press = 0; press < 400 && !(await item.evaluate(el => el === document.activeElement)); press += 1) await page.keyboard.press('Tab');
        await expect(item).toBeFocused();
        await page.keyboard.press('Enter');
      } else if (by === 'touch') await item.tap();
      else await item.click();
      await expect(page).toHaveURL(new RegExp(`${address}$`));
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
      await expect(menu(page).locator('[aria-current="page"]')).toHaveText(new RegExp(`^${label}`));
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await context.close();
  });
}

const NEW = [
  ['/admin/health', 'Is the site OK?'], ['/admin/data', 'Data'], ['/admin/data/needs-a-look', 'Needs a look'], ['/admin/data/new-reports', 'New reports'], ['/admin/data/new-reports/68994e21-250a-4333-920e-0b6dec126732', 'The counties’ report, 2025/26'],
  ['/admin/data/new-reports/68994e21-250a-4333-920e-0b6dec126732/counties', /counties/i],
  ['/admin/data/sources/counties_budget', 'County budgets'], ['/admin/data/nights/2026-12-30', /^The night of \d+ December$/], ['/admin/data/run/counties_budget', 'Run county budgets now'],
  ['/admin/posts', 'Posts'], ['/admin/posts/new', 'Write a post'], ['/admin/posts/00000000-0000-4000-8000-000000000011', /^Mombasa County pending bills/],
  ['/admin/posts/scheduled', 'Scheduled'], ['/admin/posts/posted', 'Posted'], ['/admin/posts/pictures', 'Pictures'],
  ['/admin/readers', 'Readers'], ['/admin/readers/newsletter', 'Newsletter'], ['/admin/readers/mistakes/33333333-3333-4333-8333-333333333333', 'Example County, What the auditor found'],
  ['/admin/settings', 'Settings'], ['/admin/settings/drafts', 'Settings'], ['/admin/settings/alerts', 'Settings'],
  ['/admin/settings/people', 'Settings'], ['/admin/settings/privacy', 'Settings'], ['/admin/settings/history', 'Settings'],
] as const;
const OLD = [
  ['/admin', 'Today'], ['/admin/etl', 'Data', '/admin/data'], ['/admin/data/add', 'Data', '/admin/data/new-reports'],
  ['/admin/etl/commands/00000000-0000-4000-8000-000000000001', 'Settings', '/admin/settings/history'], ['/admin/social', 'Posts', '/admin/posts'], ['/admin/social/new', 'Posts', '/admin/posts/new'],
  ['/admin/social/00000000-0000-4000-8000-000000000011', 'Posts', '/admin/posts/00000000-0000-4000-8000-000000000011'],
  ['/admin/social/privacy', 'Settings', '/admin/settings/privacy'],
  ['/admin/users', 'Settings', '/admin/settings/people'],
  ['/admin/users/00000000-0000-4000-8000-000000000099', 'Settings', '/admin/settings/people\\?person=00000000-0000-4000-8000-000000000099'],
  ['/admin/audit-log', 'Settings', '/admin/settings/history'],
  ['/admin/corrections', 'Readers', '/admin/readers'],
] as const;

for (const width of [1280, 390]) {
  test(`every new address has its title, one menu and its open tab in view at ${width}px`, async ({ page, context }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await authenticate(context);
    for (const [address, title] of NEW) {
      await page.goto(address);
      await expect(page.getByRole('heading', { level: 1 }), address).toHaveText(title);
      await expect(page.getByRole('heading', { level: 1 }), address).toHaveCount(1);
      await expect(menu(page), address).toHaveCount(1);
      await expect(page.getByRole('contentinfo'), address).toHaveCount(0);
      const open = page.getByRole('navigation', { name: /sections$/ }).locator('[aria-current="page"]');
      if (await open.count()) await expect(open, address).toBeInViewport({ ratio: 1 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), { message: address }).toBe(true);
      await pictures(page, `${address.slice(1).replaceAll('/', '_')}-${width}`);
    }
  });

  test(`every old address still opens, under the right menu item, at ${width}px`, async ({ page, context }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await authenticate(context);
    for (const [address, section, movedTo] of OLD) {
      await page.goto(address);
      await expect(page).toHaveURL(new RegExp(`${movedTo ?? address}$`));
      await expect(page.getByRole('heading', { level: 1 }), address).toHaveCount(1);
      await expect(menu(page), address).toHaveCount(1);
      await expect(menu(page).locator('[aria-current="page"]'), address).toHaveText(new RegExp(`^${section}`));
    }
  });
}

test('the old status page opens "Is the site OK?"', async ({ page, context }) => {
  await authenticate(context);
  await page.goto('/status');
  await expect(page).toHaveURL(/\/admin\/health$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Is the site OK?');
});

test('on a phone the end of a page is never behind the bottom bar', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await authenticate(context);
  for (const address of ['/admin', '/admin/settings', '/admin/posts/posted', '/admin/health']) {
    await page.goto(address);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const gap = await page.evaluate(() => {
      scrollTo(0, document.documentElement.scrollHeight);
      const bar = Array.from(document.querySelectorAll('nav[aria-label="Admin"]')).find(el => getComputedStyle(el).position === 'fixed')!;
      const ends = Array.from(document.querySelectorAll('#main-content :is(a, button, p, h2, h3)')).filter(el => !bar.contains(el) && el.checkVisibility());
      return bar.getBoundingClientRect().top - Math.max(...ends.map(el => el.getBoundingClientRect().bottom));
    });
    expect(gap, address).toBeGreaterThanOrEqual(0);
  }
});

for (const { width, height } of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test(`"Save for later" never covers the menu at ${width}px`, async ({ page, context }) => {
    await page.setViewportSize({ width, height });
    await authenticate(context);
    for (const address of ['/admin/posts/new', '/admin/posts/00000000-0000-4000-8000-000000000011']) {
      await page.goto(address);
      const save = page.getByRole('button', { name: 'Save for later', exact: true });
      await expect(save).toBeVisible();
      // On a saved post it floats once something changed.
      if (!address.endsWith('/new')) await page.getByRole('textbox', { name: 'Words' }).fill('A changed draft');
      const bar = page.getByRole('group', { name: 'Save or approve' });
      await expect(bar).toHaveCSS('position', 'fixed');
      for (const part of [0, 0.5, 1]) {
        const seen = await menu(page).evaluate((nav, part) => {
          scrollTo({ top: part * (document.documentElement.scrollHeight - innerHeight), behavior: 'instant' });
          return Array.from(nav.querySelectorAll('a')).filter(link => {
            const box = link.getBoundingClientRect(), top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
            return link === top || link.contains(top);
          }).map(link => link.textContent?.match(/^[A-Z][a-z]+/)?.[0]);
        }, part);
        expect(seen, `${address}, scrolled ${part * 100}%`).toEqual(MENU.map(([label]) => label));
      }
      const room = await bar.evaluate(el => {
        const ends = Array.from(document.querySelectorAll('article[aria-label="One post"] :is(a, button, p, label, input, textarea)'));
        return el.getBoundingClientRect().top - Math.max(...ends.filter(end => end.checkVisibility()).map(end => end.getBoundingClientRect().bottom));
      });
      expect(room, `${address}: the last line clears the bar`).toBeGreaterThanOrEqual(0);
      await save.click({ trial: true });
      if (process.env.ADMIN_SHELL_SHOTS) await page.screenshot({ path: `${process.env.ADMIN_SHELL_SHOTS}/save${address.slice(1).replaceAll('/', '_')}-${width}.png` });
    }
  });
}

for (const { width, height } of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  for (const [theme, paper] of [['light', [243, 238, 228]], ['dark', [13, 23, 17]]] as const) {
    test(`a short page is ${theme} down to the foot of the window at ${width}px`, async ({ page, context }) => {
      await page.setViewportSize({ width, height });
      await authenticate(context);
      await page.addInitScript(value => localStorage.setItem('theme', value), theme);
      // /status paints its own color in light, so it is checked in dark only.
      for (const address of theme === 'dark' ? ['/admin/posts/posted', '/status'] : ['/admin/posts/posted']) {
        await page.goto(address);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await expect(menu(page)).toBeVisible();
        if (address === '/admin/posts/posted') expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), 'the page is short').toBeLessThanOrEqual(0);
        await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
        // The left edge holds no content, so it shows what is painted behind the page.
        const foot = width > 700 ? height : Math.floor((await menu(page).boundingBox())!.y);
        const wrong = async () => {
          const picture = (await page.screenshot({ animations: 'disabled' })).toString('base64');
          return page.evaluate(async ({ picture, paper, from, foot }) => {
            const image = new Image(); image.src = `data:image/png;base64,${picture}`; await image.decode();
            const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
            const pen = canvas.getContext('2d')!; pen.drawImage(image, 0, 0);
            return Array.from({ length: foot - from }, (_, i) => from + i).flatMap(y => {
              const seen = Array.from(pen.getImageData(3, y, 1, 1).data).slice(0, 3);
              return seen.some((part, i) => Math.abs(part - paper[i]) > 8) ? [`${y}: ${seen}`] : [];
            });
          }, { picture, paper: [...paper], from: foot - 250, foot });
        };
        await expect.poll(wrong, { message: address }).toEqual([]);
        if (process.env.ADMIN_SHELL_SHOTS) await page.screenshot({ path: `${process.env.ADMIN_SHELL_SHOTS}/short${address.replaceAll('/', '_')}-${theme}-${width}.png` });
      }
    });
  }
}

for (const width of [1280, 390]) {
  test(`your account and the light and dark switch are at the foot of Settings at ${width}px`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 844 });
    await authenticate(context);
    await page.goto('/admin/settings/alerts');
    const foot = page.getByRole('main');
    const theme = foot.getByRole('button', { name: /^Switch to/ });
    const wasDark = await page.locator('html').evaluate(el => el.classList.contains('dark'));
    await theme.click();
    await expect.poll(() => page.locator('html').evaluate(el => el.classList.contains('dark'))).toBe(!wasDark);
    await page.reload();
    await expect(theme).toBeVisible();
    expect(await page.locator('html').evaluate(el => el.classList.contains('dark'))).toBe(!wasDark);
    const site = page.getByRole('link', { name: /^See the site/ });
    await expect(site).toHaveAttribute('href', '/');
    await expect(site).toHaveAttribute('target', '_blank');
    await foot.getByRole('link', { name: 'Account', exact: true }).click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible();
    await expect(menu(page)).toHaveCount(0);
    const logout = page.waitForResponse(response => response.url().startsWith(`http://127.0.0.1:${port}/auth/v1/logout`) && response.request().method() === 'POST');
    await page.getByRole('main').getByRole('button', { name: 'Sign out', exact: true }).click();
    expect((await logout).status()).toBe(204);
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/(?:\?.*)?$/);
    await expect(menu(page)).toHaveCount(0);
  });
}

for (const role of ['signed-out', 'editor']) {
  test(`${role} cannot mount private navigation`, async ({ page, context }) => {
    if (role !== 'signed-out') await authenticate(context, role);
    await page.goto('/admin/posts');
    await expect(page).toHaveURL(/\/(?:\?.*)?$/);
    await expect(page.getByRole('navigation', { name: 'Admin', exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: /^See the site/ })).toHaveCount(0);
  });
}
