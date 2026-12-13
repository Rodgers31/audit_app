import { expect, test } from '@playwright/test';
import { JUNE_2026_DEBT_HEADLINE } from '../test/fixtures/debtHeadline';
import nationalObservation from './fixtures/debt_overview.json';
import debtGdpHistory from './fixtures/debt_gdp_history.json';
import lenderGroups from './fixtures/debt_lender_groups.json';
import { registerApiMocks } from './utils/mockApi';

test.beforeEach(async ({ page }) => { await registerApiMocks(page); });

type HeadlineFrame = { amount: string; visible: boolean };

declare global {
  interface Window {
    debtHeadlineFrames?: HeadlineFrame[];
  }
}

test('the first client frame shows the sourced national debt total', async ({ page }) => {
  // The fixture API refuses the SSR prefetch in this cohort. Observe the first
  // client commit after the browser receives the dated headline observation.
  await page.addInitScript(() => {
    const frames: HeadlineFrame[] = [];
    window.debtHeadlineFrames = frames;
    new MutationObserver(() => {
      const amount = document.querySelector('[data-testid="national-debt-outstanding"]');
      if (!amount) return;
      const frame = {
        amount: amount.textContent?.replace(/\s+/g, ' ').trim() ?? '',
        visible: amount.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
      };
      const previous = frames.at(-1);
      if (frame.amount !== previous?.amount || frame.visible !== previous.visible) frames.push(frame);
    }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true });
  });
  await page.goto('/debt');
  const expected = 'KES 13.10T';
  await expect(page.getByTestId('national-debt-outstanding')).toHaveText(expected);
  await expect(page.locator('time[datetime="2026-06-30"]').filter({ visible: true })).toHaveText('30 June 2026');
  await expect(page.getByText('Live national debt counter', { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => window.debtHeadlineFrames)).toEqual([
    { amount: expected, visible: true },
  ]);

  const receipt = page.getByRole('button', { name: /source.*published public debt/i });
  await receipt.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Published public debt' });
  await expect(sheet).toContainText('KES 13,097,471,100,000');
  await expect(sheet).toContainText('Reporting date 30 June 2026');
  await expect(sheet.getByRole('link', { name: 'Statistical Bulletin, June 2026 · PDF page 56' }))
    .toHaveAttribute('href', JUNE_2026_DEBT_HEADLINE.observation.source.url + '#page=56');
  await page.keyboard.press('Escape');
  await expect(receipt).toBeFocused();
});

test('an unavailable headline does not become the register or a guessed date', async ({ page }) => {
  await page.route('**/api/v1/debt/headline', route => route.fulfill({ json: { status: 'no_data', observation: null } }));
  await page.route('**/api/v1/debt/national', route => route.fulfill({ json: {
    ...nationalObservation,
    last_updated: '2026-08-15T00:00:00',
    data: { ...nationalObservation.data, total_outstanding: null, total_debt: 12_000_000_000_000 },
  } }));
  await page.goto('/debt');
  await expect(page.getByTestId('national-debt-outstanding')).toHaveText('Debt total unavailable');
});

