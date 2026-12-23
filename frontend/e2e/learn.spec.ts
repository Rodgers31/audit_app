import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const book = (page: Page) => page.getByRole('region', { name: 'The Constitution of Kenya', exact: true });
const title = (page: Page, name: string | RegExp) => book(page).getByRole('heading', { level: 2, name });
const PDF = 'https://parliament.go.ke/sites/default/files/2025-04/The_Constitution_of_Kenya_2010.pdf';

async function fits(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
}

test('Learn opens with the Constitution, and keeps its headings in every language', async ({ page }) => {
  await page.goto('/learn');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your rights and your money');
  await expect(book(page).getByRole('link', { name: /^Chapter \d+ \D/ })).toHaveCount(18);
  for (const name of ['The Constitution of Kenya', 'Three short guides', 'More to learn', 'Questions people ask']) {
    await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeVisible();
  }
  await page.locator('header summary').filter({ hasText: /^Language$/ }).click();
  await page.locator('header').getByRole('radio', { name: 'Kiswahili', exact: true }).check();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Haki zako na pesa zako');
});

test('old addresses keep working', async ({ page }) => {
  await page.goto('/learn/videos');
  await expect(page).toHaveURL(/\/learn$/);
  await page.goto('/learn#auditor-general-path');
  await expect(page.locator('#auditor-general-path')).toBeInViewport();
  await page.goto('/learn?article=35');
  await expect(title(page, '35. Access to information')).toBeVisible();
});

test('a keyboard alone opens a chapter, follows a mention, comes back and turns the page', async ({ page }) => {
  await page.goto('/learn');
  await book(page).getByRole('link', { name: /^Chapter 12 / }).press('Enter');
  await expect(title(page, '201. Principles of public finance')).toBeFocused();
  await expect(book(page).getByRole('button', { name: 'Official text' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(title(page, /^202\./)).toBeFocused();

  await page.goto('/learn?article=229');
  const reader = book(page).getByRole('article');
  await reader.getByRole('link', { name: 'Article 251', exact: true }).press('Enter');
  await expect(title(page, /^251\./)).toBeFocused();
  await expect(page).toHaveURL(/article=251/);
  await book(page).getByRole('button', { name: 'Back to Article 229', exact: true }).press('Enter');
  await expect(title(page, '229. Auditor-General')).toBeFocused();
  await page.goBack();
  await expect(title(page, /^251\./)).toBeVisible();
});

test('plain words are one tap away, and the next visit starts with the official text again', async ({ page }) => {
  await page.goto('/learn?article=209');
  await expect(title(page, /^209\./)).toBeVisible();
  await expect(book(page).getByRole('link', { name: /^Constitution/ })).toHaveAttribute('href', `${PDF}#page=124`);
  await book(page).getByRole('button', { name: 'In plain words' }).click();
  await expect(book(page).getByText('Only the national government can impose income tax', { exact: false })).toBeVisible();
  await page.reload();
  await expect(book(page).getByRole('button', { name: 'Official text' })).toHaveAttribute('aria-pressed', 'true');
});

test('search opens an article, and Kiswahili readers get their page of the translation', async ({ page }) => {
  await page.goto('/learn');
  await book(page).getByRole('searchbox').fill('petition');
  await expect(title(page, /articles mention “petition”/)).toBeVisible();
  await book(page).getByRole('link', { name: /^119/ }).click();
  await expect(title(page, /^119\. Right to/)).toBeFocused();
  await page.goto('/learn?article=201');
  await expect(book(page).getByRole('link', { name: 'Read it in Kiswahili (PDF)' }))
    .toHaveAttribute('href', 'https://uraia.or.ke/wp-content/uploads/2026/09/Katiba-ya-Kenya.pdf#page=165');
});

test('a dotted word explains itself and gives the focus back', async ({ page }) => {
  await page.goto('/learn?article=214');
  const term = book(page).getByRole('button', { name: 'public debt', exact: true }).first();
  await term.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'National Debt' });
  await expect(sheet.getByRole('link', { name: 'See words made simple' })).toHaveAttribute('href', '/learn/glossary#term-debt');
  await page.keyboard.press('Escape');
  await expect(term).toBeFocused();
});

test('saved articles stay on this browser, and a refused save says so', async ({ page }) => {
  await page.goto('/learn?article=229');
  await book(page).getByRole('button', { name: 'Save', exact: true }).click();
  await page.goto('/learn?article=6');
  await book(page).getByText('Your saved articles').click();
  await book(page).locator('details').getByRole('link', { name: /Auditor-General/ }).press('Enter');
  await expect(title(page, '229. Auditor-General')).toBeFocused();
  await book(page).getByRole('button', { name: 'Saved', exact: true }).click();
  await expect(book(page).getByText('Your saved articles')).toHaveCount(0);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); }; });
  await book(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(book(page).getByText('This browser could not save the article.')).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('six chapters first, articles drop down, and nothing slides sideways', async ({ page }) => {
    await page.goto('/learn');
    await fits(page, 390);
    await expect(book(page).getByRole('button', { name: /^Chapter \d+ \D/ })).toHaveCount(6);
    await book(page).getByRole('button', { name: 'Show all 18 chapters' }).tap();
    await book(page).getByRole('button', { name: /^Chapter 12 / }).tap();
    await book(page).getByRole('link', { name: /^229/ }).tap();
    await expect(title(page, '229. Auditor-General')).toBeVisible();
    await fits(page, 390);
    await book(page).getByRole('button', { name: 'Chapter 12', exact: true }).tap();
    await expect(book(page).getByRole('button', { name: /^Chapter 12 / })).toBeFocused();
  });
});

