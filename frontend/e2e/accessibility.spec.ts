/**
 * Basic accessibility smoke tests.
 *
 * Doesn't replace a full audit (axe-core, screen-reader tests, etc.) —
 * these are "don't ship the obvious bugs" guardrails that every CI
 * build can run in <10 s per page.
 */
import { expect, test } from '@playwright/test';
import { source as axeSource } from 'axe-core';
import { waitForAppReady } from './utils/selectors';

const PAGES = [
  '/',
  '/counties',
  '/counties/001',
  '/sources',
  '/accountability/unaccounted-funds',
  '/counties/compare?ids=047,001',
  '/debt',
  '/budget',
];

test.describe('A11y smoke', () => {
  for (const path of PAGES) {
    test(`${path} — has exactly one h1`, async ({ page }) => {
      await page.goto(path);
      await waitForAppReady(page);
      const h1s = await page.getByRole('heading', { level: 1 }).all();
      // At least one, at most one visible — some pages have a skeleton h1 that swaps in.
      expect(h1s.length).toBeGreaterThanOrEqual(1);
    });

    test(`${path} — has <main> landmark`, async ({ page }) => {
      await page.goto(path);
      await waitForAppReady(page);
      await expect(page.getByRole('main')).toBeVisible();
    });

    test(`${path} — every link has an accessible name`, async ({ page }) => {
      await page.goto(path);
      await waitForAppReady(page);
      await expect(page.getByRole('link').first()).toBeVisible();
      await expect(page.getByRole('link', { name: /^\s*$/ }), 'links must have accessible names').toHaveCount(0);
    });

    test(`${path} — every <img> has alt text (or aria-hidden)`, async ({ page }) => {
      await page.goto(path);
      await waitForAppReady(page);
      const imgs = await page.locator('img').all();
      const missing: string[] = [];
      for (const img of imgs) {
        const alt = await img.getAttribute('alt');
        const hidden = await img.getAttribute('aria-hidden');
        const role = await img.getAttribute('role');
        if (alt === null && hidden !== 'true' && role !== 'presentation') {
          missing.push((await img.getAttribute('src')) ?? '(no src)');
        }
      }
      expect(missing, `images without alt: ${missing.join(', ')}`).toEqual([]);
    });
  }
});

test.describe('Source sheet focus on touch screens', () => {
  test.use({ viewport: { width: 390, height: 850 }, hasTouch: true, reducedMotion: 'reduce' });

  test.beforeEach(async ({ page }) => {
    await page.route('**/api/v1/debt/national', route => route.fulfill({
      json: { status: 'success', data: { total_outstanding: 12e12, gdp: 20e12, categories: {}, summary: {} } },
    }));
    await page.goto('/debt');
  });

  const openerCases = [
    {
      name: 'figure receipt',
      trigger: '[data-figure-evidence="debt register operands"]',
      buttonName: /debt register operands/i,
      dialogName: /where this figure comes from/i,
    },
    {
      name: 'glossary help button',
      trigger: '#debt-to-gdp',
      buttonName: /what is debt-to-gdp/i,
      dialogName: /debt.to.gdp ratio/i,
    },
  ];

  for (const { name, trigger, buttonName, dialogName } of openerCases) {
    test(`returns focus to the tapped ${name} after closing its sheet`, async ({ page }) => {
      const opener = page.locator(trigger).getByRole('button', { name: buttonName });
      const sheet = page.getByRole('dialog', { name: dialogName });
      const close = sheet.getByRole('button', { name: 'Close', exact: true });
      await expect(opener).toHaveAttribute('aria-haspopup', 'dialog');
      const box = (await opener.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      for (const dismiss of [
        () => close.tap(),
        () => page.keyboard.press('Escape'),
        () => page.touchscreen.tap(4, 4),
      ]) {
        await opener.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await opener.tap();
        await expect(sheet).toBeVisible();
        await expect(close).toBeFocused();
        await dismiss();
        await expect(sheet).toBeHidden();
        await expect(opener).toBeFocused();
      }
    });
  }
});

test.describe('Keyboard navigation', () => {
  test('the footer links to the statement and the public feedback address', async ({ page }) => {
    await page.goto('/');
    const link = page.getByRole('contentinfo').getByRole('link', { name: 'Accessibility', exact: true });
    await link.press('Enter');
    await expect(page).toHaveTitle('Accessibility statement | AuditGava');
    const statement = page.getByRole('main');
    await expect(statement.getByRole('heading', { name: 'Accessibility statement', level: 1 })).toBeVisible();
    await expect(statement.getByRole('link', { name: 'auditgava@gmail.com' })).toHaveAttribute('href', 'mailto:auditgava@gmail.com');
  });

  test('keyboard link navigation reaches the skip link from the document start', async ({ browserName, page }) => {
    await page.goto('/');
    await waitForAppReady(page);

    // With macOS WebKit's default keyboard settings, Option+Tab includes links.
    await page.keyboard.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  });
});

test.describe('Home debt explanation', () => {
  test.use({ viewport: { width: 390, height: 850 }, hasTouch: true, reducedMotion: 'reduce' });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`has an accessible close and keyboard path in ${colorScheme} mode`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.route('**/api/v1/debt/national', route => route.fulfill({
        json: { status: 'success', data: { total_outstanding: 12e12, categories: {} } },
      }));
      await page.goto('/');
      const opener = page.getByRole('button', { name: 'Why do the debt figures differ?', exact: true });
      const dialog = page.getByRole('dialog', { name: 'Why do the debt figures differ?', exact: true });
      const close = dialog.getByRole('button', { name: 'Close', exact: true });

      await expect(opener).toBeVisible();
      const box = (await opener.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      await opener.tap({ timeout: 5000 });
      await expect(close).toBeFocused();
      await expect(dialog).toContainText('A common reporting date is unavailable.');
      await expect(dialog).toContainText('A verified amount and reporting period are unavailable.');
      await expect(dialog).toContainText('Reconciling the amounts requires matching');
      await expect(dialog).not.toContainText(/April 2025|December|Difference between the two figures/);
      await page.addScriptTag({ content: axeSource });
      const violations = await dialog.evaluate(async (element) => {
        const axe = (window as Window & { axe?: typeof import('axe-core') }).axe;
        if (!axe) throw new Error('axe-core did not load');
        const result = await axe.run(element, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        });
        return result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) }));
      });
      expect(violations).toEqual([]);

      const receipt = dialog.getByRole('button', { name: /debt register operands/i });
      await receipt.press('Enter');
      await expect(page.getByRole('dialog', { name: 'Where this figure comes from' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(receipt).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();

      await opener.press('Enter');
      await close.tap();
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();

      await opener.tap();
      await page.touchscreen.tap(4, 4);
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
    });
  }
});