test('shows the common reporting date only when every outstanding row supports it', async ({ page }) => {
  let secondPeriod = '2026-06-30';
  const outstanding = (period: string) => ({
    status: 'qualified',
    source_url: 'https://www.treasury.go.ke/synthetic-register.pdf',
    identity: {
      measure: 'outstanding', geography: 'KEN', period, unit: 'KES', basis: 'actual',
      dimensions: { debt_category: 'domestic_bonds' },
    },
  });
  await page.route('**/api/v1/debt/national', route => route.fulfill({ json: {
    ...nationalObservation,
    last_updated: '2026-11-20',
    data: {
      ...nationalObservation.data,
      categories: {
        domestic_bonds: { loan_count: 2, total_outstanding: nationalObservation.data.total_outstanding },
      },
      figure_qualifications: { loans: {
        '1': { outstanding: outstanding('2026-06-30') },
        '2': { outstanding: outstanding(secondPeriod) },
      } },
    },
  } }));
  await page.goto('/debt');
  await expect(page.getByText('Reporting date 30 June 2026', { exact: true }).filter({ visible: true })).toBeVisible();

  secondPeriod = '2026-05-31';
  await page.reload();
  await expect(page.getByText('The records have different reporting dates.', { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(page.getByTestId('national-debt-outstanding')).toHaveText('KES 13.10T');
  await expect(page.getByText('Reporting date 30 June 2026', { exact: true }).filter({ visible: true })).toHaveCount(0);
});

test('a failed debt snapshot can be retried without a substitute figure', async ({ page }) => {
  let available = false;
  await page.route('**/api/v1/debt/headline', route => available
    ? route.fulfill({ json: JUNE_2026_DEBT_HEADLINE })
    : route.fulfill({ status: 503, json: { status: 'unavailable' } }));
  await page.goto('/debt');
  await expect(page.getByTestId('national-debt-outstanding')).toHaveText('Debt total unavailable');
  available = true;
  await page.getByRole('button', { name: 'Retry fetch' }).click();
  await expect(page.getByTestId('national-debt-outstanding')).toHaveText('KES 13.10T');
});

test('WEO debt-to-GDP history keeps gaps and the exact release citation', async ({ page }) => {
  let history = debtGdpHistory;
  await page.setViewportSize({ width: 360, height: 780 });
  await page.route('**/api/v1/debt/national', route => route.fulfill({ json: {
    ...nationalObservation,
    data: {
      ...nationalObservation.data,
      debt_to_gdp_ratio: 71.3,
      debt_to_gdp_vintage: debtGdpHistory.acquired_at,
      debt_to_gdp_history: history,
    },
  } }));
  await page.goto('/debt');

  const section = page.getByRole('region', { name: 'Debt-to-GDP', exact: true });
  const chart = section.getByRole('img', { name: 'Observed annual debt-to-GDP' });
  await expect(chart).toBeVisible();
  // A missing 2023 starts a fresh path segment at 2024 rather than drawing
  // through the missing year. The first, isolated observation has its own dot.
  await expect(chart.locator('path')).toHaveAttribute('d', /^M[^ ]+ M[^ ]+ L[^ ]+$/);
  await expect(section.getByRole('link', { name: 'October 2026 IMF workbook' }))
    .toHaveAttribute('href', debtGdpHistory.release.url);
  expect(await section.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThan(2);

  const disclosure = section.getByText('Read chart data', { exact: true });
  expect((await disclosure.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await disclosure.focus();
  await disclosure.press('Enter');
  const table = section.getByRole('table', { name: 'Observed annual debt-to-GDP' });
  await expect(table.getByRole('row', { name: '2023 Not published' })).toBeVisible();
  await expect(table.getByRole('row', { name: '2025 71.3%' })).toBeVisible();
  await expect(table.getByRole('row', { name: /2026/ })).toHaveCount(0);
  await disclosure.press('Enter');
  await expect(table).toBeHidden();

  history = { ...debtGdpHistory, acquired_at: '2027-02-03T12:00:00+00:00' };
  await page.reload();
  await expect(section).toContainText('71.3%');
  await expect(chart).toHaveCount(0);
});

test('national debt page shows key stats and charts', async ({ page }) => {
  await page.goto('/debt');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText("Kenya's National Debt");
  const ratio = page.getByRole('region', { name: 'Debt-to-GDP', exact: true });
  await expect(ratio).toContainText('60.0%');
  await expect(ratio).toContainText('IMF World Economic Outlook');
  await expect(ratio).toContainText('Reference year: 2025');
  await expect(ratio.getByRole('link', { name: 'IMF World Economic Outlook · GGXWDG_NGDP' }))
    .toHaveAttribute('href', 'https://www.imf.org/external/datamapper/GGXWDG_NGDP@WEO/KEN');
  const help = ratio.getByRole('button', { name: /^What is / });
  await expect(help).toBeVisible();
  const box = await help.boundingBox();
  expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
  await expect(ratio.getByRole('img')).toHaveCount(0);
  const cost = page.getByRole('figure', { name: 'The cost of debt over time', exact: true });
  await expect(cost).toBeVisible();
  expect(await cost.evaluate(node => node.nextElementSibling?.id)).toBe('debt-to-gdp');
  await expect(page.getByText('Not assessed', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'The cost of debt over time' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Debt repayments in KES by fiscal year' })).toBeVisible();
});

test('the KES 100 comparison uses the synthetic fiscal-summary ratio and its qualified spending split', async ({ page }) => {
  await page.goto('/debt');
  await expect(page.getByRole('heading', { name: 'For every KES 100 collected' })).toBeVisible();
  await expect(page.getByTestId('debt-headline-kes')).toHaveText('50');
  await expect(page.getByText(/Debt service takes about/i)).toBeVisible();
  await expect(page.getByText('Collected in taxes and fees', { exact: true })).toBeVisible();
  await expect(page.getByText(/Spending per KES 100 of revenue: 150\.0/i)).toBeVisible();
  await expect(page.getByText(/The 50\.0 above 100 is financed by A-i-A \(20\.0\), grants \(5\.0\), net borrowing \(25\.0\)/i)).toBeVisible();
});

test('debt page exposes a methodology disclosure with the total-debt-service calculation', async ({ page }) => {
  await page.goto('/debt');
  const summary = page.getByText('How this is calculated', { exact: true });
  await summary.click();
  const disclosure = summary.locator('..');
  await expect(disclosure).toContainText('50');
  await expect(disclosure).toContainText(/interest|principal/i);
  await expect(disclosure).toContainText(/Different official debt-service measures/i);
});

test('debt page does not undermine the headline with discouraging copy', async ({ page }) => {
  await page.goto('/debt');
  // Establish that the card actually rendered before testing absent wording.
  await expect(page.getByTestId('debt-headline-kes')).toHaveText('50');
  for (const text of [/actual number is higher/i, /real number is higher/i, /this number is incomplete/i]) {
    await expect(page.getByText(text)).toHaveCount(0);
  }
});

test('debt page source line names the ratio inputs explicitly', async ({ page }) => {
  await page.goto('/debt');
  await expect(page.getByText(/Uses tax & non-tax revenue; debt figure includes total debt service/i)).toContainText('(interest + principal redemptions)');
  await expect(page.getByText(/FY 2025\/26 debt service is from Synthetic local fixture/))
    .toContainText('Synthetic browser fiscal framework (p. 1)');
});

test.describe('debt composition and lender groups', () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 820 }, reducedMotion: 'reduce' });

  test('shows both rings, all seven keyed instruments and their full lender details', async ({ page }) => {
    await page.route('**/api/v1/debt/national', route => route.fulfill({ json: {
      ...nationalObservation,
      data: { ...nationalObservation.data, categories: lenderGroups },
    } }));
    await page.goto('/debt');
    const section = page.getByRole('region', { name: 'Who Kenya owes' });
    await expect(section.getByText('Domestic lenders hold more than half of the debt shown (55%).')).toBeVisible();
    const breakdown = section.getByRole('list', { name: 'Breakdown by instrument' });
    const categories = breakdown.getByRole('button');
    const donut = section.locator('[data-debt-donut]');
    const bar = section.locator('[data-instrument-share-bar]');
    await expect(donut.locator('[data-outer-ring] circle')).toHaveCount(3);
    await expect(donut.locator('[data-inner-ring] circle')).toHaveCount(7);
    await expect(donut.locator('[data-donut-center]')).toContainText('KES 13.00T');
    await expect(donut.locator('[data-donut-center]')).toContainText('7 categories');
    await expect(categories).toHaveCount(7);
    await expect(categories.first()).toContainText('Domestic bonds');
    const order = (locator: typeof bar) => locator.evaluateAll(elements => elements.map(el => el.getAttribute('data-key')));
    expect(await order(bar.locator('[data-key]'))).toEqual(await order(breakdown.locator('[data-key]')));
    expect(await order(donut.locator('[data-inner-ring] [data-key]'))).toEqual(await order(bar.locator('[data-key]')));
    const colors = await bar.locator('[data-key]').evaluateAll(elements =>
      elements.map(el => getComputedStyle(el).backgroundColor));
    expect(new Set(colors).size).toBe(7);

    const multilaterals = section.getByRole('button', { name: /World Bank and other multilaterals/ });
    const bonds = bar.locator('[data-key="domestic_bonds"]');
    const originalFill = await bonds.evaluate(segment => getComputedStyle(segment).backgroundColor);
    await multilaterals.focus();
    await page.keyboard.press('Enter');
    await expect(multilaterals).toHaveAttribute('aria-expanded', 'true');
    await expect(bar.locator('[data-key="external_multilateral"]')).toHaveAttribute('data-muted', 'false');
    await expect(bonds).toHaveAttribute('data-muted', 'true');
    await expect(bonds).toHaveCSS('opacity', '1');
    await expect(bonds).not.toHaveCSS('background-color', originalFill);
    await expect(section.getByText('World Bank International Development Association', { exact: true })).toBeVisible();
    await expect(section.getByText('Synthetic ninth named lender with an intentionally long full name', { exact: true })).toBeVisible();
    const tail = section.getByText('Other lenders (4 reported)', { exact: true }).locator('..');
    await expect(tail).toContainText('KES 400,000,000,000');
    await page.keyboard.press('Space');
    await expect(multilaterals).toHaveAttribute('aria-expanded', 'false');

    const unclassified = section.getByRole('button', { name: /Future External Lenders/ });
    await expect(unclassified).toContainText('Lender type unclassified');
    await unclassified.tap();
    await expect(section.getByText('Individual lenders are unavailable for this group.')).toBeVisible();
    await expect(section.getByText(/Shares use the KES 13\.00T total of the lender groups shown/)).toBeVisible();
    await expect(section.getByRole('button', { name: /pending bills/i })).toHaveCount(0);
  });

  test('reads the same slice by tapping the rings or using the keyboard controls', async ({ page }) => {
    await page.route('**/api/v1/debt/national', route => route.fulfill({ json: {
      ...nationalObservation,
      data: { ...nationalObservation.data, categories: lenderGroups },
    } }));
    await page.goto('/debt');
    const section = page.getByRole('region', { name: 'Who Kenya owes' });
    const donut = section.locator('[data-debt-donut]');
    const center = donut.locator('[data-donut-center]');
    await expect(center).toContainText('Register total');
    await expect(center).toContainText('KES 13.00T');
    await expect(page.getByTestId('national-debt-outstanding')).toHaveText('KES 13.10T');
    const bounds = (await donut.boundingBox())!;
    const outer = { x: bounds.width * (0.5 + 124 / 280), y: bounds.height / 2 };
    const inner = { x: bounds.width * (0.5 + 94 / 280), y: bounds.height / 2 };
    await donut.tap({ position: outer });
    await expect(center).toContainText('KES 7.15T');
    await donut.tap({ position: outer });
    await expect(center).toContainText('Register total');
    const domestic = section.getByRole('button', { name: /^Domestic ·/ });
    await domestic.focus();
    await page.keyboard.press('Enter');
    await expect(domestic).toHaveAttribute('aria-pressed', 'true');
    await expect(center).toContainText('KES 7.15T');
    await page.keyboard.press('Escape');
    await expect(center).toContainText('Register total');

    const bonds = section.getByRole('button', { name: /^Domestic bonds/ });
    await donut.tap({ position: inner });
    await expect(center).toContainText('KES 6.02T');
    await expect(bonds).toHaveAttribute('aria-expanded', 'true');
    await donut.tap({ position: inner });
    await expect(bonds).toHaveAttribute('aria-expanded', 'false');
    await bonds.focus();
    await page.keyboard.press('Enter');
    await expect(center).toContainText('KES 6.02T');
    await page.keyboard.press('Escape');
    await expect(center).toContainText('Register total');
    await expect(bonds).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  });
});

test('previews the lender type and keyed instrument when hovering the chart', async ({ page }) => {
  await page.route('**/api/v1/debt/national', route => route.fulfill({ json: {
    ...nationalObservation, data: { ...nationalObservation.data, categories: lenderGroups },
  } }));
  await page.goto('/debt');
  const section = page.getByRole('region', { name: 'Who Kenya owes' });
  const donut = section.locator('[data-debt-donut]');
  const center = donut.locator('[data-donut-center]');
  await expect(center).toContainText('Register total');
  await donut.scrollIntoViewIfNeeded();
  const bounds = (await donut.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width * (0.5 + 124 / 280), bounds.y + bounds.height / 2);
  await expect(center).toContainText('Domestic');
  await expect(center).toContainText('KES 7.15T');
  await page.mouse.move(bounds.x + bounds.width * (0.5 + 94 / 280), bounds.y + bounds.height / 2);
  await expect(center).toContainText('Instrument 1');
  await expect(center).toContainText('KES 6.02T');
  await section.locator('[data-instrument-share-bar] [data-key="external_multilateral"]').hover();
  await expect(center).toContainText('Instrument 3');
  await expect(center).toContainText('KES 3.40T');
  const readout = section.locator('[data-composition-preview]');
  await expect(readout).toContainText('World Bank and other multilaterals');
  await expect(readout).toContainText('KES 3.40T · 26%');
  await section.getByRole('heading', { name: 'Breakdown by instrument' }).hover();
  await expect(center).toContainText('Register total');
  await expect(center).toContainText('7 categories');
  await expect(readout).toHaveCount(0);
});

test('keeps a numbered key and a full long instrument name readable on a phone', async ({ page }) => {
  const longKey = 'synthetic_debt_instrument_with_a_very_long_published_name_and_a_precise_scope';
  await page.route('**/api/v1/debt/national', route => route.fulfill({ json: {
    ...nationalObservation,
    data: { ...nationalObservation.data, categories: {
      domestic_bonds: { total_outstanding: 74 },
      [longKey]: { total_outstanding: 26 },
    } },
  } }));
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/debt');
  const section = page.getByRole('region', { name: 'Who Kenya owes' });
  const segment = section.locator(`[data-instrument-share-bar] [data-key="${longKey}"]`);
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 780 });
    await expect(segment.locator('> span')).toBeVisible();
    await expect(segment.getByText(/26%/)).toBeHidden();
    await segment.hover();
    const readout = section.locator('[data-composition-preview]');
    await expect(readout).toContainText('Synthetic Debt Instrument With A Very Long Published Name And A Precise Scope');
    await expect(readout).toContainText('KES 26 · 26%');
    const position = await readout.evaluate(el => {
      const bounds = el.getBoundingClientRect();
      return { left: bounds.left, right: bounds.right, width: el.clientWidth, scroll: el.scrollWidth };
    });
    expect(position.left).toBeGreaterThanOrEqual(0);
    expect(position.right).toBeLessThanOrEqual(width);
    expect(position.scroll).toEqual(position.width);
  }
});

test('gives separate commercial loans and Eurobonds their own labels when both are reported', async ({ page }) => {
  await page.route('**/api/v1/debt/national', route => route.fulfill({ json: {
    ...nationalObservation,
    data: { ...nationalObservation.data, categories: {
      external_commercial: { total_outstanding: 160 },
      external_eurobond: { total_outstanding: 40 },
    } },
  } }));
  await page.goto('/debt');
  const section = page.getByRole('region', { name: 'Who Kenya owes' });
  await expect(section.getByRole('button', { name: /^Commercial loans/ })).toBeVisible();
  await expect(section.getByRole('button', { name: /^Eurobonds/ })).toBeVisible();
  await expect(section.getByRole('button', { name: /Eurobonds and commercial loans/ })).toHaveCount(0);
});

test('discloses the basis of principal-only amounts and keeps small positive shares legible', async ({ page }) => {
  await page.route('**/api/v1/debt/national', route => route.fulfill({ json: {
    ...nationalObservation,
    data: { ...nationalObservation.data, categories: {
      domestic_bonds: { total_outstanding: 9980 },
      future_external_lenders: {
        total_principal: 20,
        items: [{ lender: 'Synthetic lender with a zero balance', outstanding: 0 }],
        other_lender_count: 3,
        items_truncated: true,
      },
    } },
  } }));
  await page.goto('/debt');
  const section = page.getByRole('region', { name: 'Who Kenya owes' });
  await expect(section.getByText('The largest group is Domestic bonds, with 99.8% of the amounts shown.')).toBeVisible();
  await expect(section.getByText('Groups labeled original principal use the loan amount originally recorded.')).toBeVisible();
  await expect(section.getByText(/Shares use the KES 10,000 total of the amounts shown/)).toBeVisible();
  await expect(section.locator('[data-donut-center]')).toContainText('Total shown');
  const smallSegment = section.locator('[data-instrument-share-bar] [data-key="future_external_lenders"]');
  expect(await smallSegment.evaluate(el =>
    el.getBoundingClientRect().width / el.parentElement!.getBoundingClientRect().width)).toBeCloseTo(0.002, 3);
  await expect(smallSegment.locator('> span')).toBeHidden();
  const small = section.getByRole('button', { name: /Future External Lenders/ });
  await expect(small).toContainText('0.2% · Lender type unclassified · Original principal');
  await small.click();
  await expect(section.getByText('Synthetic lender with a zero balance').locator('..')).toContainText('KES 0');
  await expect(section.getByText('Other lenders (3 reported)').locator('..')).toContainText('Amount unavailable');
});

const loanRateSource = { title: 'Synthetic CBK rates', url: 'https://example.test/rates', as_of: '2026-10-15' };
const registerRow = (id: number, lender: string, lender_type: string, outstanding_numeric: number, fields = {}) => ({
  record_id: id,
  lender,
  lender_type,
  outstanding_numeric,
  interest_rate_pct: null as number | null,
  annual_service_cost: null as number | null,
  maturity_date: '',
  ...fields,
});
const longLender = 'Multilateral (Eastern and Southern African Trade and Development Bank)';
const loanRows = [
  registerRow(201, 'Domestic Treasury Bonds', 'domestic_bonds', 600e9, {
    reporting_date: '2026-06-30',
    interest_rate_pct: 13.46,
    interest_rate_basis: 'coupon_weighted_average',
    interest_rate_label: 'Published reference covers 57% of the bond stock.',
    interest_rate_source: loanRateSource,
    annual_service_basis: 'modelled',
    annual_service_cost: 60e9,
    annual_service_label: 'Estimated from the outstanding balance and published rate.',
    qualifications: {
      interest_rate: {
        status: 'conflicting', reason: 'conflicting_reporting_dates', publisher: 'Synthetic Central Bank',
        source_url: loanRateSource.url, source_kind: 'document',
        identity: { measure: 'interest_rate', geography: 'national', period: '2026', unit: 'percent', basis: 'actual' },
      },
    },
  }),
  registerRow(202, longLender, 'external_multilateral', 500e9, {
    annual_service_basis: 'published', annual_service_cost: 70e9, annual_service_label: 'Interest paid in 2024',
    maturity_date: '2044-12-31',
  }),
  registerRow(203, 'Commercial Bank label only', 'domestic_overdraft', 400e9),
  registerRow(204, 'Bilateral external test', 'external_bilateral', 300e9),
  registerRow(205, 'Domestic Treasury Bills', 'domestic_bills', 200e9, {
    interest_rate_pct: 8.75, interest_rate_basis: 'auction_yield', interest_rate_source: loanRateSource,
  }),
  registerRow(206, 'External Commercial Bank', 'external_commercial', 100e9, {
    interest_rate_pct: 99, interest_rate_basis: 'auction_yield',
    annual_service_basis: 'published', annual_service_cost: 0, annual_service_label: 'Interest paid in 2024',
  }),
  registerRow(207, 'Other Domestic Debt', 'other', 90e9),
  ...Array.from({ length: 4 }, (_, index) => registerRow(208 + index, `Bilateral fixture ${index}`, 'external_bilateral', 80e9 - index)),
  registerRow(212, 'Multilateral lender beyond initial list', 'external_multilateral', 50e9),
];

test('loan register searches matching groups over the full collection and retains readable mobile cards', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 840 });
  await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
  await page.route('**/api/v1/debt/loans', route => route.fulfill({ json: { loans: loanRows } }));
  await page.goto('/debt#loan-register');

  const register = page.getByRole('region', { name: 'The full loan register' });
  const cards = register.getByRole('list', { name: 'The full loan register' }).getByRole('listitem');
  await expect(register.getByRole('status')).toHaveText('Showing 10 of 12 matching lines');
  await expect(cards).toHaveCount(10);
  await expect(cards.first().locator('time:visible')).toHaveText('30 June 2026');
  const name = cards.nth(1).getByText(longLender, { exact: true });
  expect(await name.evaluate(element => element.getBoundingClientRect().height > parseFloat(getComputedStyle(element).lineHeight) * 1.5)).toBe(true);
  await expect(register.getByRole('table')).toHaveCount(0);

  const showAll = register.getByRole('button', { name: 'Show all 12 matching lines' });
  await showAll.click();
  await expect(cards).toHaveCount(12);
  const showFirst = register.getByRole('button', { name: 'Show the first 10 lines' });
  await expect(showFirst).toHaveAttribute('aria-expanded', 'true');
  await showFirst.click();

  const search = register.getByRole('searchbox', { name: 'Search lender names' });
  await search.fill('   BEYOND   INITIAL  ');
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('Multilateral lender beyond initial list');

  const domestic = register.getByRole('button', { name: 'Domestic', exact: true });
  await domestic.click();
  await expect(domestic).toHaveAttribute('aria-pressed', 'true');
  await expect(register.getByText('No register lines match these filters.')).toBeVisible();
  await register.getByRole('button', { name: 'Clear search and filter' }).click();
  await expect(search).toBeFocused();
  await expect(register.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(cards.getByText('Other Domestic Debt', { exact: true })).toBeVisible();

  await domestic.click();
  await expect(cards).toHaveCount(3);
  await expect(cards.getByText('Other Domestic Debt', { exact: true })).toHaveCount(0);
  await expect(cards.getByText('Commercial Bank label only', { exact: true })).toBeVisible();
  for (const [group, count] of [['Multilateral', 2], ['Bilateral', 5], ['Commercial', 1]] as const) {
    await register.getByRole('button', { name: group, exact: true }).click();
    await expect(cards).toHaveCount(count);
  }
  expect(await register.evaluate(element => element.scrollWidth)).toBe(await register.evaluate(element => element.clientWidth));
});

