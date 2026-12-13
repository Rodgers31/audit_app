import { expect, test } from '@playwright/test';

test('Article 14 links both source editions from the plain-English note', async ({ page }) => {
  await page.goto('/learn?article=14');
  const reader = page.getByRole('region', { name: 'Constitution of Kenya reader' });
  await expect(reader.getByText(/regaining Kenyan citizenship on application/)).toBeVisible();
  await expect(reader.getByRole('link', { name: 'Read Article 14 in the Constitution (PDF p. 16)' }))
    .toHaveAttribute('href', 'https://parliament.go.ke/sites/default/files/2025-04/The_Constitution_of_Kenya_2010.pdf#page=16');
  await expect(reader.getByRole('link', { name: 'Compare Article 14 in the Kenya Law revised edition (PDF p. 17)' }))
    .toHaveAttribute('href', 'https://www.ombudsman.go.ke/sites/default/files/2023-09/Constitution-of-Kenya-2010.pdf#page=17');
  await page.goto('/learn?article=15');
  await expect(reader.getByRole('link', { name: 'Read Article 15 in the Constitution (PDF p. 16)' })).toBeVisible();
  await expect(reader.getByRole('link', { name: /Compare Article .*Kenya Law/ })).toHaveCount(0);
});
