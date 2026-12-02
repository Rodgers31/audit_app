import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { FigureQualification } from '@/lib/evidence/qualification';
import { syntheticEconomicContext } from '../test/fixtures/budgetEconomicContext';
import revenue from './fixtures/budget_revenue_ranked.json';

const PDF = 'https://www.kra.go.ke/synthetic-annual-report.pdf';
const fiscalYear = revenue[1].fiscal_year;
const revenueRows = revenue[1].sources.map(row => {
  if (row.revenue_type === 'Customs & Import Duty' || row.revenue_type === 'PAYE' || row.revenue_type === 'VAT') {
    const proof: FigureQualification = {
      status: row.revenue_type === 'VAT' ? 'conflicting' : 'verified',
      reason: 'retained_source_and_observation_matched',
      source_kind: 'pdf',
      identity: {
        measure: 'amount_billion_kes', entity_id: null, geography: 'KEN', period: fiscalYear,
        unit: 'billion_KES', basis: 'actual', dimensions: { revenue_type: row.revenue_type, category: 'tax' },
      },
      source_document_id: 9, source_url: PDF, publisher: 'Kenya Revenue Authority', receipt_id: 6,
      digest: 'a'.repeat(64), locator: { page: row.revenue_type === 'PAYE' ? 5 : 4, table: 'Collections' },
      document_bytes_checked: true, value_checked: true,
    };
    return { ...row, qualifications: { amount_billion_kes: proof } };
  }
  return row;
});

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

  for (const device of [{ width: 360, dark: true, keyboard: false }, { width: 1440, dark: false, keyboard: true }]) {
    test(`downloads a cited StatCard and chart observation at ${device.width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width: device.width, height: 900 });
      await page.emulateMedia({ colorScheme: device.dark ? 'dark' : 'light' });
      await page.addInitScript(dark => {
        localStorage.setItem('theme', dark ? 'dark' : 'light');
        localStorage.setItem('auditgava-lang', 'en');
        const drawn: string[] = [];
        Object.defineProperty(window, 'figureCanvasText', { value: drawn });
        const fillText = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function (text, x, y, width) {
          if (this.canvas.width === 1080) drawn.push(text);
          fillText.call(this, text, x, y, width);
        };
      }, device.dark);
      await page.route('**/api/v1/budget/enhanced', route => route.fulfill({
        json: { economic_context: syntheticEconomicContext, revenue_by_source: [{ fiscal_year: fiscalYear, sources: revenueRows }] },
      }));
      await page.clock.setFixedTime(Date.now() + 2 * 60 * 60 * 1_000);
      await page.goto('/budget');
      await expect(page.locator('html')).toHaveClass(device.dark ? /\bdark\b/ : /^(?!.*\bdark\b).*$/);

      const gdp = page.getByRole('button', { name: 'Share this figure · GDP', exact: true });
      const dialog = page.getByRole('dialog', { name: 'Share this figure' });
      const open = async (trigger: Locator) => {
        const dimensions = await trigger.boundingBox();
        expect(dimensions?.width).toBeGreaterThanOrEqual(44);
        expect(dimensions?.height).toBeGreaterThanOrEqual(44);
        if (device.keyboard) await trigger.press('Enter');
        else await trigger.tap();
        await expect(dialog).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
        expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      };
      await expect(gdp).toBeVisible();
      await open(gdp);
      await expect(dialog.getByText('KES 12,345,678,000,000', { exact: true })).toBeVisible();
      await expect(dialog.getByRole('link', { name: 'World Bank · 2025', exact: true })).toHaveAttribute('href', syntheticEconomicContext.qualifications.gdp.total_national_gdp.source_url!);
      await downloadPng(page, dialog, device.keyboard, testInfo.outputPath('gdp.png'));
      await page.keyboard.press('Escape');
      await expect(gdp).toBeFocused();
      await expect(page.getByRole('button', { name: 'Share this figure · Budget / GDP', exact: true })).toHaveCount(0);

      const chart = page.getByRole('region', { name: 'Where tax revenue comes from' });
      const source = chart.getByRole('button', { name: /Source: KRA/ });
      await expect(source).toBeVisible();
      const share = chart.getByRole('button', { name: 'Share this figure · Where tax revenue comes from' });
      await open(share);
      const figures = dialog.getByRole('combobox', { name: 'Figure to share' });
      await expect(figures.getByRole('option')).toHaveCount(2);
      await figures.selectOption('PAYE');
      await expect(dialog.getByText('KES 604,500,000,000', { exact: true })).toBeVisible();
      await expect(dialog.getByRole('link', { name: 'Kenya Revenue Authority · FY 2025/26 · PDF p. 5' })).toHaveAttribute('href', `${PDF}#page=5`);
      await downloadPng(page, dialog, device.keyboard, testInfo.outputPath('paye.png'));
      const drawn = await page.evaluate(() => Reflect.get(window, 'figureCanvasText').join(' '));
      expect(drawn).toContain('World Bank · 2025 · auditgava.com');
      expect(drawn).toContain('Kenya Revenue Authority · FY 2025/26 · PDF p. 5 · auditgava.com');
      expect(drawn).toContain('KES 604,500,000,000');
      expect(drawn).not.toContain('6.7%');
      await page.keyboard.press('Escape');
      await expect(share).toBeFocused();
      await open(share);
      await expect(dialog.getByRole('link', { name: 'Download image' })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(share).toBeFocused();
      expect(new URL(page.url()).pathname).toBe('/budget');
    });
  }
});
