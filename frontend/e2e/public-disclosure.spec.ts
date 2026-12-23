import { expect, test } from '@playwright/test';

test('accessibility statement exposes reading help, test scope and a contact link', async ({ page }) => {
  await page.goto('/accessibility');
  await expect(page.getByRole('heading', { level: 1, name: 'Accessibility statement' })).toBeVisible();
  for (const name of ['Reading charts and reports', 'What we check']) {
    await expect(page.getByRole('region', { name })).toBeVisible();
  }
  const feedback = page.getByRole('region', { name: 'Report an accessibility problem' });
  await expect(feedback.getByRole('link')).toHaveAttribute('href', 'mailto:auditgava@gmail.com');
});

for (const policy of [
  { path: '/privacy', date: '2026-10-22', name: 'Privacy Policy', link: 'View the 22 October 2026 copy' },
  { path: '/terms', date: '2026-03-01', name: 'Terms of Use', link: 'View the 1 March 2026 copy' },
]) {
  test(`${policy.name} supports a round trip to its dated archive`, async ({ page }) => {
    await page.goto(policy.path);
    await page.getByRole('link', { name: policy.link }).click();
    await expect(page).toHaveURL(new RegExp(`${policy.path}/${policy.date}$`));
    await expect(page.getByRole('main').getByText(/Archived version from/)).toBeVisible();
    await expect(page.getByRole('main').locator(`time[datetime="${policy.date}"]`).first()).toBeVisible();
    await page.getByRole('link', { name: `See the current ${policy.name}` }).click();
    await expect(page).toHaveURL(new RegExp(`${policy.path}$`));
    await expect(page.getByRole('heading', { level: 1, name: policy.name })).toBeVisible();
  });
}

test('the December terms archive shows the reuse licences and links back to current terms', async ({ page }) => {
  const response = await page.goto('/terms/2026-12-05#intellectual-property');
  expect(response?.status()).toBe(200);
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name: 'Terms of Use archive', exact: true })).toBeVisible();
  const archiveDate = main.getByText('Archived version from 5 December 2026.', { exact: true });
  await expect(archiveDate.locator('time')).toHaveAttribute('datetime', '2026-12-05');

  const reuse = main.getByRole('region', { name: /intellectual property/i });
  await expect(reuse.getByRole('link', { name: 'MIT License', exact: true }))
    .toHaveAttribute('href', 'https://github.com/Rodgers31/audit_app/blob/main/LICENSE');
  await expect(reuse.getByRole('link', { name: 'Creative Commons Attribution 4.0 International (CC BY 4.0)', exact: true }))
    .toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
  await expect(reuse).toContainText('Government reports, third-party data and translations retain their publishers’ terms.');

  await main.getByRole('link', { name: 'See the current Terms of Use' }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(main.getByRole('heading', { level: 1, name: 'Terms of Use', exact: true })).toBeVisible();
});

for (const mode of [
  { language: 'en', choice: 'English', navigation: 'Primary navigation', counties: 'Counties' },
  { language: 'sw', choice: 'Kiswahili', navigation: 'Urambazaji mkuu', counties: 'Kaunti' },
  { language: 'plain', choice: 'Plain English', navigation: 'Primary navigation', counties: 'Counties' },
]) {
  test(`Privacy disclosure archive serves the dated edition in the ${mode.language} reading mode`, async ({ page }) => {
    await page.addInitScript(language => localStorage.setItem('auditgava-lang', language), mode.language);
    const response = await page.goto('/privacy/2026-10-22-sentry-disclosure');
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('navigation', { name: mode.navigation })
      .getByRole('link', { name: mode.counties, exact: true })).toBeVisible();
    const header = page.locator('header').first();
    const languagePicker = header.locator('summary').first();
    await languagePicker.click();
    await expect(header.getByRole('radio', { name: mode.choice, exact: true })).toBeChecked();
    await languagePicker.click();

    const archive = page.getByRole('main');
    const title = archive.getByRole('heading', { level: 1, name: 'Privacy Policy archive' });
    await expect(title).toBeVisible();
    expect(await title.evaluate(heading => heading.closest('[lang]')?.getAttribute('lang'))).toBe('en');
    await expect(archive.getByText('This copy includes the Sentry disclosure added after 22 October 2026.')).toBeVisible();
    await expect(archive.locator('time[datetime="2026-10-22"]').filter({ hasText: '22 October 2026' })).toHaveCount(2);
    await expect(archive.getByRole('article', { name: 'Full Privacy Policy' })
      .getByText(/We use Sentry to receive technical error reports/)).toBeVisible();

    await archive.getByRole('link', { name: 'See the current Privacy Policy' }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy', exact: true })).toBeVisible();
  });
}

