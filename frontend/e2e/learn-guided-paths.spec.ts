import { expect, test } from '@playwright/test';
import { source as axeSource } from 'axe-core';

const GUIDES = [
  { path: '/learn/budget-guide', card: 'Follow this year’s budget', steps: ['spending', 'revenue', 'financing', 'counties', 'audit'] },
  { path: '/learn/county-money-guide', card: 'How your county gets its money', steps: ['national-share', 'county-allocation', 'own-revenue', 'spending'] },
  { path: '/learn/auditor-general-guide', card: 'What the auditor does', steps: ['office', 'reporting', 'opinion', 'action'] },
] as const;

for (const { path, card, steps } of GUIDES) {
  test(`${card}: every step has its picture and its source, and old step links land on it`, async ({ page }) => {
    await page.goto('/learn');
    await page.getByRole('link', { name: new RegExp(`^Start ?: ${card}$`) }).click();
    await expect(page).toHaveURL(path);
    for (const step of steps) {
      const box = page.locator(`#${step}`);
      await expect(box.getByRole('heading', { level: 2 })).toBeVisible();
      await expect(box.locator('a[href*="#page="], a[href*="cob.go.ke"], a[href*="oagkenya"], a[href*="parliament.go.ke"]').first()).toBeVisible();
    }
    await page.goto(`${path}?step=${steps[steps.length - 1]}`);
    await expect(page.locator(`#${steps[steps.length - 1]}`).getByRole('heading', { level: 2 })).toBeInViewport();
  });
}

test('Who does what: a problem shows the office, the law and who to ask next', async ({ page }) => {
  await page.goto('/learn/government');
  await page.getByRole('button', { name: 'My passport is late' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'This is the national government’s job' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'An envelope addressed to Department of Immigration' }).filter({ visible: true })).toHaveCount(1);
  await page.getByRole('link', { name: 'Read Article 159' }).click();
  await expect(page.getByRole('heading', { level: 2, name: /^159\./ })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/learn/government');
  await expect(page.getByRole('button', { name: 'My passport is late' })).toBeHidden();
  await page.getByRole('button', { name: 'Show 6 more' }).click();
  await expect(page.getByRole('button', { name: 'My passport is late' })).toBeVisible();
});

for (const path of ['/learn', '/learn?article=229', '/learn/glossary', '/learn/quiz', '/learn/government', ...GUIDES.map(guide => guide.path)]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`${path} in ${colorScheme}: fits 320, 390 and 1280, and passes axe`, async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'One browser is enough for contrast and width.');
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      for (const width of [1280, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await page.addScriptTag({ content: axeSource });
        const problems = await page.getByRole('main').evaluate(async main => {
          const { axe } = window as Window & { axe?: typeof import('axe-core') };
          if (!axe) throw new Error('axe-core did not load');
          const { violations } = await axe.run(main, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
          return violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`);
        });
        expect(problems).toEqual([]);
      }
    });
  }
}
