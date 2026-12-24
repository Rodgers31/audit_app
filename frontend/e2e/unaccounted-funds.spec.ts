/**
 * Money not accounted for (/accountability/unaccounted-funds, formerly /missing-funds).
 * Findings the Auditor-General's report itself heads "Unaccounted …" or "Loss of
 * Funds" (issues #233 and #939). `pickedFacts.test.ts` checks each one against the auditor's words.
 */
import { expect, test } from '@playwright/test';
import { auditRecords } from '../test/fixtures/auditPageRecords';

const PATH = '/accountability/unaccounted-funds';
test.beforeEach(async ({ page }) => { await auditRecords(page); });

test('the old address leads here', async ({ page }) => {
  await page.goto('/accountability/missing-funds');
  await expect(page).toHaveURL(new RegExp(`${PATH}$`));
});

test('shows amounts one by one, never a total, and never the word "missing"', async ({ page }) => {
  await page.goto(PATH);
  await expect(page.getByRole('heading', { level: 1, name: 'Money not accounted for' })).toBeVisible();
  const main = page.getByRole('main');
  await expect(main).toContainText('Amounts are not added up.');
  await expect(main.getByText(/^KES\s*0$/)).toHaveCount(0);
  const words = await main.innerText();
  expect(words).not.toMatch(/missing|in total/i);
});

test('every finding shown has its page, and a link to it when the Auditor-General still has the report', async ({ page }) => {
  await page.goto(PATH);
  const cards = page.locator('#what-for ~ ul > li');
  await expect(cards).toHaveCount(10);
  for (const card of await cards.all()) await expect(card).toContainText(/Auditor-General, p\. \d+/);
  await expect(cards.first().getByRole('link', { name: /p\. 411/ })).toHaveAttribute('href', /#page=411$/);
});

test('the keyboard picks a kind, and the address keeps it', async ({ page }) => {
  await page.goto(PATH);
  const fuel = page.getByRole('button', { name: 'Fuel', exact: true });
  await fuel.focus();
  await page.keyboard.press('Enter');
  await expect(fuel).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/\?kind=fuel$/);
  await page.reload();
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Fuel', 'Fuel from one company', 'Fuel for the assembly', 'Fuel from a closed station']);
});

test('a phone shows six first, then the rest', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(PATH);
  const cards = page.locator('#what-for ~ ul > li:visible');
  await expect(cards).toHaveCount(6);
  await page.getByRole('button', { name: 'Show 20 more' }).click();
  await expect(cards).toHaveCount(26);
  await page.getByRole('button', { name: 'Show 11 more' }).click();
  await expect(cards).toHaveCount(37);
  await expect(page.getByRole('button', { name: /^Show \d+ more$/ })).toHaveCount(0);
});
