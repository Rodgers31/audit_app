import { expect, test } from '@playwright/test';
import { readFile } from 'fs/promises';
import { accessibilityFaults, wide } from './utils/countyRecords';

// The test server has no list of loans, so the World Bank has no date here. `__tests__/sources.test.tsx` covers it.
const PUBLISHERS = [
  ['Controller of Budget', '3 months to 30 September 2026'], ['Auditor-General', '2024/25'], ['National Treasury', '30 September 2026'],
  ['Central Bank', 'June 2026'], ['Kenya Revenue Authority', '2025/26'], ['Bureau of Statistics', 'November 2026'], ['World Bank', ''],
] as const;

test('the server sends every publisher with the date of its newest report', async ({ request }) => {
  const html = await (await request.get('/sources')).text();
  for (const [, date] of PUBLISHERS) expect(html).toContain(date);
  expect(html).not.toMatch(/unavailable/i);
});

for (const width of [1280, 390, 320]) {
  test(`seven publishers, each opening its own report, at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/sources');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Data and sources');
    const shelf = page.getByRole('region', { name: 'The newest report from each publisher' });
    await expect(shelf.getByRole('listitem')).toHaveCount(7);
    for (const [name, date] of PUBLISHERS) {
      const publisher = shelf.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) });
      await expect(publisher).toContainText(date);
      await expect(publisher.getByRole('link')).toHaveAttribute('href', /^https:\/\//);
    }
    expect(await wide(page)).toBeLessThanOrEqual(0);
    expect(await accessibilityFaults(page)).toEqual([]);
  });
}

test('a keyboard reaches the corrections and saves the data', async ({ page }) => {
  await page.goto('/sources');
  const how = page.getByRole('region', { name: 'How a figure gets here' });
  await expect(how.getByRole('link', { name: 'See corrections' })).toHaveAttribute('href', '/corrections');
  await expect(how.getByRole('link', { name: 'Report a wrong figure' })).toBeVisible();
  const saving = page.waitForEvent('download');
  await how.getByRole('button', { name: 'Download the data' }).press('Enter');
  const file = await saving;
  expect(file.suggestedFilename()).toBe('auditgava-counties-2025-26.csv');
  expect((await readFile(await file.path(), 'utf8')).trim().split('\r\n')).toHaveLength(48);
});