test('report retry restores the exact figure, basis and publisher evidence', async ({ page }) => {
  const snapshot = 'a'.repeat(64);
  const sourceUrl = 'https://cob.go.ke/synthetic-budget-report.pdf#page=7';
  let attempts = 0;
  await page.route('**/api/v1/reports/national_budget/1?*', route => {
    const query = new URL(route.request().url()).searchParams;
    expect(Object.fromEntries(query)).toEqual({ view: 'financial', snapshot, record: '3' });
    attempts += 1;
    if (attempts === 1) return route.fulfill({ status: 410, json: { detail: 'Expired synthetic report' } });
    return route.fulfill({ json: {
      schema_version: 1, domain: 'national_budget', view: 'financial', snapshot,
      title: 'National budget figures', entity: 'Kenya', period: 'FY 2025/26',
      period_start: '2025-07-01', period_end: '2026-06-30',
      publisher: 'Controller of Budget', published_on: '2026-09-04', catalogued_on: null, availability: 'published',
      figures: [{
        entity: 'Kenya', metric: 'Actual expenditure: Health', period: 'FY 2025/26',
        value: '1200000000.00', display_value: 'KSh 1.2 billion', unit: 'KES', scale: 'units', classification: 'actual',
        comparison_basis: 'Actual expenditure for the same sector and reporting period', locator: 'PDF page 7 / Health',
      }],
      sources: [{ url: sourceUrl, publisher: 'Controller of Budget', locator: 'PDF page 7 / Health' }],
    } });
  });

  await page.goto(`/reports/national_budget/1?view=financial&snapshot=${snapshot}&record=3`);
  const error = page.getByRole('alert').filter({ hasText: 'This exact report view is unavailable' });
  await expect(error).toBeVisible();
  await expect(page.getByRole('region', { name: 'Figures in this post' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Original sources' })).toHaveCount(0);
  await error.getByRole('button', { name: /retry|try again/i }).click();
  await expect(error).toHaveCount(0);

  await expect(page.getByRole('region', { name: 'Report scope' }).getByRole('heading', { name: 'FY 2025/26' })).toBeVisible();
  const figure = page.getByRole('region', { name: 'Figures in this post' }).getByRole('article');
  for (const label of ['Actual expenditure: Health', 'KSh 1.2 billion', 'Reported figure']) {
    await expect(figure.getByText(label, { exact: true })).toBeVisible();
  }
  const value = figure.getByText('1200000000.00 units KES', { exact: true });
  await expect(value).toBeHidden();
  await figure.getByText('Exact figure & reporting basis', { exact: true }).press('Enter');
  await expect(value).toBeVisible();
  await expect(figure.getByText('Actual expenditure for the same sector and reporting period', { exact: true })).toBeVisible();
  await expect(figure.getByText('PDF page 7 / Health', { exact: true })).toBeVisible();
  const publisher = page.getByRole('region', { name: 'Original sources' });
  await expect(publisher.getByRole('link')).toHaveAttribute('href', sourceUrl);
  await expect(publisher.getByRole('link')).toHaveAttribute('target', '_blank');
});
