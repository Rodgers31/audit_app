import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

test('Why this matters shows three service sections and four real actions across public widths', async ({ page, browserName }) => {
  await page.setViewportSize({ width: 360, height: 900 });
  await page.goto('/learn/why-it-matters');
  await expect(page.getByRole('heading', { name: 'Why this matters', exact: true })).toHaveCount(1);
  for (const name of ['Health', 'Education', 'Roads']) {
    await expect(page.getByRole('region', { name, exact: true })).toContainText('Comparable county budget and spending figures are unavailable here.');
  }
  const actions = page.getByRole('region', { name: 'What you can do' });
  await expect(actions.getByRole('link')).toHaveCount(4);
  await expect(actions.getByRole('link', { name: /Article 201/ })).toHaveAttribute('href', '/learn?article=201#constitution-book');
  await expect(actions.getByRole('link', { name: /Email AuditGava/ })).toHaveAttribute('href', /^mailto:/);
  if (browserName === 'chromium') {
    for (const width of [360, 390, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      for (const link of await actions.getByRole('link').all()) {
        expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      }
    }
  }
});

async function glossary(page: Page) {
  await page.goto('/learn/glossary');
  await expect(page.getByRole('searchbox', { name: 'Search glossary' })).toBeVisible();
}

async function mockArticle175WithoutSummary(page: Page) {
  await page.route('**/data/constitution/chapter-11.json', async (route) => {
    const response = await route.fetch();
    const chapter = await response.json();
    const article = chapter.articles.find((item: { number: number }) => item.number === 175);
    delete article.summary;
    delete article.summarySourcePage;
    await route.fulfill({ response, json: chapter });
  });
}

test('a glossary reference opens its exact Constitution article', async ({ page }) => {
  await glossary(page);
  await page.getByRole('searchbox', { name: 'Search glossary' }).fill('National Debt');
  await page.getByRole('button', { name: 'National Debt', exact: true }).click();
  const article = page.getByRole('link', { name: 'Article 214 — Public debt' });
  await expect(article).toHaveAttribute('href', '/learn?article=214');
  await article.press('Enter');
  await expect(page.getByRole('region', { name: 'Constitution of Kenya reader' })
    .getByRole('heading', { name: 'Public debt', exact: true })).toBeVisible();
});

test('a Constitution glossary phrase opens the shared definition and restores focus', async ({ page }) => {
  await page.goto('/learn?article=214');
  const reader = page.getByRole('region', { name: 'Constitution of Kenya reader' });
  await reader.getByText('Official text', { exact: true }).click();
  const term = reader.getByRole('button', { name: 'public debt', exact: true });
  await term.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'National Debt' });
  await expect(sheet.getByText('Money the state has borrowed and must pay back with interest.')).toBeVisible();
  await expect(sheet.getByRole('link', { name: 'Open the glossary' })).toHaveAttribute('href', '/learn/glossary#term-debt');
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(term).toBeFocused();
});