test('loan register sorts the table and keeps published reference rates, absences and evidence distinct', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 840 });
  await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
  await page.route('**/api/v1/debt/loans', route => route.fulfill({ json: { loans: loanRows.slice(0, 7).reverse() } }));
  await page.goto('/debt#loan-register');

  const register = page.getByRole('region', { name: 'The full loan register' });
  const table = register.getByRole('table');
  const rows = table.getByRole('row').filter({ has: page.getByRole('cell') });
  await expect(rows.first()).toContainText('Domestic Treasury Bonds');
  await expect(rows.first().locator('time:visible')).toHaveAttribute('datetime', '2026-06-30');
  await expect(rows.first().getByRole('cell', { name: 'Date unavailable' })).toBeVisible();
  await expect(table.getByRole('columnheader', { name: 'Outstanding' })).toHaveAttribute('aria-sort', 'descending');

  const sort = register.getByRole('combobox', { name: 'Sort by' });
  await sort.selectOption('rate');
  await expect(table.getByRole('columnheader', { name: 'Interest rate', exact: true })).toHaveAttribute('aria-sort', 'descending');
  await expect(rows.first()).toContainText('13.46%');
  await expect(rows.first()).toContainText('Conflicting evidence');
  await expect(rows.nth(1)).toContainText('91-day Treasury bill yield');
  const misleadingRate = rows.filter({ hasText: 'External Commercial Bank' });
  await expect(misleadingRate.getByRole('cell', { name: 'Not published', exact: true })).toBeVisible();
  await expect(misleadingRate.getByText('99.00%')).toHaveCount(0);
  await expect(misleadingRate.getByRole('cell', { name: 'KES 0 Paid 2024' })).toBeVisible();
  await expect(rows.first().getByRole('link', { name: 'Weighted coupon average' })).toHaveAttribute('href', 'https://example.test/rates');

  const source = rows.first().getByRole('button', { name: /Synthetic Central Bank.*Domestic Treasury Bonds/ });
  await source.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Where this figure comes from' });
  await expect(dialog.getByText('Reporting date', { exact: true })).toBeVisible();
  await expect(dialog.locator('time')).toHaveText('30 June 2026');
  await expect(dialog.getByText('Published reference covers 57% of the bond stock.')).toBeVisible();
  await expect(dialog.getByText('Rate source date 2026-10-15.')).toBeVisible();
  await expect(dialog.getByText('Estimated from the outstanding balance and published rate.')).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Observation evidence details' })).toHaveAttribute('href', '/sources/figures/loans/201');
  await dialog.press('Escape');
  await expect(source).toBeFocused();

  await sort.selectOption('service');
  await expect(table.getByRole('columnheader', { name: 'Annual interest' })).toHaveAttribute('aria-sort', 'descending');
  await expect(rows.first()).toContainText('Paid 2024');
  await expect(rows.first()).toContainText('2044-12-31');
  await expect(rows.nth(1)).toContainText('Modelled');
  await expect(rows.nth(2)).toContainText('External Commercial Bank');
  await expect(rows.last().getByRole('cell', { name: 'Date unavailable', exact: true })).toBeVisible();
});

