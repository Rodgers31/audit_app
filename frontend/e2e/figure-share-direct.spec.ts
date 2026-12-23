import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { FigureQualification } from '@/lib/evidence/qualification';

async function downloadPng(page: Page, dialog: Locator, keyboard: boolean, file: string) {
  const prepare = dialog.getByRole('button', { name: 'Prepare image' });
  if (keyboard) await prepare.press('Enter');
  else await prepare.tap();
  const save = dialog.getByRole('link', { name: 'Download image' });
  await expect(save).toBeVisible();
  const pending = page.waitForEvent('download');
  if (keyboard) await save.press('Enter');
  else await save.tap();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('auditgava-figure.png');
  await download.saveAs(file);
  const image = await readFile(file);
  expect(image.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(image.readUInt32BE(16)).toBe(1080);
  expect(image.readUInt32BE(20)).toBeGreaterThan(400);
}

test.describe('Share public figures without leaving the page', () => {
  test.use({ hasTouch: true, reducedMotion: 'reduce' });

  test('shares the selected Home chart stock in KES while withholding a conflicting month and the ratio', async ({ page }, testInfo) => {
    const pdf = 'https://www.centralbank.go.ke/synthetic-stock-statement.pdf';
    await page.setViewportSize({ width: 360, height: 860 });
    await page.clock.setFixedTime(Date.now() + 2 * 60 * 60 * 1_000);
    const timeline = [2024, 2025, 2026].map((year, index) => {
      const month = `${year}-06`;
      const amount = (11 + index) * 1e12 + 97_471_100;
      const proof: FigureQualification = {
        status: 'verified', reason: 'retained_source_and_observation_matched', source_kind: 'pdf',
        identity: { measure: 'total', entity_id: null, geography: 'KEN', period: String(year), unit: 'KES', basis: 'actual', dimensions: {} },
        source_document_id: 1, receipt_id: 1, digest: 'a'.repeat(64), publisher: 'Central Bank of Kenya',
        source_url: pdf, locator: { cell: `${month} / total`, page: 54 + index, table: 'Table 4.1.3' },
        document_bytes_checked: true, value_checked: true,
      };
      const gdp: FigureQualification = {
        ...proof, source_kind: 'api', source_url: 'https://api.worldbank.org/v2/country/KEN/indicator/NY.GDP.MKTP.CN',
        publisher: 'World Bank', identity: { ...proof.identity, measure: 'gdp', basis: 'current_prices' },
        locator: { indicator: 'NY.GDP.MKTP.CN', country: 'KEN', date: String(year), json_path: '$[1][0].value' },
      };
      const derived: FigureQualification = {
        ...proof, identity: { ...proof.identity, measure: 'gdp_ratio', basis: 'derived', unit: 'percent' },
      };
      return {
        year, unit: 'KES', total: amount, domestic: null, external: null,
        gdp_ratio: 50, gdp: amount * 2, qualifications: { total: proof, gdp, gdp_ratio: derived },
        period: { stock_as_of_month: year === 2025 ? '2025-11' : month, gdp_calendar_year: year },
      };
    });
    await page.route('**/api/v1/debt/timeline', route => route.fulfill({ json: { status: 'success', timeline } }));
    await page.goto('/');
    const nominal = page.getByRole('figure', { name: 'Debt in shillings' });
    const share = nominal.getByRole('button', { name: 'Share this figure · Debt in shillings' });
    const plot = nominal.locator('[data-debt-plot-target]');
    await expect(nominal.locator('[data-debt-point="2024"]')).toBeVisible();
    const bounds = await plot.boundingBox();
    await plot.tap({ position: { x: bounds!.width * 0.05, y: bounds!.height / 2 } });
    const year = page.getByRole('combobox', { name: 'Choose a year' });
    await expect(year).toHaveValue('2024');
    const ratio = page.getByRole('figure', { name: 'Debt as a share of GDP' });
    await expect(ratio.locator('[data-debt-point="2024"]')).toBeVisible();
    await expect(ratio.getByRole('button', { name: /Share this figure/ })).toHaveCount(0);
    await share.tap();
    const dialog = page.getByRole('dialog', { name: 'Share this figure' });
    await expect(dialog.getByText('KES 11,000,097,471,100', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('link', { name: 'Central Bank of Kenya · June 2024 · PDF p. 54', exact: true })).toHaveAttribute('href', pdf + '#page=54');
    await downloadPng(page, dialog, false, testInfo.outputPath('national-debt-stock.png'));
    await page.keyboard.press('Escape');
    await expect(share).toBeFocused();
    await year.selectOption('2025');
    await expect(share).toHaveCount(0);
    await year.selectOption('2026');
    await share.press('Enter');
    await expect(dialog.getByText('KES 13,000,097,471,100', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('link', { name: /June 2026 · PDF p. 56/ })).toBeVisible();
  });
});
