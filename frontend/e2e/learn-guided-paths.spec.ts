import { expect, test } from '@playwright/test';
import { approvedBudgetFixture } from './fixtures/budget-guide';

const guide = '/learn/budget-guide';
const fiscalSummary = '**/api/v1/fiscal/summary*';

test('budget guide navigates every step with the qualified amount and PDF page', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-19T12:00:00Z'));
  await page.route(fiscalSummary, route => route.fulfill({ json: approvedBudgetFixture().response }));
  await page.goto(guide);
  const article = page.getByRole('article').filter({ has: page.getByRole('heading', { level: 2 }) });
  const steps = [
    ['What the government plans to spend', '120.5', '/budget'],
    ['Where revenue comes from', '85.0', '/learn/glossary#term-revenue'],
    ['How the funding gap is financed', '30.0', '/debt'],
    ['What the budget plans for counties', '12.5', '/transparency'],
  ];
  for (let index = 0; index < steps.length; index += 1) {
    const [heading, amount, target] = steps[index];
    const step = article.getByRole('heading', { name: heading, exact: true });
    await expect(step).toBeVisible();
    if (index > 0) await expect(step).toBeFocused();
    await expect(article.getByText(`Step ${index + 1} of 4`, { exact: true })).toBeVisible();
    await expect(article.getByText('Approved fiscal framework · FY 2026/27', { exact: true })).toBeVisible();
    await expect(article.getByText(`KES ${amount} billion`, { exact: true })).toBeVisible();
    await expect(article.getByRole('link', { name: /Synthetic Treasury fixture/ })).toHaveAttribute(
      'href', 'https://www.treasury.go.ke/synthetic-budget-guide.pdf#page=7',
    );
    await expect(article.locator(`a[href="${target}"]`)).toBeVisible();
    if (index < steps.length - 1) await article.getByRole('link', { name: 'Next', exact: true }).click();
  }

  await article.getByRole('link', { name: 'Previous', exact: true }).press('Enter');
  await expect(page).toHaveURL(/step=financing$/);
  await expect(article.getByRole('heading', { name: steps[2][0] })).toBeFocused();
  await article.getByRole('link', { name: 'Next', exact: true }).click();
  await article.getByRole('link', { name: 'Back to guided paths', exact: true }).click();
  await expect(page).toHaveURL(/\/learn#guided-paths$/);
  await expect(page.getByRole('heading', { name: 'Guided paths' })).toBeVisible();
});

test('budget guide keeps an unqualified amount and source out of the page', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-19T12:00:00Z'));
  const { response, qualifications } = approvedBudgetFixture();
  delete qualifications.county_transfers_billion;
  await page.route(fiscalSummary, route => route.fulfill({ json: response }));
  await page.goto(`${guide}?step=counties`);
  const step = page.getByRole('article', { name: 'What the budget plans for counties' });
  await expect(step.getByRole('status')).toHaveText('An approved figure with a verified source is unavailable for FY 2026/27.');
  await expect(step.getByText('KES 12.5 billion')).toHaveCount(0);
  await expect(step.getByRole('link', { name: /Synthetic Treasury fixture/ })).toHaveCount(0);
  await step.getByRole('link', { name: 'Previous' }).click();
  await expect(page.getByText('KES 30.0 billion', { exact: true })).toBeVisible();
});

test('government disclosures support mouse and keyboard and lead to the Constitution', async ({ page }) => {
  await page.goto('/learn/government');
  const branches = page.getByRole('region', { name: 'Three arms of government' });
  await expect(page.getByRole('region', { name: 'Devolution', exact: true })).toBeVisible();
  const executive = branches.getByRole('button', { name: /^Executive\b/ });
  const judiciary = branches.getByRole('button', { name: /^Judiciary\b/ });
  const president = branches.getByRole('heading', { name: 'President', exact: true });
  const court = branches.getByRole('heading', { name: 'Supreme Court', exact: true });
  await expect(executive).toHaveAttribute('aria-expanded', 'false');
  await executive.click();
  await expect(executive).toHaveAttribute('aria-expanded', 'true');
  await expect(president).toBeVisible();
  await judiciary.press('Space');
  await expect(judiciary).toHaveAttribute('aria-expanded', 'true');
  await expect(president).toBeHidden();
  await expect(court).toBeVisible();
  await judiciary.press('Enter');
  await expect(judiciary).toHaveAttribute('aria-expanded', 'false');
  await expect(court).toBeHidden();
  await branches.getByRole('link', { name: 'Art. 95', exact: true }).click();
  await expect(page).toHaveURL(/\/learn\?article=95$/);
  await expect(page.getByRole('heading', { name: /Role of the National Assembly/i })).toBeVisible();
});
