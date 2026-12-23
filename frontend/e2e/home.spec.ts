import { expect, test } from '@playwright/test';
import { registerApiMocks } from './utils/mockApi';
import { waitForAppReady } from './utils/selectors';
import { syntheticDebtTimeline20261105 } from '../test/fixtures/deploymentDebt20261105';
import { JUNE_2026_DEBT_HEADLINE } from '../test/fixtures/debtHeadline';

test('Home Budget cites the accepted period and distinguishes observed zero from absence', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
  const scope = 'National-Government execution only (CoB NG-BIRR); excludes county equitable share transfers.';
  const measured = {
    total: 15_673_456_789,
    total_label: 'National-Government allocation (CoB NG-BIRR)',
    allocation_has_observation: true,
    total_spent: 0,
    execution_rate: 0,
    execution_rate_has_spending_observation: true,
    allocations: [{ sector: 'Health', amount: 15_673_456_789, spent: 0, percentage: 100, utilization: 0 }],
    currency: 'KES',
  };
  let data: Record<string, unknown> = { ...measured, execution_rate: null, execution_rate_has_spending_observation: false };
  let meta: { fiscal_period: string; scope_detail: string } | undefined = { fiscal_period: 'FY2024/25', scope_detail: scope };
  await page.route('**/api/v1/budget/national', route =>
    route.fulfill({ json: { status: 'success', _meta: meta, data } }));
  await page.goto('/');
  const card = page.locator('section[aria-labelledby="home-budget-heading"]');
  await expect(card.getByText('Unavailable', { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(card.getByText('Health', { exact: true })).toBeVisible();
  await expect(card.getByRole('link', { name: 'View Full Budget Breakdown →' })).toHaveAttribute('href', '/budget');

  const chip = card.getByRole('button', { name: /Source: Controller of Budget · Sources for the budget figures/ });
  await chip.press('Enter');
  const receipt = page.getByRole('dialog', { name: 'Sources for the budget figures' });
  await expect(receipt.getByText('Fiscal period: FY2024/25')).toBeVisible();
  await expect(receipt.getByText('KES 15,673,456,789', { exact: true })).toBeVisible();
  await expect(receipt.getByText(scope, { exact: true })).toBeVisible();
  await expect(receipt.getByText('This summary does not identify an exact report edition for these figures.')).toBeVisible();
  await expect(receipt.getByRole('link', { name: 'View data sources' })).toHaveAttribute('href', '/sources');
  await page.keyboard.press('Escape');
  await expect(chip).toBeFocused();

  data = measured;
  await page.reload();
  await expect(card.getByText('0%', { exact: true }).filter({ visible: true })).toBeVisible();

  data = { ...measured, execution_rate_has_spending_observation: undefined, total_label: undefined };
  meta = undefined;
  await page.reload();
  await expect(card.getByText('Unavailable', { exact: true }).filter({ visible: true })).toBeVisible();
  await card.getByRole('button', { name: 'Sources · Sources for the budget figures' }).press('Enter');
  await expect(receipt.getByText('The fiscal period is unavailable for these figures.')).toBeVisible();
  await page.keyboard.press('Escape');

  data = { ...measured, total: 0, allocation_has_observation: false, allocations: [] };
  await page.reload();
  await expect(page.getByText('Budget data unavailable', { exact: true })).toBeVisible();
  await expect(card).toHaveCount(0);
});

test.describe('Home debt timeline', () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 780 } });

  test('reads a year above the aligned plots and exposes the gaps in a table', async ({ page, browserName }) => {
    const latest = syntheticDebtTimeline20261105(65.9);
    const previous = syntheticDebtTimeline20261105(50);
    previous.year = 2023;
    previous.period.stock_as_of_month = '2023-12';
    previous.period.gdp_calendar_year = 2023;
    previous.qualifications.total.locator.cell = '2023-12 / total';
    previous.qualifications.gdp.locator.date = '2023';
    for (const source of Object.values(previous.qualifications)) source.identity.period = '2023';
    await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
    await page.route('**/api/v1/debt/timeline', route => route.fulfill({
      json: { status: 'success', timeline: [previous, latest] },
    }));
    await page.goto('/');
    const charts = page.locator('[data-home-debt-charts]');
    const nominal = charts.getByRole('figure', { name: 'Debt in shillings' });
    const ratio = charts.getByRole('figure', { name: 'Debt as a share of GDP' });
    const plot = nominal.locator('[data-debt-plot-target]');
    const current = charts.locator('[data-home-debt-readout]');
    const year = charts.getByRole('combobox', { name: 'Choose a year' });
    await expect(year.locator('option')).toHaveText(['2023', '2024', '2025']);
    await expect(ratio.locator('[data-debt-point="2025"]')).toHaveCount(1);
    await expect(nominal.locator('[data-debt-line-segment]')).toHaveCount(2);
    await expect(ratio.locator('[data-debt-line-segment]')).toHaveCount(2);

    await expect(year).toHaveValue('2025');
    await expect(plot).toHaveCSS('touch-action', 'pan-y pinch-zoom');
    await plot.scrollIntoViewIfNeeded();
    const bounds = (await plot.boundingBox())!;
    expect((await current.boundingBox())!.y).toBeLessThan(bounds.y);
    if (browserName === 'chromium') {
      const touch = await page.context().newCDPSession(page);
      const y = bounds.y + bounds.height / 2;
      try {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bounds.x + bounds.width * 0.95, y }] });
        try {
          await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: bounds.x + bounds.width * 0.5, y }] });
          await expect(year).toHaveValue('2024');
          await expect(current.getByText('Unavailable', { exact: true })).toHaveCount(4);
        } finally {
          await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        }
      } finally {
        await touch.detach();
      }
    }
    await plot.tap({ position: { x: bounds.width / 2, y: bounds.height / 2 } });
    await expect(current.getByText('2024')).toBeVisible();
    await expect(current.getByText('Unavailable', { exact: true })).toHaveCount(4);
    expect((await year.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await year.focus();
    // Native select keys differ on WebKit. Selecting via the focused control
    // exercises the same change path without tapping a plot.
    await year.selectOption('2023');
    await expect(year).toBeFocused();
    await expect(current).toContainText('Central Bank debt stock as of 2023-12 · World Bank GDP for 2023');
    await expect(current.getByText('50%', { exact: true })).toBeVisible();
    await charts.getByText('Debt figures by year', { exact: true }).first().press('Enter');
    const table = charts.getByRole('table', { name: 'Debt figures by year' });
    await expect(table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: '2023', exact: true }) })).toContainText('KES 4.00T');
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  });

  test('uses honest headline states and opens the exact debt source with the keyboard', async ({ page }) => {
    await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
    let timeline: ReturnType<typeof syntheticDebtTimeline20261105>[] = [];
    let headlineAvailable = false;
    await page.route('**/api/v1/debt/national', route => route.fulfill({ json: { data: {} } }));
    await page.route('**/api/v1/debt/headline', route => route.fulfill({
      json: headlineAvailable ? JUNE_2026_DEBT_HEADLINE : { status: 'no_data', observation: null },
    }));
    await page.route('**/api/v1/debt/timeline', route => route.fulfill({
      json: { status: 'success', timeline },
    }));
    await page.goto('/');
    const card = page.locator('section[aria-labelledby="home-national-debt-heading"]');
    const tiles = card.locator('[data-home-debt-headline-tiles]');
    await expect(tiles.getByText('Not published yet')).toHaveCount(4);
    await expect(tiles).not.toContainText(/× (from|since)|—%|—×/);

    timeline = [syntheticDebtTimeline20261105(65.9)];
    await page.reload();
    await expect(tiles.getByText('65.9%', { exact: true })).toBeVisible();
    await expect(tiles.getByText('Not published yet')).toHaveCount(3);
    const charts = card.locator('[data-home-debt-charts]');
    await expect(charts.getByRole('figure', { name: 'Debt in shillings' })).toContainText('2025 · KES 13.18T');

    headlineAvailable = true;
    await page.reload();
    await expect(tiles.getByText('KES 13.10T', { exact: true })).toBeVisible();
    await expect(tiles).toContainText('30 June 2026 · Central Bank of Kenya');
    await expect(tiles.getByText('65.9%', { exact: true })).toBeVisible();
    await expect(tiles).not.toContainText('KES 13.18T');
    await expect(tiles).not.toContainText(/× from|From 65\.9%/);
    const chip = card.getByRole('button', { name: /debt figures and timeline/ });
    await chip.press('Enter');
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByText('Reporting date 30 June 2026', { exact: true })).toBeVisible();
    await expect(sheet.getByRole('link', { name: 'Statistical Bulletin, June 2026 · PDF page 56' }))
      .toHaveAttribute('href', JUNE_2026_DEBT_HEADLINE.observation.source.url + '#page=56');
    await page.keyboard.press('Escape');
    await expect(chip).toBeFocused();
    await expect(charts).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  });

  test('shows nominal debt when a legacy timeline lacks any matched period', async ({ page }) => {
    const { period, ...legacy } = syntheticDebtTimeline20261105(65.9);
    expect(period.stock_as_of_month).toBe('2025-12');
    await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
    await page.route('**/api/v1/debt/timeline', route => route.fulfill({
      json: { status: 'success', timeline: [legacy] },
    }));
    await page.goto('/');
    const charts = page.locator('[data-home-debt-charts]');
    await expect(charts.getByRole('figure', { name: 'Debt in shillings' }).locator('[data-debt-point="2025"]')).toHaveCount(1);
    const ratio = charts.getByRole('figure', { name: 'Debt as a share of GDP' });
    await expect(ratio.getByText(/could not be verified together/)).toBeVisible();
    await expect(ratio.locator('[data-debt-point]')).toHaveCount(0);
  });
});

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
  await expect(page.getByRole('heading', { level: 1, name: "Murang'a County" })).toBeVisible();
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

