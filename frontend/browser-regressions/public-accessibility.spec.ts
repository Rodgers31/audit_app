import { expect, test } from '@playwright/test';
import { source as axeSource } from 'axe-core';
import lenderGroups from '../e2e/fixtures/debt_lender_groups.json';
import nationalObservation from '../e2e/fixtures/debt_overview.json';
import { waitForAppReady } from '../e2e/utils/selectors';

test.describe('Public WCAG 2.1 AA checks', () => {
  test.use({ reducedMotion: 'reduce' });

  const routes = [
    '/', '/budget', '/debt', '/counties', '/counties/nairobi',
    '/counties/compare?ids=047,001', '/transparency', '/audits', '/sources',
    '/accountability/unaccounted-funds', '/learn', '/about', '/privacy', '/terms', '/accessibility',
  ];

  for (const path of routes) {
    for (const width of [360, 1440]) {
      for (const colorScheme of ['light', 'dark'] as const) {
        test(`${path} at ${width}px in ${colorScheme} mode has no detected accessibility violations`, async ({ page }) => {
          await page.setViewportSize({ width, height: 820 });
          await page.emulateMedia({ colorScheme });
          if (path === '/debt') {
            // Keep the mixed-date register and charts populated independently
            // of the official headline selected by the fixture API.
            await page.route('**/api/v1/debt/national', route => route.fulfill({
              json: {
                ...nationalObservation,
                data: { ...nationalObservation.data, categories: lenderGroups },
              },
            }));
          }
          const response = await page.goto(path);
          expect(response?.ok()).toBe(true);
          expect(await page.locator('html').evaluate(html => html.classList.contains('dark'))).toBe(colorScheme === 'dark');
          await waitForAppReady(page);
          if (path === '/debt') {
            await expect(page.getByTestId('national-debt-outstanding')).toHaveText('KES 13.53T');
            await expect(page.locator('time[datetime="2026-09-30"]')).toHaveText('30 September 2026');
            await page.getByRole('button', { name: /The National Treasury ·/ }).click();
            const evidence = page.getByRole('dialog');
            await expect(evidence.getByRole('link', { name: /Public Debt Bulletin, September 2026/ })).toHaveAttribute(
              'href', 'https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/September%202026%20Monthly%20Bulletin.pdf#page=1',
            );
            await page.keyboard.press('Escape');
            await expect(evidence).toBeHidden();
            await expect(page.getByRole('heading', { name: 'For every KES 100 collected' })).toBeVisible();
            await expect(page.locator('[data-debt-donut]')).toBeVisible();
          }
          await page.evaluate(() => document.fonts.ready);
          const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
          expect(documentWidth, `${path} must fit the viewport`).toBe(width);
          if (width === 360) {
            const smallText = await page.getByRole('main').locator('*').evaluateAll(elements =>
              elements.flatMap(element => {
                if (!element.getClientRects().length ||
                    element.closest('.sr-only, [aria-hidden=true]') ||
                    getComputedStyle(element).visibility !== 'visible' ||
                    parseFloat(getComputedStyle(element).fontSize) >= 12) return [];
                const text = Array.from(element.childNodes)
                  .filter(child => child.nodeType === Node.TEXT_NODE)
                  .map(child => child.textContent?.trim()).filter(Boolean).join(' ');
                return text ? [text] : [];
              }));
            expect(smallText, 'visible content text must be at least 12px').toEqual([]);
          }
          await page.addScriptTag({ content: axeSource });

          const violations = await page.evaluate(async () => {
            const axe = (window as Window & { axe?: typeof import('axe-core') }).axe;
            if (!axe) throw new Error('axe-core did not load');
            const result = await axe.run(document, {
              runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
            });
            return result.violations.map(({ id, nodes }) => ({
              id, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
            }));
          });
          expect(violations).toEqual([]);
        });
      }
    }
  }

  test('Home fiscal status remains readable when the fiscal snapshot is unavailable', async ({ page }) => {
    await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
    await page.route('**/api/v1/fiscal/summary', route => route.fulfill({
      json: { history: [], total_fiscal_years: 0 },
    }));
    await page.goto('/');
    await waitForAppReady(page);
    await expect(page.getByText('— Fiscal Snapshot', { exact: true })).toBeVisible();

    const status = page.getByText(/Fiscal Health:/i);
    await expect(status).toBeVisible();
    await page.addScriptTag({ content: axeSource });
    const violations = await status.evaluate(async element => {
      const axe = (window as Window & { axe?: typeof import('axe-core') }).axe;
      if (!axe) throw new Error('axe-core did not load');
      const result = await axe.run(element, { runOnly: ['color-contrast'] });
      return result.violations.map(violation => violation.id);
    });
    expect(violations).toEqual([]);
    await expect(status).toHaveText('Fiscal Health: Risk not assessed');
  });

  test('Home county audit finding count has readable contrast', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 820 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await waitForAppReady(page);
    const map = page.locator('#home-map');
    await map.locator('path.rsm-geography').first().click();
    await expect(map).toContainText('Synthetic browser finding');

    const header = map.getByText('OAG Audit Findings', { exact: true }).locator('../..');
    const count = header.getByText(/^\d+$/);
    await expect(count).toBeVisible();
    await count.scrollIntoViewIfNeeded();
    const contrast = await count.evaluate(element => {
      // The badge uses opaque foreground and background tokens.
      const luminance = (color: string) => {
        const rgb = color.match(/[\d.]+/g)!.slice(0, 3).map(Number);
        const linear = rgb.map(value => {
          const channel = value / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
      };
      const { color, backgroundColor } = getComputedStyle(element);
      const [dark, light] = [luminance(color), luminance(backgroundColor)].sort((a, b) => a - b);
      return (light + 0.05) / (dark + 0.05);
    });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
  });
});