test('the selected article links to its page in Uraia Trust’s Kiswahili translation', async ({ page, browserName }) => {
  await page.goto('/learn?article=201#constitution-book');
  const translation = page.getByRole('link', { name: 'Article 201 in Kiswahili · Uraia Trust translation (PDF)' });
  const source = 'https://uraia.or.ke/wp-content/uploads/2026/09/Katiba-ya-Kenya.pdf';
  await expect(translation).toHaveAttribute('href', source + '#page=165');
  await expect(translation).toHaveAttribute('hreflang', 'sw');
  await translation.focus();
  await expect(translation).toBeFocused();
  if (browserName === 'chromium') {
    for (const width of [360, 390, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const box = await translation.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
  }
  await page.locator('header summary').filter({ hasText: /^Language$/ }).click();
  await page.locator('header').getByRole('radio', { name: 'Kiswahili', exact: true }).check();
  const sw = page.getByRole('link', { name: 'Kifungu cha 201 kwa Kiswahili · Tafsiri ya Uraia Trust (PDF)' });
  await expect(sw).toHaveAttribute('href', source + '#page=165');
  await expect(page).toHaveURL(/article=201/);
  await page.goto('/learn?article=264#constitution-book');
  const last = page.getByRole('link', { name: /Kifungu cha 264 kwa Kiswahili/ });
  await expect(last).toHaveAttribute('href', source + '#page=224');
  await expect(page.getByRole('heading', { name: /Repeal of previous constitution/i })).toBeVisible();
});

test('Budget links the exact Constitution article and the reader links back', async ({ page }) => {
  await page.goto('/budget');
  const article = page.getByRole('main').getByRole('link', { name: /^Article 201/ });
  await expect(article).toHaveAttribute('href', '/learn?article=201#constitution-book');
  await article.click();
  const reader = page.getByRole('region', { name: 'Constitution of Kenya reader' });
  await expect(reader.getByRole('heading', { name: 'Principles of public finance', exact: true })).toBeVisible();
  await expect(reader.getByRole('link', { name: 'Budget', exact: true })).toHaveAttribute('href', '/budget');
});

test('source-linked county finance summaries point to the correct articles and keep the transcription available', async ({ page }) => {
  const cases = [
    [209, 124, 'Only the national government can impose income tax'],
    [217, 128, 'Every five years, the Senate decides'],
    [218, 129, 'At least two months before the financial year ends'],
    [219, 130, 'without undue delay or deductions'],
  ] as const;
  for (const [number, pdfPage, excerpt] of cases) {
    await page.goto(`/learn?article=${number}`);
    const reader = page.getByRole('region', { name: 'Constitution of Kenya reader' });
    await reader.getByText('Plain English', { exact: true }).click();
    await expect(reader.getByText(excerpt, { exact: false })).toBeVisible();
    const source = reader.getByRole('link', { name: `Read Article ${number} in the Constitution (PDF p. ${pdfPage})` });
    await expect(source).toHaveAttribute('href', `https://parliament.go.ke/sites/default/files/2025-04/The_Constitution_of_Kenya_2010.pdf#page=${pdfPage}`);
    await reader.getByText('Official text', { exact: true }).click();
    await expect(reader.getByRole('link', { name: /Authoritative text from Kenya Law/ })).toBeVisible();
    await expect(source).toHaveCount(0);
  }
  await mockArticle175WithoutSummary(page);
  await page.goto('/learn?article=175');
  await expect(page.getByRole('radio', { name: 'Plain English' })).toBeDisabled();
});

test('the Article 206 summary explains both the receipts exceptions and approvals', async ({ page }) => {
  await page.goto('/learn?article=206');
  const reader = page.getByRole('region', { name: 'Constitution of Kenya reader' });
  await expect(reader.getByRole('heading', { name: 'Consolidated Fund and other public funds' })).toBeVisible();
  await expect(reader.getByText(/direct receipts into a separate public fund/)).toBeVisible();
  await expect(reader.getByText(/Controller of Budget's approval.*Article 222 or 223/)).toBeVisible();
  await expect(reader.getByText(/other national public funds need authority under an Act of Parliament/)).toBeVisible();
  await expect(reader.getByRole('link', { name: 'Read Article 206 in the Constitution (PDF p. 123)' }))
    .toHaveAttribute('href', 'https://parliament.go.ke/sites/default/files/2025-04/The_Constitution_of_Kenya_2010.pdf#page=123');
  await expect(page.getByText('Plain-English explanations of common budget, audit and public finance terms.')).toBeVisible();
});
async function quiz(page: Page) {
  await page.goto('/learn/quiz');
  const finance = page.getByRole('button', { name: /Public finance/i });
  // The shared browser fixture supplies qualified Approved fiscal measures.
  await expect(finance).toContainText('11 questions');
  await finance.click();
  await expect(page.getByRole('progressbar', { name: 'Quiz progress' })).toHaveAttribute('aria-valuetext', '1 of 11');
}

test.describe('Learn Page', () => {
  test('learn page loads successfully', async ({ page }) => {
    await page.goto('/learn');
    await expect(page.getByRole('heading', { name: 'Learning Hub', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /229\s*Auditor-General/ })).toBeVisible();
  });
  test('learn page has search functionality', async ({ page }) => {
    await page.goto('/learn');
    await page.getByRole('searchbox', { name: 'Search civic topics or the Constitution' }).fill('Article 214');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Public debt', exact: true })).toBeVisible();
    await expect(page).toHaveURL(/article=214/);
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Auditor-General', exact: true })).toBeVisible();
    await page.goForward();
    await expect(page.getByRole('heading', { name: 'Public debt', exact: true })).toBeVisible();
  });
  test('Learn search dismisses suggestions with Escape and returns focus to the input', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 840 });
    await page.goto('/learn');
    const hero = page.getByRole('region', { name: /Understand Kenya/ });
    const input = hero.getByRole('searchbox', { name: 'Search civic topics or the Constitution' });
    await input.fill('Article 214');
    const result = hero.getByRole('button', { name: /214.*Public debt/ });
    await expect(result).toBeVisible();
    await result.focus();
    await result.press('Escape');
    await expect(result).toBeHidden();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Article 214');
    expect((await hero.getByRole('button', { name: 'Clear search' }).boundingBox())?.height).toBeGreaterThanOrEqual(44);
    expect((await hero.getByRole('button', { name: 'Article 229', exact: true }).boundingBox())?.height).toBeGreaterThanOrEqual(44);
  });
  test('reader search groups highlighted articles and opens them through browser history', async ({ page }) => {
    await page.goto('/learn?article=229');
    const reader = page.getByRole('region', { name: 'Constitution of Kenya reader' });
    await expect(reader.getByRole('heading', { name: 'Auditor-General', exact: true })).toBeVisible();
    const disclosure = reader.getByRole('button', { name: 'Search the reader' });
    await disclosure.press('Enter');
    const search = reader.getByRole('searchbox', { name: 'Search Constitution articles' });
    await expect(search).toBeFocused();
    await search.fill('devolution services');
    const group = reader.getByRole('region', { name: /Chapter 2 · The Republic/ });
    const result = group.getByRole('link', { name: /Art\. 6 Devolution and access to services/ });
    await expect(result.locator('span[lang=en]').first().locator('mark')).toHaveText(['Devolution', 'services']);
    await expect(result).toHaveAttribute('href', '?article=6');
    await expect(reader.getByRole('region', { name: /Chapter 11 · Devolved Government/ })).toBeVisible();
    await result.press('ArrowRight');
    await expect(page).toHaveURL(/article=229$/);
    await result.press('Enter');
    await expect(page).toHaveURL(/article=6$/);
    await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
    const heading = reader.getByRole('heading', { name: 'Devolution and access to services', exact: true });
    await expect(heading).toBeFocused();
    await expect(heading.locator('mark')).toHaveText(['Devolution', 'services']);
    await page.goBack();
    await expect(reader.getByRole('heading', { name: 'Auditor-General', exact: true })).toBeVisible();
    await page.goForward();
    await expect(heading).toBeVisible();
  });

  test('mobile reader search handles short, empty, and direct article queries', async ({ browser }) => {
    const context = await browser.newContext({ hasTouch: true, viewport: { width: 360, height: 840 } });
    try {
      const page = await context.newPage();
      await page.goto('/learn?article=229');
      const reader = page.getByRole('region', { name: 'Constitution of Kenya reader' });
      await expect(reader.getByRole('heading', { name: 'Auditor-General', exact: true })).toBeVisible();
      const disclosure = reader.getByRole('button', { name: 'Search the reader' });
      await disclosure.tap();
      const search = reader.getByRole('searchbox', { name: 'Search Constitution articles' });
      await search.fill('ab');
      await expect(reader.getByText('Enter at least three characters or an article number.')).toBeVisible();
      await search.fill('999');
      await expect(reader.getByText('No matching articles.')).toBeVisible();
      await search.press('Escape');
      await expect(disclosure).toBeFocused();
      await expect(search).toBeHidden();
      await disclosure.tap();
      await reader.getByRole('button', { name: 'Clear article search' }).tap();
      await expect(search).toBeFocused();
      await expect(search).toHaveValue('');
      await expect(reader.getByText('No matching articles.')).toBeHidden();
      await search.fill('Article 214');
      const result = reader.getByRole('link', { name: /Art\. 214 Public debt/ });
      await expect(result.locator('mark')).toHaveText('214');
      await result.tap();
      await expect(reader.getByRole('heading', { name: 'Public debt', exact: true })).toBeFocused();
      await expect(page).toHaveURL(/article=214$/);
    } finally {
      await context.close();
    }
  });

  test('learn page has interactive sections', async ({ page }) => {
    await page.goto('/learn');
    for (const path of ['/learn/glossary', '/learn/quiz', '/learn/government', '/learn/why-it-matters']) {
      await expect(page.locator(`main a[href="${path}"]`)).toBeVisible();
    }
  });
  test('article links, browser history and the reading preference work together', async ({ page }) => {
    await page.goto('/learn?article=229');
    const reader = page.getByRole('region', { name: 'Constitution of Kenya reader' });
    await expect(reader.getByRole('heading', { name: 'Auditor-General', exact: true })).toBeVisible();
    const plain = reader.getByRole('radio', { name: 'Plain English' });
    const official = reader.getByRole('radio', { name: 'Official text' });
    await expect(plain).toBeChecked();
    await expect(reader.getByRole('progressbar')).toHaveAccessibleName('2 articles left in Chapter 12');
    await expect(reader.getByRole('link', { name: 'Audit findings', exact: true })).toHaveAttribute('href', '/audits');
    await plain.focus();
    await page.keyboard.press('ArrowRight');
    await expect(official).toBeChecked();
    await expect(reader.getByRole('link', { name: /Authoritative text from Kenya Law/ })).toBeVisible();
    await expect(page).toHaveURL(/article=229/);
    await reader.getByRole('button', { name: 'Article 251', exact: true }).click();
    await expect(page).toHaveURL(/article=251/);
    await reader.getByRole('button', { name: 'Back to Article 229', exact: true }).click();
    await expect(reader.getByRole('heading', { name: 'Auditor-General', exact: true })).toBeVisible();
    await reader.getByRole('button', { name: 'Art. 230', exact: true }).click();
    await expect(page).toHaveURL(/article=230/);
    await expect(reader.getByRole('heading', { name: 'Salaries and Remuneration Commission' })).toBeVisible();
    await page.goBack();
    await expect(reader.getByRole('heading', { name: 'Auditor-General', exact: true })).toBeVisible();
    await page.goForward();
    await expect(reader.getByRole('heading', { name: 'Salaries and Remuneration Commission' })).toBeVisible();
    await page.reload();
    await expect(official).toBeChecked();
  });

  test('reviewed borrowing and county participation notes link to the Parliament PDF', async ({ page }) => {
    const reader = page.getByRole('region', { name: 'Constitution of Kenya reader' });
    const parliament = 'https://parliament.go.ke/sites/default/files/2025-04/The_Constitution_of_Kenya_2010.pdf';
    await page.goto('/learn?article=212');
    await expect(reader.getByRole('radio', { name: 'Plain English' })).toBeChecked();
    await expect(reader.getByText(/both a national government guarantee and approval/)).toBeVisible();
    await expect(reader.getByRole('link', { name: 'Read Article 212 in the Constitution (PDF p. 126)' }))
      .toHaveAttribute('href', `${parliament}#page=126`);

    await reader.getByRole('radio', { name: 'Plain English' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(reader.getByRole('radio', { name: 'Official text' })).toBeChecked();
    await expect(reader.getByText(/^A county government may borrow only/)).toBeVisible();
    await expect(reader.getByRole('link', { name: /Read Article 212 in the Constitution/ })).toHaveCount(0);

    await page.goto('/learn?article=196');
    await reader.getByRole('radio', { name: 'Official text' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(reader.getByText(/only in exceptional circumstances/)).toBeVisible();
    await expect(reader.getByRole('link', { name: 'Read Article 196 in the Constitution (PDF p. 119)' }))
      .toHaveAttribute('href', `${parliament}#page=119`);
  });

  test('saved Constitution articles persist locally and reopen across chapters', async ({ context, page }) => {
    const secondTab = await context.newPage();
    const reader = page.getByRole('region', { name: 'Constitution of Kenya reader' });
    const save = reader.getByRole('button', { name: 'Save', exact: true });
    const list = reader.locator('details').filter({ hasText: 'Your saved articles' });
    await page.goto('/learn?article=229');
    await expect(save).toHaveAttribute('aria-pressed', 'false');
    await secondTab.goto('/learn?article=229');
    const secondSave = secondTab.getByRole('button', { name: 'Save', exact: true });
    await expect(secondSave).toHaveAttribute('aria-pressed', 'false');
    await save.click();
    await expect(save).toHaveAttribute('aria-pressed', 'true');
    await expect(secondSave).toHaveAttribute('aria-pressed', 'true');

    await page.goto('/learn?article=6');
    await expect(save).toHaveAttribute('aria-pressed', 'false');
    await list.locator('summary').click();
    await expect(list).toHaveAttribute('open', '');
    const article = list.getByRole('link', { name: /Art\. 229.*Auditor-General/ });
    await expect(article).toHaveCount(1);
    await article.press('Enter');
    await expect(page).toHaveURL(/article=229$/);
    await expect(reader.getByRole('heading', { name: 'Auditor-General', exact: true })).toBeFocused();
    await page.reload();
    await expect(save).toHaveAttribute('aria-pressed', 'true');
    await save.click();
    await expect(save).toHaveAttribute('aria-pressed', 'false');
    await expect(secondSave).toHaveAttribute('aria-pressed', 'false');
    await expect(list).toHaveCount(0);

  });

  test('a refused browser save reports failure without showing a saved article', async ({ page }) => {
    await page.addInitScript(() => {
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === 'auditgava-constitution-saved-articles') throw new DOMException('Storage is full', 'QuotaExceededError');
        setItem.call(this, key, value);
      };
    });
    await page.goto('/learn?article=229');
    const reader = page.getByRole('region', { name: 'Constitution of Kenya reader' });
    const save = reader.getByRole('button', { name: 'Save', exact: true });
    await save.click();
    await expect(save).toHaveAttribute('aria-pressed', 'false');
    await expect(reader.getByText('This browser could not update your saved articles.')).toBeVisible();
    await expect(reader.getByText('Your saved articles', { exact: true })).toHaveCount(0);
  });

  test('article text size changes the prose and restores focus when dismissed', async ({ page }) => {
    await page.goto('/learn?article=229');
    const reader = page.getByRole('region', { name: 'Constitution of Kenya reader' });
    const size = reader.getByRole('button', { name: 'Text size', exact: true });
    const prose = reader.locator('article > p[lang="en"]');
    await expect(prose).toHaveCSS('font-size', '15px');
    await size.click();
    const options = page.getByRole('dialog', { name: 'Text size' });
    await expect(options.getByRole('radio', { name: 'Default' })).toBeChecked();
    await options.getByRole('radio', { name: 'Larger' }).check();
    await page.keyboard.press('Escape');
    await expect(options).toHaveCount(0);
    await expect(size).toBeFocused();
    await expect(prose).toHaveCSS('font-size', '20px');
  });

  test('mobile reader controls have names and the chapter drawer restores focus', async ({ browser }) => {
    const context = await browser.newContext({ hasTouch: true, viewport: { width: 360, height: 840 } });
    try {
      const page = await context.newPage();
      await page.goto('/learn?article=229');
      await expect(page.getByRole('button', { name: 'Search', exact: true })).toBeVisible();
      const reader = page.getByRole('region', { name: 'Constitution of Kenya reader' });
      const chapters = reader.getByRole('button', { name: 'Chapters', exact: true });
      const drawer = reader.getByRole('navigation', { name: 'Chapters' });
      await chapters.focus();
      await page.keyboard.press('Enter');
      await expect(drawer).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
      await expect(chapters).toBeFocused();
      await chapters.tap();
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: /229\s*Auditor-General/ }).focus();
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
      await expect(chapters).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
      await mockArticle175WithoutSummary(page);
      await page.goto('/learn?article=175');
      await expect(reader.getByRole('radio', { name: 'Official text' })).toBeChecked();
      await expect(reader.getByRole('radio', { name: 'Plain English' })).toBeDisabled();
      await expect(reader.getByText('A plain-English summary is unavailable for this article.')).toBeVisible();
    } finally {
      await context.close();
    }
  });
});

test.describe('Interactive Glossary', () => {
  test('glossary terms are visible', async ({ page }) => {
    await glossary(page);
    await expect(page.getByText('30 terms across 6 themes', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^National Debt/ })).toBeVisible();
  });
  test('glossary term cards are clickable', async ({ page }) => {
    await glossary(page);
    await page.getByRole('button', { name: /^National Debt/ }).click();
    await expect(page.getByText('In plain life', { exact: true }).first()).toBeVisible();
    await page.getByRole('link', { name: /Article 214.*Public debt/i }).click();
    await expect(page).toHaveURL(/\/learn\?article=214/);
    await expect(page.getByRole('heading', { name: 'Public debt', exact: true })).toBeVisible();
  });
  test('glossary category filter works', async ({ page }) => {
    await glossary(page);
    await page.getByRole('combobox', { name: 'Category' }).selectOption('accountability');
    await expect(page.getByRole('button', { name: /^Government Audit/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^National Debt/ })).toHaveCount(0);
    await expect(page.getByText('5 terms', { exact: true })).toBeVisible();
  });
  test('glossary search filters terms', async ({ page }) => {
    await glossary(page);
    await page.getByRole('searchbox', { name: 'Search glossary' }).fill('no-such-synthetic-term');
    await expect(page.getByRole('heading', { name: 'No matches', exact: true })).toBeVisible();
    await page.getByRole('searchbox', { name: 'Search glossary' }).fill('National Debt');
    await expect(page.getByRole('button', { name: /^National Debt/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Government Audit/ })).toHaveCount(0);
  });

  test('wraps the letter index with 44px targets and preserves filters by keyboard', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 840 });
    await glossary(page);
    const group = page.getByRole('group', { name: 'Filter by first letter' });
    await expect(group.getByRole('button')).toHaveCount(26);
    const letter = group.getByRole('button', { name: 'A', exact: true });
    expect((await letter.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(group.getByRole('button', { name: 'Z', exact: true })).toBeDisabled();
    expect((await group.getByRole('button', { name: 'Z', exact: true }).boundingBox())!.y)
      .toBeGreaterThan((await letter.boundingBox())!.y);
    await letter.press('Enter');
    await expect(letter).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Absorption rate' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pending bills' })).toHaveCount(0);

    const search = page.getByRole('searchbox', { name: 'Search glossary' });
    await search.fill('supplier arrears');
    await expect(page.getByRole('button', { name: 'Pending bills' })).toBeVisible();
    await expect(letter).toBeDisabled();
    await page.getByRole('button', { name: 'Reset filters' }).press('Enter');
    await expect(search).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  });

  test('opens exact term anchors and keeps article context and data links separate', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 840 });
    await page.goto('/learn/glossary#term-pending-bills');
    const pending = page.locator('#term-pending-bills');
    const pendingToggle = pending.getByRole('button', { name: 'Pending bills' });
    await expect(pendingToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(pendingToggle).toBeFocused();
    await expect(pending.getByRole('link', { name: 'Debt', exact: true })).toHaveAttribute('href', '/debt');
    await expect(pending.getByRole('link', { name: 'Counties', exact: true })).toHaveCount(0);

    await page.getByRole('group', { name: 'Filter by first letter' }).getByRole('button', { name: 'P', exact: true }).click();
    await pending.getByRole('link', { name: 'Government Expenditure', exact: true }).press('Enter');
    await expect(page).toHaveURL(/#term-expenditure$/);
    const expenditure = page.getByRole('button', { name: 'Government Expenditure' });
    await expect(expenditure).toHaveAttribute('aria-expanded', 'true');
    await expect(expenditure).toBeFocused();
    await page.goBack();
    await expect(pendingToggle).toBeFocused();

    const qualified = page.locator('#term-audit-qualified');
    await qualified.getByRole('button', { name: 'Qualified opinion', exact: true }).click();
    await expect(qualified.getByRole('link', { name: /Office of the Auditor-General/ })).toBeVisible();
    await qualified.getByRole('link', { name: /Constitutional context.*Article 229/ }).click();
    await expect(page).toHaveURL(/\/learn\?article=229/);
    await expect(page.getByRole('heading', { name: 'Auditor-General', exact: true })).toBeVisible();
  });
});

