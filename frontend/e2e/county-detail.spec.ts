/**
 * County Detail (/counties/[id])
 *
 * Guards against regressions surfaced between v1.1.0–v1.1.2:
 *   - AuditTab crash (`audit.findings is not iterable`)
 *   - Budget & Debt tab landing on the footer instead of tab bar
 *   - Follow the Money showing "no data for this period"
 *   - /counties/[id] taking 5 s cold due to compounded SSR timeouts
 */
import { expect, test } from '@playwright/test';
import type { AccountabilityScorecard, GradeFactor } from '../types';
import { fmtKES } from '../app/counties/[id]/shared';
import { countyTabs, waitForAppReady } from './utils/selectors';
import { fetchBrowserFixture } from './utils/browserFixtureResponse';

const COUNTY_ID = '001'; // Nairobi — widest data coverage across FYs

test('uses the same audit total on both tabs and labels the matched budget year', async ({ page, request }) => {
  await page.setViewportSize({ width: 360, height: 820 });
  const path = `/api/v1/counties/${COUNTY_ID}`;
  const [countyResponse, scoreResponse] = await Promise.all([
    fetchBrowserFixture(() => request.get(`${path}/comprehensive`)),
    fetchBrowserFixture(() => request.get(`${path}/accountability`)),
  ]);
  const county = await countyResponse.json();
  const score: AccountabilityScorecard = await scoreResponse.json();
  expect(score.total_flagged_amount).toBeGreaterThan(0);
  expect(county.audit.total_amount_involved).toBe(score.total_flagged_amount);
  expect(score.budget_allocation).toBe(county.budget.total_allocated);
  expect(score.flagged_budget_period).toBeTruthy();
  expect(score.flagged_budget_period).toBe(score.budget_period);

  await page.goto(`/counties/${COUNTY_ID}?tab=audit`);
  const auditTab = page.getByRole('tabpanel', { name: 'Audit', exact: true });
  const total = fmtKES(score.total_flagged_amount);
  const auditTotal = auditTab.getByText('Amounts stated in findings', { exact: true }).locator('..');
  await expect(auditTotal.getByText(total, { exact: true })).toBeVisible();
  await expect(auditTab.getByText(/^open$/i)).toHaveCount(0);
  await expect(auditTab.getByRole('group', { name: 'Findings by category' })).toHaveCount(0);

  await countyTabs.accountability(page).click();
  const scoreTab = page.getByRole('tabpanel', { name: 'Score', exact: true });
  const scoreTotal = scoreTab.getByText('Total Flagged', { exact: true }).locator('../..');
  await expect(scoreTotal.getByText(total, { exact: true })).toBeVisible();
  const share = `${score.flagged_pct_of_budget?.toFixed(2)}%`;
  const budget = fmtKES(score.budget_allocation);
  await expect(scoreTotal.getByText(`${score.flagged_budget_period} findings: ${share} of the ${budget} allocation for that period`, { exact: true })).toBeVisible();
});

test('an unknown county link offers the closest county and public navigation', async ({ page, request }) => {
  await page.setViewportSize({ width: 360, height: 820 });
  const missing = await request.get('/api/v1/counties/nairoby/comprehensive');
  expect(missing.status()).toBe(404);
  const metadata = await request.get('/counties/nairoby', { headers: { 'User-Agent': 'Twitterbot/1.0' } });
  expect(await metadata.text()).toMatch(/<title>We can’t find that county \| AuditGava<\/title>/);
  await page.goto('/counties/nairoby');
  await expect(page.getByRole('heading', { name: 'We can’t find that county' })).toBeVisible();
  await expect(page).toHaveTitle('We can’t find that county | AuditGava');
  await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
  const suggestion = page.getByRole('link', { name: 'Did you mean Nairobi?' });
  await expect(suggestion).toHaveAttribute('href', '/counties/nairobi');
  await suggestion.press('Enter');
  await expect(page).toHaveURL(/\/counties\/nairobi$/);
  await expect(page.getByRole('heading', { name: 'Nairobi County', exact: true })).toBeVisible();
});

