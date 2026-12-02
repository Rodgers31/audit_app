import { expect, test } from '@playwright/test';

const title = 'Counties with the most serious findings';
const statistics = '**/api/v1/audits/statistics';

test.describe('published county ranking', () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 780 } });

  test('shows ten counts first and expands by touch and keyboard without reflow', async ({ page }) => {
    await page.route(statistics, route => route.fulfill({
      json: {
        county_critical_ranking: Array.from({ length: 12 }, (_, index) => ({
          entity_id: index + 1,
          county: index === 0 ? 'A long county name for checking the readable narrow ranking' : `Fixture county ${index + 1}`,
          critical_count: 12 - index,
        })),
      },
    }));
    await page.goto('/audits');

    const region = page.getByRole('region', { name: title });
    const rows = region.getByRole('listitem');
    await expect(rows).toHaveCount(10);
    await expect(rows.first()).toContainText(/A long county name.*12/);
    await expect(rows.last()).toContainText(/Fixture county 10.*3/);
    await expect(region).toContainText('Report coverage varies by county.');
    expect(await region.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);

    const showAll = region.getByRole('button', { name: 'Show all 12 listed counties' });
    await expect(showAll).toHaveAttribute('aria-expanded', 'false');
    expect((await showAll.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await showAll.tap();
    await expect(rows).toHaveCount(12);
    await expect(rows.last()).toContainText(/Fixture county 12.*1/);
    const collapse = region.getByRole('button', { name: 'Show the first 10 counties' });
    await expect(collapse).toHaveAttribute('aria-expanded', 'true');
    await collapse.press('Enter');
    await expect(showAll).toBeFocused();
    await expect(rows).toHaveCount(10);

    await page.setViewportSize({ width: 1280, height: 900 });
    const severity = page.getByRole('region', { name: 'Findings by severity' });
    const severityBox = await severity.boundingBox();
    const rankingBox = await region.boundingBox();
    expect(rankingBox?.y).toBe(severityBox?.y);
    expect(rankingBox!.x).toBeGreaterThan(severityBox!.x);
  });
});

test('distinguishes no listed findings, older responses and transport errors', async ({ page }) => {
  let response: { status?: number; json: Record<string, unknown> } = { json: { county_critical_ranking: [] } };
  await page.route(statistics, route => route.fulfill(response));

  await page.goto('/audits');
  const region = page.getByRole('region', { name: title });
  await expect(region.getByRole('status')).toHaveText('No serious county findings are listed in the available collection.');
  await expect(region.getByRole('list')).toHaveCount(0);

  response = { json: { top_flagged_counties: [{ county: 'Legacy county', critical_count: 1 }] } };
  await page.reload();
  await expect(region.getByRole('status')).toHaveText('The full county ranking is unavailable.');
  await expect(region.getByRole('list')).toHaveCount(0);

  response = { status: 404, json: { detail: 'Fixture failure' } };
  await page.reload();
  await expect(region.getByRole('alert')).toHaveText('The county ranking could not be loaded.');
  response = { json: { county_critical_ranking: [{ entity_id: 54, county: 'Recovered county', critical_count: 6 }] } };
  await region.getByRole('button', { name: 'Try again' }).press('Enter');
  await expect(region.getByRole('listitem')).toContainText(/Recovered county.*6/);
});
