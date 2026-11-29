import { expect, test } from '@playwright/test';
import type { CountyAccountabilityComparison } from '../types';
import { waitForAppReady } from './utils/selectors';

test.use({ hasTouch: true, viewport: { width: 360, height: 840 }, reducedMotion: 'reduce' });

test('audit list, map and Score show the same published rank', async ({ page, request }) => {
  const endpoint = '/api/v1/counties/accountability/comparison';
  const response = await request.get(endpoint);
  expect(response.ok()).toBe(true);
  const data: CountyAccountabilityComparison = await response.json();
  const county = data.counties.find(row => row.county_name === 'Baringo');
  expect(county?.county_code).toBe('030');
  expect(county?.rank).toBeGreaterThanOrEqual(1);

  let browserRequests = 0;
  page.on('request', req => {
    if (new URL(req.url()).pathname === endpoint) browserRequests += 1;
  });
  await page.goto('/counties?view=all');
  await waitForAppReady(page);
  await page.getByRole('button', { name: 'Audit record', exact: true }).tap();
  await expect(page.getByText(`${data.counties_ranked} of ${data.county_count} counties with comparable evidence`, { exact: true })).toBeVisible();
  const label = `${county?.grade} · ${county?.score}/100`;
  const listing = page.getByRole('list', { name: 'County Rankings', exact: true });
  const row = listing.getByRole('link', { name: /Baringo/ });
  await expect(row).toContainText(label);
  await expect(row).toHaveAccessibleName(new RegExp(`Rank ${county?.rank}.*Baringo`));

  await page.getByRole('button', { name: 'Map', exact: true }).tap();
  const area = page.getByRole('region', { name: 'County audit record map' });
  await area.getByRole('link', { name: `Baringo, Audit record, ${label}`, exact: true }).tap();
  const readout = page.getByRole('dialog');
  await expect(readout.getByText(label, { exact: true })).toBeVisible();
  await expect(readout.getByText('Comparable rank', { exact: true }).locator('..')).toContainText(String(county?.rank));
  expect(browserRequests).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);

  await page.goto('/counties/baringo?tab=accountability');
  await expect(page.getByText(`Rank ${county?.rank} of ${data.counties_ranked} comparable counties`, { exact: true })).toBeVisible();
  await expect(page.getByText('Regional average grade', { exact: true })).toHaveCount(0);
});
