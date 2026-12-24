import { expect, test } from '@playwright/test';

test('older links into Follow the money keep their place', async ({ page }) => {
  await page.goto('/transparency#county-spending-heading');
  await expect(page.locator('#county-spending-heading')).toBeInViewport();
  await expect(page).toHaveURL(/#county-spending-heading$/);
});