test.describe('/counties/[id] — hero', () => {
  test('renders the county name, KPIs, and shared report card', async ({ page }) => {
    await page.goto(`/counties/${COUNTY_ID}`);
    await waitForAppReady(page);

    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      /Nairobi County|Mombasa County|Kaunti/i
    );

    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toHaveCSS('font-family', /barlow/i);
    const header = heading.locator('xpath=ancestor::header[1]');
    const kpiLabels = ['Budget', 'Execution', 'Total Debt', 'Pending Bills', 'Audit Issues'];
    for (const label of kpiLabels) {
      await expect(
        header.getByText(label, { exact: true }).filter({ visible: true })
      ).toBeVisible({ timeout: 15_000 });
    }

    const report = header.getByRole('region', { name: /County report card/ });
    await expect(report.getByRole('term').filter({ hasText: 'Money management' })).toBeVisible();
    await expect(report.getByRole('link', { name: 'Audit record', exact: true })).toBeVisible();
    await expect(report.getByRole('button', { name: 'What these grades mean' })).toBeVisible();
  });
});

test.describe('/counties/[id] — tabs', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`/counties/${COUNTY_ID}`);
    await waitForAppReady(page);
  });

  test('all five published tabs are clickable and do not throw', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    const tabs = [
      countyTabs.overview,
      countyTabs.followTheMoney,
      countyTabs.budgetDebt,
      countyTabs.auditFindings,
      countyTabs.accountability,
    ];
    for (const tab of tabs) {
      await tab(page).click();
      await page.waitForTimeout(400); // let motion.div transition settle
      // Any tab that throws during render will populate consoleErrors.
    }

    // Regression guard for the v1.1.1 AuditTab crash:
    expect(consoleErrors.filter((e) => /audit\.findings is not iterable/.test(e))).toEqual([]);
    // Broader sanity: no unhandled TypeErrors from any tab
    expect(consoleErrors.filter((e) => /TypeError/.test(e))).toEqual([]);
  });

  for (const width of [768, 1280]) {
    test(`clicking Budget & Debt scrolls to the report start at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 720 });
      await expect(countyTabs.budgetDebt(page)).toBeVisible();
      // Scroll way down first so the footer is in view.
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
      const beforeY = await page.evaluate(() => window.scrollY);

      await countyTabs.budgetDebt(page).click();
      const panel = page.getByRole('tabpanel', { name: 'Budget' });
      await expect(panel.getByRole('heading', { name: /Budget Summary/i })).toBeVisible();
      const sticky = page.getByRole('tablist', { name: 'Explore this county' }).locator('..');
      const banner = page.getByRole('banner');
      await expect.poll(async () => {
        const header = (await banner.boundingBox())!;
        const anchorTop = width === 1280
          ? (await panel.boundingBox())!.y
          : await sticky.evaluate(element => element.previousElementSibling!.getBoundingClientRect().top);
        return Math.abs(anchorTop - (header.y + header.height));
      }).toBeLessThanOrEqual(1);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(beforeY - 100);
    });
  }

  test('Audit Findings tab renders without throwing', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await countyTabs.auditFindings(page).click();

    // If `audit.findings` is undefined again, the tab will throw and this
    // locator will never resolve. Give it enough time to mount.
    await expect(page.getByRole('tabpanel', { name: 'Audit' })).toContainText(
      /Audit Findings|Matokeo ya Ukaguzi|by_severity|Findings/i,
      { timeout: 10_000 }
    );
    expect(errors).toEqual([]);
  });
});

test('county tabs use a sticky 260px rail at desktop widths and stay horizontal below 900px', async ({ page }) => {
  await page.goto(`/counties/${COUNTY_ID}?fy=FY2024%2F25&from=transparency#county-report`);
  const tabs = page.getByRole('tablist', { name: 'Explore this county' });
  const overview = countyTabs.overview(page);
  const score = countyTabs.accountability(page);
  const budget = countyTabs.budgetDebt(page);
  const rail = tabs.locator('../..');
  const panel = page.getByRole('tabpanel', { name: 'Overview' });
  await expect(panel.getByRole('region', { name: '3 things to know' })).toBeVisible();
  for (const width of [360, 390, 768, 899, 900, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 700 });
    const desktop = width >= 900;
    await expect(tabs).toHaveAttribute('aria-orientation', desktop ? 'vertical' : 'horizontal');
    await expect(tabs.getByRole('tab')).toHaveCount(5);
    const bounds = await tabs.getByRole('tab').evaluateAll(items => items.map(item => {
      const { x, y, width, height } = item.getBoundingClientRect();
      return { x, y, width, height };
    }));
    expect(bounds.every(tab => tab.width >= 44 && tab.height >= 44)).toBe(true);
    expect(new Set(bounds.map(({ y }) => y)).size).toBe(desktop ? 5 : 1);
    if (desktop) {
      const railBounds = (await rail.boundingBox())!;
      expect(railBounds.width).toBe(260);
      expect((await panel.boundingBox())!.x).toBeGreaterThan(railBounds.x + railBounds.width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(score).toBeInViewport({ ratio: 0.9 });

  await page.setViewportSize({ width: 1024, height: 620 });
  const beforeHistory = await page.evaluate(() => history.length);
  await overview.focus();
  await page.keyboard.press('ArrowRight');
  await expect(overview).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(score).toBeFocused();
  await expect(score).toBeInViewport({ ratio: 0.9 });
  await expect(overview).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(overview).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(budget).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(budget).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('tabpanel', { name: 'Budget' })).toBeFocused();
  for (const [label, param] of [
    ['Budget', 'budget'], ['Money', 'money'], ['Audit', 'audit'],
    ['Score', 'accountability'], ['Overview', null],
  ] as const) {
    const tab = tabs.getByRole('tab', { name: label, exact: true });
    if (label !== 'Budget') await tab.press('Enter');
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel', { name: label, exact: true })).toBeVisible();
    const target = new URL(page.url());
    expect(target.searchParams.get('tab')).toBe(param);
    expect(target.searchParams.get('fy')).toBe('FY2024/25');
    expect(target.searchParams.get('from')).toBe('transparency');
    expect(target.hash).toBe('#county-report');
    expect(await page.evaluate(() => history.length)).toBe(beforeHistory);
  }
});

test.describe('/counties/[id] — performance budget', () => {
  test('page transitions feel instant on warm cache', async ({ page }) => {
    // Prime the cache with a first visit
    await page.goto(`/counties/${COUNTY_ID}`);
    await waitForAppReady(page);

    // Navigate away + back; the second visit should hit React Query cache.
    await page.goto('/counties');
    await waitForAppReady(page);

    const t0 = Date.now();
    await page.goto(`/counties/${COUNTY_ID}`);
    await waitForAppReady(page);
    const elapsed = Date.now() - t0;

    // Soft perf assertion — warm SSR + hydrated React Query should land
    // well under 3 s even on a slow CI runner. If this fails we know
    // the SSR-timeout regression is back.
    expect(elapsed).toBeLessThan(3_000);
  });
});

test.describe('/counties/[id] — accountability factor layout', () => {
  test.use({ reducedMotion: 'reduce' });

  const impacts = [
    ['major', 'Major'],
    ['moderate', 'Moderate'],
    ['minor', 'Minor'],
  ] as const;

  for (const width of [320, 360]) {
    test(`keeps impact labels on one line with long details at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const factors: GradeFactor[] = impacts.map(([impact, caption], index) => ({
        impact,
        label: `Synthetic ${caption.toLowerCase()} factor`,
        detail: `AuditReconciliationReference2025Edition${index} requires supporting records before this finding can be reconciled.`,
        points: -(index + 1),
      }));
      await page.route(`**/api/v1/counties/${COUNTY_ID}/accountability`, async (route) => {
        const response = await route.fetch();
        expect(response.ok()).toBe(true);
        const scorecard: AccountabilityScorecard = await response.json();
        await route.fulfill({ response, json: { ...scorecard, grade_factors: factors } });
      });

      await page.goto(`/counties/${COUNTY_ID}`);
      await waitForAppReady(page);
      await countyTabs.accountability(page).click();
      await expect(page.getByRole('heading', { name: 'How this grade was calculated' })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);

      for (let index = 0; index < factors.length; index++) {
        const factor = factors[index];
        const detail = page.getByText(factor.detail, { exact: true });
        const row = detail.locator('..');
        await expect(detail).toBeVisible();
        const chip = row.getByText(impacts[index][1], { exact: true });
        const geometry = await chip.evaluate((label) => {
          const description = label.nextElementSibling!;
          const lineCount = (element: Element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            return new Set(Array.from(range.getClientRects(), ({ top }) => Math.round(top))).size;
          };
          const rowBounds = label.parentElement!.getBoundingClientRect();
          const descriptionBounds = description.getBoundingClientRect();
          return {
            labelLines: lineCount(label),
            labelFits: label.scrollWidth <= label.clientWidth,
            detailLines: lineCount(description),
            detailFits: descriptionBounds.right <= rowBounds.right + 1
              && description.scrollWidth <= description.clientWidth,
          };
        });
        expect.soft(geometry.labelLines, `${impacts[index][1]} label at ${width}px`).toBe(1);
        expect.soft(geometry.labelFits).toBe(true);
        expect.soft(geometry.detailLines).toBeGreaterThan(1);
        expect.soft(geometry.detailFits).toBe(true);
      }
    });
  }
});

test('county overview shows the three cited observations and preserves tab focus and query state', async ({ page, request }) => {
  await page.setViewportSize({ width: 360, height: 840 });
  await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
  const path = `/api/v1/counties/${COUNTY_ID}/comprehensive`;
  const response = await request.get(path);
  expect(response.ok()).toBe(true);
  const profile = await response.json();
  const budgetSource = { title: 'Synthetic budget report', publisher: 'Controller of Budget', url: 'https://example.test/budget.pdf' };
  const fiscalYearsPath = '/api/v1/counties/fiscal-years';
  let releaseFiscalYears!: () => void;
  const allowFiscalYears = new Promise<void>(resolve => { releaseFiscalYears = resolve; });
  await page.route(url => url.pathname === fiscalYearsPath, async route => {
    await allowFiscalYears;
    await route.continue();
  });
  const citedProfile = {
    ...profile,
    budget: {
      ...profile.budget, total_allocated: 10e9, total_spent: 7.6e9, utilization_rate: 76,
      fiscal_year: 'FY2024/25', accounting_basis: 'reported_total',
      fiscal_period: { label: 'FY2024/25', start_date: '2024-07-01', end_date: '2025-06-30' },
      sources: [budgetSource],
    },
    debt: {
      ...profile.debt, pending_bills: 860e6, pending_bills_as_at: '2025-06-30',
      pending_bills_source: { title: 'Synthetic pending bills table', publisher: 'Controller of Budget',
        url: 'https://example.test/bills.pdf', table: 'Table 2.10' },
    },
    financial_summary: { ...profile.financial_summary, pending_bills_ratio: 8.6 },
    audit: {
      ...profile.audit, findings_count: 2, by_severity: { critical: 1, warning: 1, info: 0 },
      findings: [
        { id: 801, finding: 'Synthetic serious finding', severity: 'critical', status: 'open', category: 'other',
          source_url: 'https://example.test/audit.pdf#page=3', page_ref: 'p. 3', audit_year: null },
        { id: 802, finding: 'Synthetic warning', severity: 'warning', status: 'open', category: 'other',
          source_url: 'https://example.test/audit.pdf#page=4', page_ref: 'p. 4', audit_year: null },
      ],
    },
  };
  const requestedYears: (string | null)[] = [];
  await page.route(url => url.pathname === path, route => {
    requestedYears.push(new URL(route.request().url()).searchParams.get('fiscal_year'));
    return route.fulfill({ json: citedProfile });
  });
  await page.goto(`/counties/${COUNTY_ID}?fy=2024%2F25&from=transparency#overview`);
  const highlights = page.getByRole('region', { name: '3 things to know' });
  await expect(highlights.getByRole('heading', { level: 3 })).toHaveText([
    'Share of budget spent', 'Unpaid bills', 'Serious audit findings',
  ]);
  await expect(highlights.getByText('8.6% of the FY2024/25 budget, owed to suppliers.')).toBeVisible();
  await expect(highlights.getByText('Of 2 published county audit findings.')).toBeVisible();

  const pendingReceipt = highlights.getByRole('button', { name: /Unpaid bills source and caveat/ });
  await pendingReceipt.click();
  const pending = page.getByRole('dialog', { name: 'Unpaid bills source and caveat' });
  await expect(pending).toBeVisible();
  // The bare year already loaded. Resolve the canonical year list while the sheet is open.
  const fiscalYearsResponse = page.waitForResponse(response => new URL(response.url()).pathname === fiscalYearsPath);
  releaseFiscalYears();
  const fiscalYears = await fiscalYearsResponse;
  expect(fiscalYears.ok()).toBe(true);
  const metadata = await fiscalYears.json();
  expect(metadata.years.map((year: { label: string }) => year.label)).toContain('FY2024/25');
  await expect(pending.getByText(/trade payables at 30 June/)).toBeVisible();
  await expect(pending.getByText(/published budget of KES 10,000,000,000/)).toBeVisible();
  await expect(pending.getByRole('link', { name: 'Synthetic pending bills table' })).toHaveAttribute('href', 'https://example.test/bills.pdf');
  await pending.press('Escape');
  await expect(pendingReceipt).toBeFocused();

  const auditReceipt = highlights.getByRole('button', { name: /Serious audit findings source/ });
  await auditReceipt.click();
  const audit = page.getByRole('dialog', { name: 'Serious audit findings source' });
  await expect(audit.getByText('The audit-year span for this collection is unavailable.')).toBeVisible();
  await expect(audit.getByRole('link', { name: 'Open a cited finding' })).toHaveAttribute('href', 'https://example.test/audit.pdf#page=3');
  await audit.press('Escape');
  await expect(auditReceipt).toBeFocused();

  for (const [label, tab] of [['Money', 'money'], ['Budget', 'budget'], ['Audit', 'audit']]) {
    await highlights.getByRole('button', { name: `See ${label}` }).press('Enter');
    const target = page.getByRole('tab', { name: label, exact: true });
    await expect(target).toBeFocused();
    await expect(target).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => {
      const current = new URL(page.url());
      return [current.searchParams.get('tab'), current.searchParams.get('fy'), current.searchParams.get('from'), current.hash];
    }).toEqual([tab, '2024/25', 'transparency', '#overview']);
    const sticky = page.getByRole('tablist', { name: 'Explore this county' }).locator('..');
    await expect.poll(async () => {
      const header = (await page.getByRole('banner').boundingBox())!;
      const anchorTop = await sticky.evaluate(element => element.previousElementSibling!.getBoundingClientRect().top);
      return Math.abs(anchorTop - (header.y + header.height));
    }).toBeLessThanOrEqual(2);
    await countyTabs.overview(page).press('Enter');
    await expect(highlights).toBeVisible();
  }
  expect(requestedYears).toEqual(['2024/25']);
});