test('old video bookmarks lead to the Learning Hub', async ({ page }) => {
  await page.goto('/learn/videos');
  await expect(page).toHaveURL(/\/learn$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Learning Hub' })).toBeVisible();
});

test.describe('Engagement Quiz', () => {
  test('quiz section is visible', async ({ page }) => {
    await page.goto('/learn/quiz');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Quiz Games');
    await expect(page.getByRole('button', { name: /Public finance/i })).toBeVisible();
  });
  test('quiz cards are interactive', async ({ page }) => {
    await quiz(page);
    await expect(page.getByRole('group', { name: 'Answers' }).getByRole('button')).toHaveCount(4);
  });
  test('quiz can be navigated through questions', async ({ page }) => {
    await quiz(page);
    await page.getByRole('group', { name: 'Answers' }).getByRole('button').first().click();
    await page.getByRole('button', { name: /Next Question/i }).click();
    await expect(page.getByRole('progressbar', { name: 'Quiz progress' })).toHaveAttribute('aria-valuetext', '2 of 11');
  });
  test('quiz shows results after completion', async ({ page }) => {
    await quiz(page);
    for (let n = 1; n <= 11; n++) {
      await expect(page.getByRole('progressbar', { name: 'Quiz progress' })).toHaveAttribute('aria-valuetext', `${n} of 11`);
      await page.getByRole('group', { name: 'Answers' }).getByRole('button').first().click();
      await page.getByRole('button', { name: /Next Question|See Results/i }).click();
    }
    await expect(page.getByRole('heading', { name: 'Review Answers', exact: true })).toBeVisible();
    const score = page.getByRole('heading', { name: /^(?:[0-9]|1[01]) of 11 correct$/ });
    await expect(score).toBeFocused();
    await expect(page.getByRole('region', { name: 'Review Answers' }).getByRole('listitem')).toHaveCount(11);
    await page.getByRole('button', { name: /Play Again/i }).click();
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '1 of 11');
  });

  test('focus mode preserves keyboard play and restores the launcher on quit', async ({ page }) => {
    await page.goto('/learn/quiz');
    const launch = page.getByRole('button', { name: /Public finance/i });
    await launch.press('Enter');
    const active = page.getByRole('dialog');
    await expect(active).toBeVisible();
    await expect(active.getByRole('heading', { level: 1 })).toBeFocused();
    await expect(page.getByRole('heading', { name: 'Quiz Games' })).toHaveCount(0);
    expect(await active.evaluate(node => node.matches(':modal'))).toBe(true);
    // The browser's native dialog makes the background inert even though
    // Playwright's role queries can still find those elements in the DOM.
    const backgroundLink = page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link').first();
    await backgroundLink.evaluate((link: HTMLElement) => link.focus());
    await expect(active.getByRole('heading', { level: 1 })).toBeFocused();

    const choices = active.getByRole('group', { name: 'Answers' }).getByRole('button');
    await choices.first().press('Enter');
    await expect(active.getByRole('heading', { level: 2 })).toBeFocused();
    for (const choice of await choices.all()) await expect(choice).toBeDisabled();
    await active.getByRole('button', { name: 'Next question' }).press('Enter');
    await expect(active.getByRole('heading', { level: 1 })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(active).toHaveCount(0);
    await expect(launch).toBeFocused();
  });

  test('keeps a verified article link available after the answer', async ({ page, context }) => {
    await page.addInitScript(() => { Math.random = () => 0.5; });
    await quiz(page);
    const active = page.getByRole('dialog');
    await active.getByRole('button', { name: 'KES 50', exact: true }).click();
    await expect(active.getByRole('heading', { name: 'Correct.' })).toBeFocused();
    await expect(active.getByRole('link', { name: /See it on the debt page/ })).toHaveAttribute('href', '/debt');
    await expect(active.getByRole('link', { name: /Source document/ })).toHaveAttribute(
      'href', 'https://www.treasury.go.ke/synthetic-browser-fixture.pdf',
    );
    await active.getByRole('button', { name: 'Next question' }).click();
    await active.getByRole('group', { name: 'Answers' }).getByRole('button').first().click();
    await expect(active.getByRole('link', { name: /Article/ })).toHaveCount(0);
    await active.getByRole('button', { name: 'Next question' }).click();
    await active.getByRole('button', { name: 'Controller of Budget', exact: true }).click();
    await expect(active.getByRole('heading', { name: 'Correct.' })).toBeFocused();
    const citation = active.getByRole('link', { name: /Article 228\(4\)/ });
    await expect(citation).toHaveAttribute('href', '/learn?article=228');
    const newTabPromise = context.waitForEvent('page');
    await citation.click();
    const newTab = await newTabPromise;
    await expect(newTab).toHaveURL(/\/learn\?article=228$/);
    await expect(newTab.getByRole('heading', { name: 'Controller of Budget', exact: true })).toBeVisible();
    await newTab.close();
    await expect(active.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '3 of 11');
  });

  test('includes a new sourced question in a filtered category', async ({ page, context }) => {
    await page.addInitScript(() => { Math.random = () => 0.5; });
    await page.goto('/learn/quiz');
    await page.getByRole('combobox', { name: 'Difficulty' }).selectOption('hard');
    const finance = page.getByRole('button', { name: /Public finance/ });
    await expect(finance).toContainText('2 questions');
    await finance.click();

    const active = page.getByRole('dialog');
    await expect(active.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '1 of 2');
    await active.getByRole('button', { name: 'The main fund for money the national government raises or receives' }).click();
    await active.getByRole('button', { name: 'Next question' }).click();
    await expect(active.getByRole('heading', { level: 1 })).toHaveText('What does a county government need before it can borrow?');
    await active.getByRole('button', { name: 'Approval from the county assembly and a guarantee from the national government' }).click();
    await expect(active.getByRole('heading', { name: 'Correct.' })).toBeFocused();
    const citation = active.getByRole('link', { name: /Article 212/ });
    await expect(citation).toHaveAttribute('href', '/learn?article=212');
    const destination = context.waitForEvent('page');
    await citation.click();
    const article = await destination;
    await expect(article.getByRole('heading', { name: 'Borrowing by counties', exact: true })).toBeVisible();
    await article.close();
    await active.getByRole('button', { name: 'See results' }).click();
    await expect(page.getByRole('heading', { name: '2 of 2 correct' })).toBeFocused();
  });

  test('the mobile quiz keeps answers in reach and closes by touch', async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name === 'firefox', 'Firefox does not support Playwright mobile emulation.');
    const phone = await browser.newContext({
      viewport: { width: 360, height: 840 },
      hasTouch: true, isMobile: true, reducedMotion: 'reduce', baseURL: testInfo.project.use.baseURL,
    });
    try {
      const page = await phone.newPage();
      await page.goto('/learn/quiz');
      const launch = page.getByRole('button', { name: /Quick Play/ });
      await launch.tap();
      const active = page.getByRole('dialog');
      await expect(active.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '1 of 10');
      const choices = active.getByRole('group', { name: 'Answers' }).getByRole('button');
      const first = (await choices.first().boundingBox())!;
      const last = (await choices.last().boundingBox())!;
      expect(first.y).toBeGreaterThanOrEqual(0.4 * 840);
      expect(last.y + last.height).toBeLessThanOrEqual(840);
      await choices.first().tap();
      await expect(active.getByRole('heading', { level: 2 })).toBeFocused();
      await active.getByRole('button', { name: 'Quit quiz' }).tap();
      await expect(launch).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
    } finally {
      await phone.close();
    }
  });

  test('Daily 3 keeps the result on this browser and exports only a score image', async ({ page }) => {
    await page.goto('/learn/quiz');
    const finance = page.getByRole('button', { name: /Public finance/ });
    await expect(finance).toContainText('11 questions');
    const difficulty = page.getByRole('combobox', { name: 'Difficulty' });
    await difficulty.selectOption('hard');
    await expect(finance).toContainText('2 questions');
    const daily = page.getByRole('button', { name: /Daily 3/ });
    await daily.press('Enter');

    const round = page.getByRole('dialog');
    const first = await round.getByRole('heading', { level: 1 }).textContent();
    for (let number = 1; number <= 3; number++) {
      await expect(round.getByRole('progressbar')).toHaveAttribute('aria-valuetext', `${number} of 3`);
      await round.getByRole('group', { name: 'Answers' }).getByRole('button').first().press('Enter');
      await expect(round.getByRole('link', { name: /Article/ })).toBeVisible();
      await round.getByRole('button', { name: number === 3 ? 'See results' : 'Next question' }).press('Enter');
    }
    const score = page.getByRole('heading', { name: /^[0-3] of 3 correct$/ });
    await expect(score).toBeFocused();
    const result = await score.textContent();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Download result image' }).press('Enter');
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('auditgava-daily-3.png');
    const png = await readFile(await download.path());
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);

    await page.reload();
    await expect(daily).toContainText('View result');
    await daily.press('Enter');
    await expect(score).toHaveText(result ?? '');
    await page.getByRole('button', { name: 'Play Again' }).press('Enter');
    await expect(round.getByRole('heading', { level: 1 })).toHaveText(first ?? '');
    await page.keyboard.press('Escape');
    await expect(daily).toBeFocused();
  });
});

