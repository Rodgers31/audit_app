/**
 * Static pages — /about, /privacy, /terms.
 *
 * Low-risk pages but still need to render + have the correct footer
 * links. Cheap coverage that catches regressions in `layout.tsx`.
 */
import { expect, test } from '@playwright/test';
import { waitForAppReady } from './utils/selectors';
import { SHELL_MESSAGES } from '../lib/i18n/messages/shell';

const STATIC: { path: string; pattern: RegExp }[] = [
  { path: '/about', pattern: /About/i },
  { path: '/privacy', pattern: /Privacy/i },
  { path: '/terms', pattern: /Terms/i },
];

test.describe('Static pages', () => {
  for (const { path, pattern } of STATIC) {
    test(`${path} — renders with a page heading matching ${pattern}`, async ({ page }) => {
      await page.goto(path);
      await waitForAppReady(page);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(pattern, { timeout: 15_000 });
    });
  }
});

test('the compact footer preserves support, corrections and social links at public widths', async ({ page }, testInfo) => {
  const supportTitle = SHELL_MESSAGES['shell.footer_support_title'].en;
  const supportMessage = SHELL_MESSAGES['shell.footer_support_message'].en;
  const accounts = [
    ['Facebook', 'https://www.facebook.com/AuditGava'],
    ['Instagram', 'https://www.instagram.com/auditgava/'],
    ['Threads', 'https://www.threads.com/@auditgava'],
    ['TikTok', 'https://www.tiktok.com/@auditgava'],
    ['X', 'https://x.com/AuditGava'],
  ] as const;
  const widths = [360, 390, 768, 1024, 1280, 1440];
  const cases = [];
  await page.goto('/about');
  await waitForAppReady(page);
  await page.evaluate(() => document.fonts.ready);

  const footer = page.getByRole('contentinfo');
  const support = footer.getByRole('region', { name: supportTitle });
  const donate = support.getByRole('link', { name: 'Buy me a coffee' });
  const corrections = footer.getByRole('link', { name: /auditgava@gmail\.com/ });
  const social = footer.getByRole('navigation', { name: 'AuditGava social media' });
  const navigation = footer.getByRole('navigation', { name: SHELL_MESSAGES['shell.footer'].en, exact: true });
  const reuseTerms = navigation.getByRole('link', { name: SHELL_MESSAGES['shell.footer_content_licence'].en, exact: true });
  await expect(reuseTerms).toHaveAttribute('href', '/terms#intellectual-property');
  await expect(donate).toHaveAttribute('href', 'https://buymeacoffee.com/auditgava');
  await expect(corrections).toHaveAttribute('href', 'mailto:auditgava@gmail.com');
  const socialLinks = await Promise.all(accounts.map(async ([name, url]) => {
    const link = social.getByRole('link', { name: `AuditGava on ${name} (opens in a new tab)`, exact: true });
    await expect(link).toHaveAttribute('href', url);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link.locator('svg path')).toHaveCount(1);
    return link;
  }));

  const bounds = async () => await footer.evaluate(node => ({
    height: node.getBoundingClientRect().height,
    documentFits: document.documentElement.scrollWidth === innerWidth,
    footerFits: node.scrollWidth === node.clientWidth,
  }));
  const allTargets = [donate, corrections, ...socialLinks, ...await navigation.getByRole('link').all()];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 820 });
    const normal = await bounds();
    const targets = await Promise.all(allTargets.map(control => control.boundingBox()));
    expect(targets.every(box => box && box.height >= 44 && box.width >= 44)).toBe(true);
    expect((await Promise.all(socialLinks.map(control => control.boundingBox())))
      .map(box => box?.y).every((y, _, values) => y === values[0])).toBe(true);
    expect(normal).toMatchObject({ documentFits: true, footerFits: true });

    if (width < 701) {
      expect(normal.height).toBeLessThanOrEqual(550);
      const details = support.locator('details');
      const disclosure = details.locator('summary');
      const copy = details.getByText(supportMessage, { exact: true });
      await expect(copy).toBeHidden();
      expect((await disclosure.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await disclosure.press('Enter');
      await expect(copy).toBeVisible();
      await expect(donate).toBeVisible();
      await disclosure.press('Enter');
      await expect(copy).toBeHidden();
      await expect(disclosure).toBeFocused();
    } else {
      await expect(support.getByRole('heading', { name: supportTitle })).toBeVisible();
      await expect(support.getByText(supportMessage, { exact: true }).filter({ visible: true })).toBeVisible();
      await expect(support.locator('summary')).toBeHidden();
    }

    const originalSize = await donate.evaluate(node => parseFloat(getComputedStyle(node).fontSize));
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    const enlarged = await bounds();
    expect(enlarged).toMatchObject({ documentFits: true, footerFits: true });
    expect(await donate.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(originalSize * 2);
    await expect(donate).toBeVisible();
    if (width < 701) {
      const details = support.locator('details');
      const disclosure = details.locator('summary');
      await disclosure.press('Enter');
      await expect(details.getByText(supportMessage, { exact: true })).toBeVisible();
      expect(await bounds()).toMatchObject({ documentFits: true, footerFits: true });
      await expect(donate).toBeVisible();
      await disclosure.press('Enter');
    }
    cases.push({ width, normal, enlarged, targets });
    await page.evaluate(() => { document.documentElement.style.removeProperty('font-size'); });
  }
  await testInfo.attach('footer-widths.json', { contentType: 'application/json', body: JSON.stringify(cases, null, 2) });

  await reuseTerms.press('Enter');
  await expect(page).toHaveURL(/\/terms#intellectual-property$/);
  await expect(page.locator('main #intellectual-property')).toBeVisible();
});