test('the questions answer first, then point at the article', async ({ page }) => {
  await page.goto('/learn');
  await page.getByText('Can I ask to see public records?').click();
  await expect(page.getByText('Yes. Every citizen can.')).toBeVisible();
  await page.getByRole('link', { name: 'Read Article 35', exact: true }).click();
  await expect(title(page, '35. Access to information')).toBeFocused();
});

test('Words made simple finds a word by its official name, and old links land on their word', async ({ page }) => {
  await page.goto('/learn/glossary#term-debt');
  await expect(page.getByText('Still owed', { exact: true })).toBeInViewport();
  await page.getByRole('searchbox', { name: 'Find a word' }).fill('adverse');
  await expect(page.getByRole('term')).toHaveText(['Accounts are wrong']);
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await fits(page, width);
  }
});

test('today’s questions play by keyboard, keep the score and share it as a picture', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined }); });
  await page.goto('/learn/quiz');
  const answers = page.getByRole('group', { name: 'Answers' }).getByRole('button');
  for (let number = 1; number <= 4; number++) {
    await expect(page.getByText(`Question ${number} of 4`)).toBeVisible();
    await answers.first().press('Enter');
    await expect(page.getByRole('status').getByRole('link').first()).toBeVisible();
    await page.getByRole('button', { name: number === 4 ? 'See your score' : 'Next question' }).press('Enter');
  }
  const score = page.getByRole('heading', { name: /^You got [0-4] of 4 right\.$/ });
  await expect(score).toBeFocused();
  const said = await score.textContent();
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Share your score' }).press('Enter');
  const png = await readFile(await (await waiting).path());
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  await page.reload();
  await expect(score).toHaveText(said!);
  // The shared browser fixture supplies qualified fiscal figures, so Public money has one more.
  await expect(page.getByRole('listitem').filter({ hasText: 'Public money' })).toContainText('11 questions');
});

test('Why this matters opens with what a reader can do', async ({ page }) => {
  await page.goto('/learn/why-it-matters');
  const actions = page.getByRole('region', { name: 'What you can do' });
  await expect(actions.getByRole('link')).toHaveCount(4);
  await expect(actions.getByRole('link', { name: /Article 201/ })).toHaveAttribute('href', '/learn?article=201#constitution-book');
  await expect(page.getByText(/figures are unavailable here/)).toHaveCount(0);
});

for (const lang of ['en', 'sw']) {
  test(`the words stamped on the notes in Who does what are never under 13px (${lang})`, async ({ page }) => {
    await page.addInitScript(value => localStorage.setItem('auditgava-lang', value), lang);
    await page.goto('/learn/government');
    const steps = page.getByRole('region', { name: lang === 'en' ? 'How 100 shillings get from plan to spending' : 'Jinsi shilingi 100' });
    await expect(steps.getByText(lang === 'en' ? 'APPROVED' : 'IMEIDHINISHWA')).toBeVisible();
    for (const width of [320, 390, 700, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const small = await steps.locator('svg text').evaluateAll(words => words.filter(word => word.getClientRects().length > 0).flatMap(word => {
        const matrix = (word as SVGTextElement).getScreenCTM()!;
        const size = parseFloat(getComputedStyle(word).fontSize) * Math.hypot(matrix.a, matrix.b);
        const box = word.parentElement!.querySelector('rect')!.getBBox();
        const { width: long } = (word as SVGTextElement).getBBox();
        return size < 13 || long > box.width ? [{ word: word.textContent, size: Math.round(size * 10) / 10, long, room: box.width }] : [];
      }));
      expect(small, `at ${width}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `sideways at ${width}`).toBeLessThanOrEqual(0);
    }
  });
}

test('the skip link moves the focus to the page', async ({ page, browserName }) => {
  await page.goto('/learn');
  await page.keyboard.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
});
