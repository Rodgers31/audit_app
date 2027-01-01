import { test, expect, type Page } from '@playwright/test';
import { session } from './service.cjs';
import { GET as operations } from '../admin-redesign/operations';
import { mistake, ONE } from '../../tests/adminMistakes';

/** From the list to a published answer, with the keyboard only. Nothing is published or sent: the server is made up. */
test.use({ reducedMotion: 'reduce' });

async function reach(page: Page, name: string, role: 'button' | 'link' | 'textbox' = 'button') {
  const target = page.getByRole(role, { name }).last();
  await expect(target).toBeVisible();
  for (let press = 0; press < 80 && !(await target.evaluate(one => one === document.activeElement)); press += 1) await page.keyboard.press('Tab');
  await expect(target).toBeFocused();
  return target;
}

for (const width of [1280, 390]) {
  test(`a mistake is checked, read over and published by keyboard at ${width}px`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 844 });
    await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session('admin'))).toString('base64url'), domain: '127.0.0.1', path: '/' }]);
    await page.addInitScript(() => {
      const seen = window as unknown as { moved: number };
      seen.moved = 0;
      new PerformanceObserver(list => list.getEntries().forEach(entry => {
        const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
        if (!shift.hadRecentInput) seen.moved += shift.value;
      })).observe({ type: 'layout-shift', buffered: true });
    });
    const sent: unknown[] = [];
    await page.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      const answer = (status: number, json: unknown) => route.fulfill({ status, json, headers: { 'Access-Control-Allow-Origin': '*' } });
      if (url.hostname !== '127.0.0.1') return route.abort('blockedbyclient');
      if (!url.pathname.startsWith('/api/v1/')) return route.continue();
      if (request.method() === 'POST' && url.pathname.endsWith(`/admin/mistakes/${ONE}/finish`)) {
        const { work } = request.postDataJSON();
        sent.push(work);
        return answer(200, mistake({ state: 'they_right', revision: 2, work, done: { at: '2027-01-02T12:00:00', published: true, answer: 'sent', site_says: '2024/25' } }));
      }
      if (request.method() !== 'GET') return answer(403, { detail: 'All writes held' });
      const response = await operations(new Request(url));
      return answer(response.status, await response.json());
    });
    const moved = () => page.evaluate(() => (window as unknown as { moved: number }).moved);

    await page.goto('/admin/readers');
    await reach(page, 'Check it : Example County, What the auditor found', 'link');
    expect(await moved()).toBeLessThanOrEqual(0.01);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Example County, What the auditor found');
    // The made-up server has the setting off, and then nothing can go out.
    await reach(page, 'They’re right');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Publish' })).toBeDisabled();

    const ready = mistake();
    await page.route(`**/api/v1/admin/mistakes/${ONE}`, route => route.fulfill({ json: ready, headers: { 'Access-Control-Allow-Origin': '*' } }));
    await page.reload();
    await reach(page, 'In the report', 'textbox');
    await page.keyboard.type('2023/24');
    await reach(page, 'They’re right');
    await page.keyboard.press('Enter');
    await reach(page, 'What readers will see', 'textbox');
    await page.keyboard.type('We had the wrong year.');
    await reach(page, 'Your answer to them', 'textbox');
    await page.keyboard.type('Thank you.');
    await reach(page, 'Publish and send');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toContainText('We had the wrong year.');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    expect(sent).toEqual([]);
    await expect(page.getByRole('button', { name: 'Publish and send' })).toBeFocused();
    await page.keyboard.press('Enter');
    await reach(page, 'Publish and send');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Done. It’s on the Corrections page. The answer is sent.')).toBeVisible();
    expect(sent).toEqual([expect.objectContaining({ verdict: 'they_right', report_says: '2023/24', public_summary: 'We had the wrong year.', answer: 'Thank you.' })]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