test.describe('Loan register evidence on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 820 } });

  test('discloses a paid interest year and a row-specific missing rate by touch', async ({ page }) => {
    await page.clock.setFixedTime(Date.now() + 2 * 60 * 60 * 1000);
    await page.route('**/api/v1/debt/loans', route => route.fulfill({ json: {
      loans: [{
        ...loanRows[5],
        interest_rate_absent_reason: 'The source publishes only interest paid for this commercial lender.',
      }],
    } }));
    await page.goto('/debt#loan-register');
    const register = page.getByRole('region', { name: 'The full loan register' });
    const row = register.getByRole('listitem');
    await expect(row.getByText('KES 0', { exact: true })).toBeVisible();
    await expect(row.getByText('Paid 2024', { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(row.getByText('99.00%')).toHaveCount(0);
    const receipt = row.getByRole('button', { name: /Evidence for External Commercial Bank/ });
    await receipt.tap();
    const sheet = page.getByRole('dialog', { name: 'Where this figure comes from' });
    await expect(sheet.getByText('The source publishes only interest paid for this commercial lender.')).toBeVisible();
    await expect(sheet.getByText('Paid 2024', { exact: true })).toBeVisible();
    await expect(sheet.getByText('Interest paid in 2024', { exact: true })).toBeVisible();
    await expect(sheet.getByText('99.00%')).toHaveCount(0);
    await sheet.getByRole('button', { name: 'Close' }).tap();
    await expect(sheet).toBeHidden();
    await expect(receipt).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  });
});

test('the loan register refreshes and retries independently of the debt headline', async ({ page }) => {
  await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
  let release!: () => void;
  const waitForRelease = new Promise<void>(resolve => { release = resolve; });
  let available = false;
  const requests = { overview: 0, timeline: 0, headline: 0 };
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/v1/debt/national') requests.overview += 1;
    if (path === '/api/v1/debt/timeline') requests.timeline += 1;
    if (path === '/api/v1/debt/headline') requests.headline += 1;
  });
  await page.route('**/api/v1/debt/loans', async route => {
    await waitForRelease;
    if (available) await route.fulfill({ json: { loans: [] } });
    else await route.fulfill({ status: 503, json: { status: 'unavailable' } });
  });
  await page.goto('/debt#loan-register');
  const register = page.getByRole('region', { name: 'The full loan register' });
  await expect(page.getByTestId('national-debt-outstanding')).toHaveText('KES 13.10T');
  // The loopback API prefetches an empty register. Retain that last response
  // during a failed background refetch, and retry without fetching the page again.
  await expect(register.getByText('No loan register records are available.')).toBeVisible();
  await expect(register.getByRole('alert')).toHaveCount(0);
  release();
  await expect(register.getByRole('alert')).toHaveText('The loan register could not be refreshed. Showing the last available result.');
  await expect(register.getByText('No loan register records are available.')).toBeVisible();
  const before = { ...requests };

  available = true;
  await register.getByRole('button', { name: 'Try again' }).click();
  await expect(register.getByText('No loan register records are available.')).toBeVisible();
  await expect(register.getByRole('alert')).toHaveCount(0);
  await expect(page.getByTestId('national-debt-outstanding')).toHaveText('KES 13.10T');
  expect(requests).toEqual(before);
});

