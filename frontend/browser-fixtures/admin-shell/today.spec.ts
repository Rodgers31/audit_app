/**
 * Today, "Is the site OK?" and the alerts on the three drawn mornings, as an admin in Chicago sees them.
 * ADMIN_SHELL_SHOTS saves each one as a picture, to lay beside the drawing.
 */
import { expect, test, type Page } from '@playwright/test';
import { ALERT_SETTINGS, MORNINGS } from '../admin-redesign/today';
import { session } from './service.cjs';

const SIZES = [{ width: 1280, height: 900 }, { width: 390, height: 844 }];
const DRAWN = [
  ['Main', '/admin', 'Last night’s load didn’t start'], ['TodayGood', '/admin', 'Everything loaded last night'], ['TodayBad', '/admin', '3 of 15 sources didn’t load'],
  ['Health', '/admin/health', 'Is the site OK?'], ['Alerts', '/admin/settings/alerts', 'Settings'],
] as const;
test.use({ timezoneId: 'America/Chicago' });

async function open(page: Page, morning: keyof typeof MORNINGS, path: string) {
  const { now, nights, waiting, health } = MORNINGS[morning];
  await page.context().addCookies([{ name: 'sb-127-auth-token', domain: '127.0.0.1', path: '/',
    value: 'base64-' + Buffer.from(JSON.stringify(session('admin'))).toString('base64url') }]);
  const answers: Record<string, object> = { nights, waiting, health: { ...health, checked_at: now, server: { state: 'up' } }, alerts: ALERT_SETTINGS };
  await page.route('**/*', route => {
    const url = new URL(route.request().url()), mine = answers[url.pathname.replace('/api/v1/admin/', '')];
    if (url.hostname !== '127.0.0.1') return route.abort('blockedbyclient');
    if (mine && route.request().method() === 'GET') return route.fulfill({ json: mine, headers: { 'Access-Control-Allow-Origin': '*' } });
    return url.pathname.startsWith('/api/v1/') ? route.fulfill({ status: 403, json: { detail: 'Not in this test' } }) : route.continue();
  });
  // The page's own clock. The sign-in keeps real time, so only Date is set.
  await page.addInitScript(at => {
    const Real = Date;
    // eslint-disable-next-line no-global-assign
    Date = class extends Real { constructor(...given: []) { super(...((given.length ? given : [at]) as [])); }
      // The public footer's year was written by the server, whose clock is the real one.
      getUTCFullYear() { return new Real().getUTCFullYear(); } } as DateConstructor;
  }, Date.parse(now));
  await page.goto(path);
}

for (const size of SIZES) for (const scheme of ['light', 'dark'] as const) {
  for (const [name, path, title] of DRAWN) {
    test(`${name} at ${size.width}, ${scheme}`, async ({ page }) => {
      const problems: string[] = [];
      page.on('pageerror', problem => problems.push(problem.message));
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.addInitScript(theme => localStorage.setItem('theme', theme), scheme);
      await open(page, name in MORNINGS ? name as keyof typeof MORNINGS : 'Main', path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
      await expect(page.getByRole('main').getByText('Loading', { exact: false })).toHaveCount(0);
      await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
      // Nothing is wider than the screen.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(problems).toEqual([]);
      if (process.env.ADMIN_SHELL_SHOTS) {
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: `${process.env.ADMIN_SHELL_SHOTS}/${name}-${size.width}-${scheme}.png`, fullPage: true });
      }
    });
  }
}