test('home dashboard renders and allows county selection via map', async ({ page }) => {
  await page.goto('/');
  await waitForAppReady(page);
  const map = page.locator('#home-map');
  await map.scrollIntoViewIfNeeded();
  await expect(map.locator('path.rsm-geography')).toHaveCount(47);
  await map.locator('path.rsm-geography').first().click();
  await expect(map.getByRole('link', { name: 'Explore Baringo', exact: true })).toBeVisible();
  await expect(map).toContainText('KES 10.0B');
  await expect(map).toContainText('60.0%');
  await expect(map).toContainText('Synthetic browser finding');
});

test('the Home loan card shows the five largest balances and full creditor names at 360px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await registerApiMocks(page);
  // Age the SSR query past its one-hour stale time so this test can supply its own loan rows.
  await page.clock.setFixedTime(Date.now() + 2 * 60 * 60 * 1000);
  const creditors = [
    ['Bilateral (Finland)', 'Finland'],
    [
      'Multilateral (International Bank for Reconstruction and Development (IBRD)\u00a0\u00a0)',
      'International Bank for Reconstruction and Development (IBRD)',
    ],
    ['Standard Chartered Syndicated Loan', 'Standard Chartered Syndicated Loan'],
    ['Domestic Treasury bills', 'Domestic Treasury bills'],
    ['Domestic Treasury bonds', 'Domestic Treasury bonds'],
  ];
  const loan = (lender: string, lender_type: string, outstanding: number) => ({
    lender, lender_type, outstanding_numeric: outstanding * 1e9,
    interest_rate_pct: null,
    annual_service_cost: null,
  });
  const loans = [
    loan('Smallest register line', 'external_bilateral', 1),
    loan(creditors[2][0], 'external_commercial', 4),
    loan(creditors[0][0], 'external_bilateral', 2),
    loan(creditors[4][0], 'domestic_bond', 6),
    loan(creditors[1][0], 'external_multilateral', 3),
    loan(creditors[3][0], 'domestic_tbill', 5),
  ];
  await page.route('**/api/v1/debt/loans', route => route.fulfill({ json: {
    loans,
    annual_debt_service: { value_kes: null, absent_reason: 'No figure in this fixture' },
    source: 'Synthetic loan register',
    total_loans: loans.length,
    total_outstanding: 21e9,
  } }));

  await page.goto('/');
  await waitForAppReady(page);
  const preview = page.getByRole('list', { name: 'Highest outstanding balance' });
  const rows = preview.getByRole('listitem');
  await expect(rows).toHaveCount(5);
  const rankedCreditors = [...creditors].reverse();
  for (let index = 0; index < rankedCreditors.length; index++) {
    const [, displayName] = rankedCreditors[index];
    await expect(rows.nth(index)).toContainText(displayName);
    const name = rows.nth(index).getByText(displayName, { exact: true });
    await expect(name).toBeVisible();
    await expect(name).toHaveCSS('text-overflow', 'clip');
    const { scrollWidth, clientWidth } = await name.evaluate(element => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  }
  await expect(page.getByText('Smallest register line', { exact: true })).toHaveCount(0);
  const fullRegister = page.getByRole('link', { name: 'See all 6 register lines' });
  await expect(fullRegister).toHaveAttribute('href', '/debt#loan-register');
  await fullRegister.click();
  await expect(page).toHaveURL(/\/debt#loan-register$/);
  await expect(page.locator('#loan-register')).toBeVisible();
});

test.describe('Home loan evidence on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 820 } });

  test('opens the original receipt with rate basis and modelled or missing interest for that lender', async ({ page }) => {
    await registerApiMocks(page);
    await page.clock.setFixedTime(Date.now() + 2 * 60 * 60 * 1000);
    const loans = [{
      lender: 'Synthetic bond lender', lender_type: 'domestic_bond', outstanding_numeric: 2e9,
      interest_rate_pct: 13.46, interest_rate_basis: 'coupon_weighted_average',
      interest_rate_label: 'Published reference applies to the named bond series.',
      interest_rate_source: { as_of: '2026-10-15' },
      annual_service_cost: 260e6, annual_service_basis: 'modelled',
      annual_service_label: 'Estimated from this lender’s outstanding balance and rate.',
    }, {
      lender: 'Synthetic lender without an interest observation', lender_type: 'external_bilateral', outstanding_numeric: 1e9,
      interest_rate_pct: null, interest_rate_absent_reason: 'The publisher supplies no rate for this lender.',
      annual_service_cost: null, annual_service_absent_reason: 'The publisher supplies no interest paid for this lender.',
    }];
    await page.route('**/api/v1/debt/loans', route => route.fulfill({ json: {
      loans, total_loans: loans.length, total_outstanding: 3e9, source: 'Synthetic loan register',
    } }));
    await page.goto('/');
    const rows = page.getByRole('list', { name: 'Highest outstanding balance' }).getByRole('listitem');
    await expect(rows.first().getByText('13.46%', { exact: true })).toBeVisible();
    await expect(rows.first().getByText('KES 260.0M*', { exact: true })).toBeVisible();
    const sheet = page.getByRole('dialog', { name: 'Where this figure comes from' });
    const modelled = rows.first().getByRole('button', { name: /Evidence for Synthetic bond lender/ });
    await modelled.press('Enter');
    await expect(sheet.getByText('Weighted coupon average')).toBeVisible();
    await expect(sheet.getByText('Published reference applies to the named bond series.')).toBeVisible();
    await expect(sheet.getByText('Rate source date 2026-10-15.')).toBeVisible();
    await expect(sheet.getByText('Modelled', { exact: true })).toBeVisible();
    await expect(sheet.getByText('Estimated from this lender’s outstanding balance and rate.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(modelled).toBeFocused();

    const missing = rows.last().getByRole('button', { name: /Evidence for Synthetic lender without an interest observation/ });
    await missing.tap();
    await expect(sheet.getByText('Not published', { exact: true })).toHaveCount(2);
    await expect(sheet.getByText('The publisher supplies no rate for this lender.')).toBeVisible();
    await expect(sheet.getByText('The publisher supplies no interest paid for this lender.')).toBeVisible();
    await expect(sheet.getByText('Rate source date 2026-10-15.')).toHaveCount(0);
    await sheet.getByRole('button', { name: 'Close' }).tap();
    await expect(missing).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  });
});

test.describe('Home finding disclosure', () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 780 } });

  test('the finding expands from the keyboard and its source link is independently tappable', async ({ page, browserName }) => {
    await page.clock.setFixedTime(Date.now() + 2 * 60 * 60 * 1000);
    const sourceUrl = 'https://example.com/synthetic-audit.pdf#page=14';
    await page.context().route('https://example.com/synthetic-audit.pdf', route =>
      route.fulfill({ body: 'Synthetic audit source page' })
    );
    await page.route('**/api/v1/audits/federal?*', route => route.fulfill({ json: {
      fiscal_year: '2024/25',
      total_findings: 1,
      findings: [{
        id: 700,
        entity_name: 'Synthetic National Treasury',
        finding: 'Pending accounts payable in the synthetic report',
        severity: 'WARNING',
        amount_involved: 'KES 1.2B',
        amount_numeric: 1.2e9,
        page_ref: 'p.14',
        source_page_url: sourceUrl,
      }],
      by_severity: { WARNING: 1 },
      top_ministries: [],
    } }));

    await page.goto('/');
    await waitForAppReady(page);
    const toggle = page.getByRole('button', { name: /Pending accounts payable in the synthetic report/ });
    const source = page.getByRole('link', { name: /Source: report p\.14/ });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(source).toHaveCount(0);

    await toggle.focus();
    await toggle.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    // WebKit on macOS uses Option+Tab to include links in the tab order.
    await page.keyboard.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');
    await expect(source).toBeFocused();
    await expect(toggle.getByRole('link')).toHaveCount(0);

    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.tap();
    const popupReady = page.waitForEvent('popup');
    await source.tap();
    const popup = await popupReady;
    await expect(popup).toHaveURL(sourceUrl);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await popup.close();
  });
});