test('a direct loan-register link works while the debt overview is unavailable', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 840 });
  await page.clock.setFixedTime(Date.now() + 2 * 60 * 60 * 1000);
  await page.route('**/api/v1/debt/national', route =>
    route.fulfill({ status: 503, json: { status: 'unavailable' } })
  );
  await page.route('**/api/v1/debt/loans', route =>
    route.fulfill({ json: { loans: loanRows.slice(0, 2), total_loans: 2 } })
  );

  await page.goto('/debt#loan-register');
  const register = page.getByRole('region', { name: 'The full loan register' });
  const title = register.getByRole('heading', { name: 'The full loan register' });
  await expect(page.getByText('Some debt records or historical figures are temporarily unavailable.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry fetch' })).toBeEnabled();
  await expect(page.getByTestId('national-debt-outstanding')).toHaveText('KES 13.10T');
  await expect(title).toBeInViewport();
  const cards = register.getByRole('list', { name: 'The full loan register' });
  await expect(cards.getByText(longLender, { exact: true })).toBeVisible();
  await expect(cards.getByText('KES 500.0B')).toBeVisible();

  await register.getByRole('button', { name: /Synthetic Central Bank.*Domestic Treasury Bonds/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Where this figure comes from' });
  await expect(dialog.getByRole('link', { name: 'Observation evidence details' })).toHaveAttribute('href', '/sources/figures/loans/201');
  await dialog.press('Escape');

  for (const width of [360, 390, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 840 });
    await expect(register).toBeVisible();
    expect(await register.evaluate(element => element.scrollWidth)).toBe(await register.evaluate(element => element.clientWidth));
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});

test('register data missing from a successful HTTP body is unavailable and can be retried independently', async ({ page }) => {
  await page.clock.setFixedTime(Date.now() + 2 * 60 * 60 * 1000);
  let registerRecovered = false;
  await page.route('**/api/v1/debt/national', route =>
    route.fulfill({ status: 503, json: { status: 'unavailable' } })
  );
  await page.route('**/api/v1/debt/loans', route =>
    route.fulfill({ json: registerRecovered ? { loans: [] } : { loans: null } })
  );

  await page.goto('/debt#loan-register');
  const register = page.getByRole('region', { name: 'The full loan register' });
  await expect(page.getByText('Some debt records or historical figures are temporarily unavailable.')).toBeVisible();
  await expect(register.getByRole('alert')).toHaveText('The loan register could not be loaded.');
  await expect(register.getByRole('searchbox')).toHaveCount(0);

  registerRecovered = true;
  await register.getByRole('button', { name: 'Try again' }).click();
  await expect(register.getByText('No loan register records are available.')).toBeVisible();
  await expect(register.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('Some debt records or historical figures are temporarily unavailable.')).toBeVisible();
  await expect(page.getByTestId('national-debt-outstanding')).toHaveText('KES 13.10T');
});
