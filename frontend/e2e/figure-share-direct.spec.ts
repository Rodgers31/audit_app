import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { FigureQualification } from '@/lib/evidence/qualification';
import { syntheticEconomicContext } from '../test/fixtures/budgetEconomicContext';
import revenue from './fixtures/budget_revenue_ranked.json';
import { registerApiMocks } from './utils/mockApi';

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
    test(`downloads a cited StatCard and chart observation at ${device.width}px`, async ({ page, browserName }, testInfo) => {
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
      // The bundled font may be ready even when a matched local fallback is missing.
      await page.addStyleTag({ content: `
        @font-face {
          font-family: 'Unavailable share image fallback';
          src: local('Unavailable share image fallback');
        }
        dialog figure p:first-child {
          font-family: var(--font-audit-sans), 'Unavailable share image fallback', system-ui, sans-serif;
        }
      ` });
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
      if (browserName === 'chromium') {
        // WebKit may leave the optional face unloaded once a bundled face resolves.
        await expect.poll(() => page.evaluate(() => Array.from(document.fonts)
          .find(face => face.family.includes('Unavailable share image fallback'))?.status)).toBe('error');
      }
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

  test('selects exact nominal service by touch and keyboard, withholds a different amount and an estimate', async ({ page }, testInfo) => {
    const pdf = 'https://www.treasury.go.ke/synthetic-public-debt-report.pdf';
    await page.setViewportSize({ width: 360, height: 860 });
    await page.clock.setFixedTime(Date.now() + 2 * 60 * 60 * 1_000);
    await registerApiMocks(page);
    await page.route('**/api/v1/fiscal/summary', async route => {
      const response = await route.fetch();
      const base = await response.json();
      const periods = [
        ['FY 2022/23', 60000000000, 60000000000, 'Actual'],
        ['FY 2023/24', 61000000000, 62000000000, 'Actual'],
        ['FY 2024/25', 63000000000, 63000000000, 'Approved'],
      ] as const;
      const history = periods.map(([fiscal_year, amount, value_kes, vintage]) => ({
        ...base.current, fiscal_year, debt_service_cost: amount, debt_service_per_shilling: 50,
        measure_qualifications: {
          ...base.current.measure_qualifications,
          debt_service_cost: {
            value_kes, fiscal_year, vintage, basis: 'total_debt_service_interest_and_principal', precision_kes: 1e6,
            source: { publisher: 'The National Treasury', url: pdf, sha256: 'a'.repeat(64), page: 'Table 4.1-1, PDF p.37' },
          },
        },
      }));
      await route.fulfill({ response, json: { ...base, history, current: history.at(-1) } });
    });
    await page.goto('/debt');
    const chart = page.getByRole('figure', { name: 'The cost of debt over time', exact: true });
    const button = (year: string) => chart.getByRole('button', { name: new RegExp(`^FY ${year} · Debt repayments`) });
    const share = chart.getByRole('button', { name: 'Share this figure · Debt repayments', exact: true });
    await expect(button('2022/23')).toBeVisible();
    await button('2022/23').tap();
    await expect(button('2022/23')).toHaveAttribute('aria-pressed', 'true');
    await share.tap();
    const dialog = page.getByRole('dialog', { name: 'Share this figure' });
    await expect(dialog.getByText('KES 60,000,000,000', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('link', { name: 'The National Treasury · FY 2022/23 · PDF p. 37', exact: true })).toHaveAttribute('href', pdf + '#page=37');
    await downloadPng(page, dialog, false, testInfo.outputPath('actual-debt-repayments.png'));
    await page.keyboard.press('Escape');
    await expect(share).toBeFocused();
    for (const invalid of ['2023/24', '2024/25']) {
      await button(invalid).press('Enter');
      await expect(button(invalid)).toHaveAttribute('aria-pressed', 'true');
      await expect(share).toHaveCount(0);
    }
    await expect(chart.getByRole('button', { name: /Share this figure · Shillings/ })).toHaveCount(0);
    await button('2022/23').press('Enter');
    await share.press('Enter');
    await expect(dialog.getByText('KES 60,000,000,000', { exact: true })).toBeVisible();
  });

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