test.describe('Learn Page Accessibility', () => {
  test('the Learn skip link moves keyboard focus to the main content', async ({ page, browserName }) => {
    await page.goto('/learn');
    const tab = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
    await page.keyboard.press(tab);
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#main-content$/);
    const main = page.getByRole('main');
    await expect(main).toBeFocused();
    await page.keyboard.press(tab);
    await expect(main.locator(':focus')).toBeVisible();
  });
  test('learn page has proper headings structure', async ({ page }) => {
    await page.goto('/learn');
    await page.locator('header summary').filter({ hasText: /^Language$/ }).click();
    const languagePicker = page.locator('header').getByRole('radiogroup');
    for (const name of ['English', 'Kiswahili', 'Plain English']) {
      const language = languagePicker.getByRole('radio', { name, exact: true });
      await language.check();
      await expect(language).toBeChecked();
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Learning Hub');
      await expect(page.getByRole('heading', { level: 2, name: 'Understand Kenya’s money, law & power' })).toBeVisible();
      for (const name of ['The Constitution, as a book you can actually read', 'Keep learning', 'Popular questions', 'Ready to put your knowledge to use?']) {
        await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeVisible();
      }
      const readerHeading = name === 'Kiswahili'
        ? 'Soma sheria inayoongoza matumizi ya kila shilingi'
        : 'Read the law that shapes every shilling';
      const searchLabel = name === 'Kiswahili'
        ? 'Tafuta mada za uraia au vifungu vya Katiba'
        : 'Search civic topics or the Constitution';
      await expect(page.getByRole('heading', { level: 3, name: readerHeading })).toBeVisible();
      await expect(page.getByRole('heading', { level: 3, name: 'Civic quiz', exact: true })).toBeVisible();
      await expect(page.getByRole('searchbox', { name: searchLabel })).toBeVisible();
    }
  });
});
