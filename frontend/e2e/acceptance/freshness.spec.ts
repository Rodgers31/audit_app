import { expect, test } from '@playwright/test';

test('readers without JavaScript receive the counties with their figures', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto('/counties');
    await expect(page.getByRole('heading', { name: 'How is my county doing?', level: 1 })).toBeVisible();
    await expect(page.getByText(/^Only \d+ of 47 counties got a clean report$/)).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText(/KES 0(?![.\d])|NaN|Loading/);
  } finally {
    await context.close();
  }
});
