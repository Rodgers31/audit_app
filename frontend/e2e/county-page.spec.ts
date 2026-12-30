import { expect, test, type Page } from '@playwright/test';
import { accessibilityFaults, openPage, wide, withFindings } from './utils/countyRecords';

const tab = (page: Page, name: string) => page.getByRole('main').getByRole('link', { name, exact: true }).first();
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name });

test('the money of a county is in the page the server sends', async ({ request }) => {
  const html = await (await request.get('/counties/makueni?tab=money')).text();
  expect(html).toContain('<title>Makueni County’s money: what came in and what was spent | AuditGava</title>');
  expect(html).toMatch(/Makueni planned KES 12\.9B, got 12\.6B and spent 11\.3B/);
  expect(html).toMatch(/href="https:\/\/cob\.go\.ke\/[^"]*#page=\d+"/);
});

test('older numbers and older tab names still open the right place', async ({ page }) => {
  for (const [address, name] of [['/counties/001', 'Nairobi'], ['/counties/047', 'Mombasa'], ['/counties/Murang%27a', 'Murang’a']] as const) {
    await page.goto(address);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
  }
  for (const [old, now] of [['budget', 'Money'], ['audit', 'What the auditor found'], ['accountability', 'Scores']] as const) {
    await page.goto(`/counties/nairobi?tab=${old}`);
    await expect(tab(page, now)).toHaveAttribute('aria-current', 'page');
  }
});

test('a tab opens by keyboard, stays after a reload, and Back leaves it', async ({ page }) => {
  await openPage(page, '/counties/siaya');
  await tab(page, 'Money').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/counties\/siaya\?tab=money/);
  await expect(heading(page, /^Siaya planned KES/)).toBeVisible();
  await page.reload();
  await expect(tab(page, 'Money')).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(tab(page, 'Overview')).toHaveAttribute('aria-current', 'page');
});

test('a county’s tabs open every time', async ({ browser, baseURL }) => {
  // 36 fresh pages took 20 to 22 s on GitHub, and once over 30. A press that does nothing still fails in 5 s.
  test.setTimeout(90_000);
  // Before lib/navigation/WakePage.tsx, about one press in ten did nothing. Each new page has its own chance to fail.
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let visit = 0; visit < 6; visit++) {
      const context = await browser.newContext({ baseURL });
      const page = await context.newPage();
      await openPage(page, '/counties/siaya');
      await tab(page, 'Money').press('Enter');
      await expect(page).toHaveURL(/tab=money/, { timeout: 5000 });
      await context.close();
    }
  }));
});

test('the newest findings come first by how serious they are, with the auditor’s own words', async ({ page }) => {
  await withFindings(page);
  await openPage(page, '/counties/kiambu?tab=auditor');
  await expect(heading(page, '68 findings in the newest audit')).toBeVisible();
  const findings = page.locator('#findings');
  // None of these is serious, so the warnings come first and the notes last.
  await expect(findings.getByRole('heading', { level: 3, name: /^(Serious|Warnings|Notes) \d+$/ })).toHaveText([/^Warnings\s*62$/, /^Notes\s*6$/]);
  await expect(findings.locator('blockquote').first()).toBeVisible();
  await expect(findings.getByRole('link', { name: /^Open page 262 of the report/ })).toHaveAttribute('href', /^https:\/\/oagkenya\.go\.ke\/.*#page=262$/);
  await expect(page.getByRole('main')).not.toContainText(/total (questioned|flagged)|amount questioned in all/i);
  const rows = findings.locator('button[aria-expanded]');
  await expect(rows).toHaveCount(6);
  await findings.getByRole('button', { name: 'See all 62 warnings' }).press('Enter');
  await expect.poll(() => rows.count()).toBeGreaterThan(6);
});

test('an unknown county offers a way on', async ({ page }) => {
  await page.goto('/counties/999');
  await expect(heading(page, 'We can’t find that county')).toBeVisible();
  await page.goto('/counties/Kiambo');
  await expect(page.getByRole('main').getByRole('link', { name: /Kiambu/ }).first()).toHaveAttribute('href', /\/counties\/kiambu/);
});

test('findings that do not load say so, keep the money, and can be asked for again', async ({ page }) => {
  await withFindings(page);
  let down = true;
  await page.route(url => url.pathname === '/api/v1/audit-records/findings', route => down ? route.fulfill({ status: 500, json: { detail: 'down' } }) : route.fallback());
  await openPage(page, '/counties/kiambu?tab=auditor&year=all');
  const again = page.getByRole('button', { name: 'Try again' }).first();
  await expect(again).toBeVisible({ timeout: 25_000 });
  await expect(page.getByRole('main')).not.toContainText(/\b0 findings\b|NaN/);
  down = false;
  await tab(page, 'Money').click();
  await expect(heading(page, /^Kiambu planned KES/)).toBeVisible();
});

test('a broken answer never crashes the page or turns into a zero', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
  for (const answer of [null, [], 'garbage', {}, { county: 'nairobi' }]) {
    let calls = 0;
    await page.unrouteAll();
    await page.route(url => url.pathname === '/api/v1/budget-records/counties/nairobi', route => { calls++; return route.fulfill({ json: answer }); });
    await openPage(page, '/counties/nairobi?tab=money');
    await expect.poll(() => calls).toBeGreaterThan(0);
    await expect(heading(page, /^Nairobi planned KES/)).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText(/NaN|undefined/);
  }
  expect(errors).toEqual([]);
});

for (const width of [320, 390, 768, 1024, 1280]) {
  test(`nothing runs off the side at ${width}px, in any tab`, async ({ page }) => {
    await withFindings(page);
    await page.setViewportSize({ width, height: 844 });
    for (const name of ['overview', 'money', 'auditor', 'scores']) {
      await page.goto(`/counties/nairobi?tab=${name}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByText(/^Loading /)).toHaveCount(0);
      expect(await wide(page), name).toBe(0);
    }
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`has no detected accessibility faults in ${colorScheme}, in any tab`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await withFindings(page);
    for (const name of ['overview', 'money', 'auditor', 'scores']) {
      await page.goto(`/counties/nairobi?tab=${name}`);
      await expect(page.getByText(/^Loading /)).toHaveCount(0);
      expect(await accessibilityFaults(page), name).toEqual([]);
    }
  });
}
