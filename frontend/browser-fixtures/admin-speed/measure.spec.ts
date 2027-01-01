/**
 * How late an admin page finishes painting, and how much it moves (#774).
 *
 * Build and start the app first (playwright.admin-speed.config.ts says how).
 * Every run has the same made-up data, each answer held for 400 ms, and a
 * processor four times slower than this one, so two builds can be compared.
 * "Settled" is when the page last changed: the point where you can use it.
 * ADMIN_SPEED_PAGES is a comma-separated list of addresses.
 */
import { appendFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { session } from '../admin-shell/service.cjs';
import { GET as social } from '../admin-redesign/api';
import { GET as operations } from '../admin-redesign/operations';

const PAGES = (process.env.ADMIN_SPEED_PAGES ?? '/admin,/admin/posts').split(',');
const HELD_MS = 400;
const RUNS = 3;
const middle = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

for (const width of [390, 1280]) {
  for (const path of PAGES) {
    test(`${path} at ${width}`, async ({ browser, baseURL }) => {
      const paints: number[] = [], moves: number[] = [], ends: number[] = [];
      let movers = '';
      for (let run = 0; run < RUNS; run += 1) {
        const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, baseURL });
        await context.addCookies([{ name: 'sb-127-auth-token', domain: '127.0.0.1', path: '/',
          value: 'base64-' + Buffer.from(JSON.stringify(session('admin'))).toString('base64url') }]);
        const page = await context.newPage();
        await page.route('**/api/v1/**', async route => {
          const request = route.request(), url = new URL(request.url());
          if (request.method() !== 'GET') return route.fulfill({ status: 403, json: { detail: 'Writes are off here' } });
          const answer = await (url.pathname.includes('/admin/social/') ? social : operations)(new Request(url));
          await new Promise(done => setTimeout(done, HELD_MS));
          return route.fulfill({ status: answer.status, contentType: 'application/json', body: await answer.text(),
            headers: { 'Access-Control-Allow-Origin': '*' } });
        });
        await page.addInitScript(() => {
          const seen = window as unknown as { paint: number; changed: number; moved: number; movers: string[] };
          new MutationObserver(() => { seen.changed = performance.now(); })
            .observe(document, { childList: true, subtree: true, characterData: true });
          seen.changed = 0; seen.paint = 0; seen.moved = 0; seen.movers = [];
          new PerformanceObserver(list => { for (const entry of list.getEntries()) seen.paint = entry.startTime; })
            .observe({ type: 'largest-contentful-paint', buffered: true });
          new PerformanceObserver(list => {
            for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean; sources: { node?: Element }[] }[]) {
              if (entry.hadRecentInput) continue;
              seen.moved += entry.value;
              seen.movers.push(entry.value.toFixed(3) + ' ' + entry.sources.map(s => s.node?.nodeName + '.' + String((s.node as Element)?.className ?? '').slice(0, 40)).join(' | '));
            }
          }).observe({ type: 'layout-shift', buffered: true });
        });
        const slow = await context.newCDPSession(page);
        await slow.send('Emulation.setCPUThrottlingRate', { rate: 4 });
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await page.waitForFunction(() => performance.now() - (window as unknown as { changed: number }).changed > 900);
        const found = await page.evaluate(() => {
          const seen = window as unknown as { paint: number; changed: number; moved: number; movers: string[] };
          return { paint: seen.paint, changed: seen.changed, moved: seen.moved, movers: seen.movers };
        });
        paints.push(found.paint); moves.push(found.moved); ends.push(found.changed); movers = found.movers.join('\n    ');
        if (run === 0 && process.env.ADMIN_SPEED_SHOTS) {
          await page.screenshot({ path: `${process.env.ADMIN_SPEED_SHOTS}/${path.replaceAll('/', '_')}-${width}.png` });
        }
        await context.close();
      }
      const line = `| \`${path}\` | ${width} | ${(middle(paints) / 1000).toFixed(1)} s | ${(middle(ends) / 1000).toFixed(1)} s | ${middle(moves).toFixed(3)} |`;
      console.log(`${line}\n    ${movers}`);
      if (process.env.ADMIN_SPEED_OUT) appendFileSync(process.env.ADMIN_SPEED_OUT, line + '\n');
    });
  }
}
