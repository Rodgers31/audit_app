import { expect, test } from '@playwright/test';
import { waitForAppReady } from './utils/selectors';

test('the Home questions offer keyboard navigation to the existing public pages', async ({ browserName, page }) => {
  const tab = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/');
  await waitForAppReady(page);
  await expect(page.getByRole('heading', { name: 'Where does Kenya’s money go?', level: 1 })).toBeVisible();
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /from official records\./);

  const topics = page.getByRole('navigation', { name: 'What do you want to know?' });
  const destinations = [
    ['How much does Kenya owe?', '/debt'],
    ['Where do my taxes go?', '/budget'],
    ['How is my county doing?', '/counties'],
    ['What did the Auditor-General find?', '/audits'],
  ] as const;
  await expect(topics.getByRole('link')).toHaveCount(destinations.length);
  for (const [question, href] of destinations) {
    await expect(topics.getByRole('link', { name: question, exact: true })).toHaveAttribute('href', href);
  }

  const hero = page.getByRole('region', { name: 'Where does Kenya’s money go?' });
  await expect(hero).toContainText('Data from the Central Bank, Treasury, Auditor-General and Controller of Budget.');
  const countySearch = hero.getByRole('combobox', { name: 'Find your county' });
  await expect(countySearch).toBeEnabled();
  const firstTopic = topics.getByRole('link', { name: destinations[0][0] });
  await firstTopic.focus();
  for (const [question] of destinations) {
    await expect(topics.getByRole('link', { name: question })).toBeFocused();
    await page.keyboard.press(tab);
  }
  await expect(countySearch).toBeFocused();
  await page.keyboard.press(tab);
  const sources = hero.getByRole('link', { name: 'Data & sources' });
  await expect(sources).toBeFocused();
  await expect(sources).toHaveAttribute('href', '/sources');
  await page.keyboard.press(`Shift+${tab}`);
  await page.keyboard.press(`Shift+${tab}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/audits\/?$/);
  await expect(page.getByRole('heading', { level: 1, name: 'What did the Auditor-General find?' })).toBeVisible();
});

test('Home county search navigates a list and opens the selected county with the keyboard', async ({ page }) => {
  await page.goto('/');
  const search = page.getByRole('combobox', { name: 'Find your county' });
  const suggestions = page.getByRole('listbox', { name: 'Find your county' });

  await search.fill('Kis');
  await expect(suggestions.getByRole('option')).toHaveText(['Kisii', 'Kisumu']);
  await search.press('ArrowDown');
  await expect(suggestions.getByRole('option', { name: 'Kisii', selected: true })).toBeVisible();
  await search.press('ArrowDown');
  const kisumu = suggestions.getByRole('option', { name: 'Kisumu', selected: true });
  await expect(kisumu).toBeVisible();
  await expect(search).toHaveAttribute('aria-activedescendant', (await kisumu.getAttribute('id'))!);
  await search.press('Escape');
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('Kis');
  await expect(search).toHaveAttribute('aria-expanded', 'false');
  await expect(search).not.toHaveAttribute('aria-activedescendant');
  await expect(suggestions).toHaveCount(0);

  await search.press('ArrowUp');
  await expect(kisumu).toBeVisible();
  await search.press('Tab');
  await expect(search).not.toBeFocused();
  await expect(suggestions).toHaveCount(0);

  await page.getByRole('button', { name: 'Clear county search' }).press('Enter');
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');

  await search.fill('Kis');
  await search.press('ArrowUp');
  await search.press('Enter');
  await expect(page).toHaveURL(/\/counties\/kisumu\/?$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Kisumu County' })).toBeVisible();

  await page.goto('/');
  await search.fill('murang’a county');
  await expect(suggestions.getByRole('option', { name: "Murang'a" }))
    .toHaveAttribute('href', '/counties/Murang%27a');
  await search.press('Enter');
  await expect(page).toHaveURL(/\/counties\/Murang%27a\/?$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Murang’a County' })).toBeVisible();
});

test.describe('Home county search on touch screens', () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 780 } });

  test('dismisses suggestions, clears a no-match query, and opens a multiword county', async ({ page }) => {
    await page.goto('/');
    const search = page.getByRole('combobox', { name: 'Find your county' });
    const suggestions = page.getByRole('listbox', { name: 'Find your county' });
    const clear = page.getByRole('button', { name: 'Clear county search' });

    await search.tap();
    await search.fill('homa');
    await expect(suggestions.getByRole('option', { name: 'Homa Bay' })).toBeVisible();
    await page.getByRole('heading', { level: 1, name: 'Where does Kenya’s money go?' }).tap();
    await expect(search).toHaveAttribute('aria-expanded', 'false');
    await expect(search).toHaveValue('homa');

    await search.tap();
    await search.fill('zzzz');
    await expect(page.getByRole('status').filter({ hasText: 'No counties found.' })).toBeVisible();
    await expect(suggestions).toHaveCount(0);
    await clear.tap();
    await expect(search).toHaveValue('');
    await expect(search).toBeFocused();
    await expect(clear).toHaveCount(0);

    await search.fill('HOMA-BAY');
    const county = suggestions.getByRole('option', { name: 'Homa Bay' });
    await expect(county).toHaveAttribute('href', '/counties/homa-bay');
    await county.tap();
    await expect(page).toHaveURL(/\/counties\/homa-bay\/?$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Homa Bay County' })).toBeVisible();
  });
});
