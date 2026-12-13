import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

test('a rejected map bundle leaves Home and County Explorer usable', async ({ page }) => {
  const manifest = JSON.parse(readFileSync(join(process.cwd(), '.next/react-loadable-manifest.json'), 'utf8'));
  const entries = Object.entries(manifest).filter(([key]) => key.includes('components/InteractiveKenyaMap'));
  expect(entries).toHaveLength(1);
  const files = (entries[0][1] as { files: string[] }).files;
  expect(files.length).toBeGreaterThan(0);
  const mapBundle = files[files.length - 1];
  let rejected = 0;
  await page.route(url => url.pathname.endsWith(mapBundle), route => {
    rejected += 1;
    return route.abort('failed');
  });

  await page.goto('/');
  await expect.poll(() => rejected).toBeGreaterThan(0);
  const map = page.locator('#home-map');
  const notice = map.getByRole('alert');
  await expect(notice).toContainText('Could not load the county map.');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(map.getByRole('link', { name: /^Explore / })).toBeVisible();
  await notice.getByRole('link', { name: 'County Explorer', exact: true }).click();
  await expect(page).toHaveURL(/\/counties$/);
});
