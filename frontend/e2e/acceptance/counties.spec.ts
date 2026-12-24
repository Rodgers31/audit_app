import { expect, test } from '@playwright/test';

// The API is a real FastAPI app. Its county budgets are the published figures
// that ship with it; the server and the browser read the same answers.
test('a county that reported no bills is told apart from one that owes next to nothing', async ({ page }) => {
  await page.goto('/counties?question=bills&county=nandi');
  await expect(page.getByText('Nandi did not report its unpaid bills for 30 June 2026.').first()).toBeVisible();
  await page.goto('/counties?question=bills&county=makueni');
  await expect(page.getByRole('main')).not.toContainText('Makueni did not report');
  await expect(page.getByRole('main')).not.toContainText(/KES 0(?![.\d])/);
});

test('choosing another year reads and shows that year', async ({ page }) => {
  await page.goto('/transparency');
  const year = page.getByRole('combobox', { name: 'Year', exact: true });
  await expect(year).toHaveValue('2025-26');
  await expect(async () => {
    const response = page.waitForResponse(r => r.url().includes('/budget-records/counties?year=2024-25') && r.ok(), { timeout: 4_000 });
    await year.selectOption('2025-26');
    await year.selectOption('2024-25');
    await response;
  }).toPass();
  await expect(page.getByText('Counties were given KES 602 billion in 2024/25, and spent 471 billion.')).toBeVisible();
});
