import { expect, test, type Page } from '@playwright/test';

const sectionName = 'Report on Effectiveness of Internal Controls, Risk Management and Governance';
const source = 'https://example.test/county-audit.pdf#page=31';
const scoped = (page: Page) => page.getByRole('region', { name: 'All findings', exact: true });
const fixtureItem = (id: number, label = 'Published finding') => ({
  id, entity_id: 741, audited_entity_name: 'Baringo County Assembly', audit_year: 2024,
  severity: 'warning', query_type: sectionName, finding_title: `${label} ${id}`, finding_text: 'Published observation.',
  page_ref: 'p.31', source_document_url: source, amount: null,
});

function readiness(page: Page) {
  return page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
}

test.use({ viewport: { width: 360, height: 820 }, hasTouch: true, reducedMotion: 'reduce' });

test('applies four accessible sheets with exact filter values and removes selections from the keyboard', async ({ page }) => {
  await readiness(page);
  await page.route('**/api/v1/audit/summary', route => route.fulfill({ json: {
    total_findings: 1, findings_by_type: { [sectionName]: 1 }, year_range: { min_year: 2023, max_year: 2024 },
  } }));
  const countyRequests: string[] = [];
  await page.route('**/api/v1/entities?**', route => {
    countyRequests.push(new URL(route.request().url()).searchParams.toString());
    return route.fulfill({ json: [{ id: 741, type: 'county', canonical_name: 'Baringo County', code: '030' }] });
  });
  const params: URLSearchParams[] = [];
  await page.route('**/api/v1/audit/findings?**', route => {
    params.push(new URL(route.request().url()).searchParams);
    return route.fulfill({ json: { page: 1, limit: 20, total: 1, items: [fixtureItem(1)] } });
  });
  await page.goto('/audits');
  const findings = scoped(page);
  await expect(findings.getByRole('status')).toHaveText('Showing 1 of 1 findings');
  expect(countyRequests).toEqual([]);

  for (const { filter, option, key, value } of [
    { filter: 'County', option: 'Baringo', key: 'county_id', value: '741' },
    { filter: 'Year', option: '2024', key: 'year', value: '2024' },
    { filter: 'Severity', option: 'Warning', key: 'severity', value: 'WARNING' },
    { filter: 'Section', option: 'Internal controls', key: 'query_type', value: sectionName },
  ]) {
    const trigger = findings.getByRole('button', { name: filter, exact: true });
    const response = page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/v1/audit/findings' &&
      new URL(reply.url()).searchParams.get(key) === value);
    if (filter === 'County') await trigger.tap();
    else await trigger.press('Enter');
    const sheet = page.getByRole('dialog', { name: filter, exact: true });
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: option, exact: true }).press('Enter');
    expect((await response).ok()).toBe(true);
    await expect(sheet).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(findings.getByRole('button', { name: `Remove ${filter}: ${option}` })).toBeVisible();
  }
  expect(Object.fromEntries(params.at(-1)!)).toEqual({
    county_id: '741', year: '2024', severity: 'WARNING', query_type: sectionName, page: '1', limit: '20',
  });
  expect(countyRequests.map(request => Object.fromEntries(new URLSearchParams(request)))).toEqual([
    { country: 'KEN', entity_type: 'county', limit: '100' },
  ]);
  await expect(page).toHaveURL(/\/audits$/);
  const county = findings.getByRole('button', { name: 'Remove County: Baringo' });
  const cleared = page.waitForResponse(reply => {
    const url = new URL(reply.url());
    return url.pathname === '/api/v1/audit/findings' && url.searchParams.get('year') === '2024' && !url.searchParams.has('county_id');
  });
  await county.press('Enter');
  expect((await cleared).ok()).toBe(true);
  await expect(county).toHaveCount(0);
  await expect(findings.getByRole('heading', { name: 'All findings' })).toBeFocused();
  await findings.getByRole('button', { name: 'Severity', exact: true }).press('Enter');
  const severity = page.getByRole('dialog', { name: 'Severity' });
  await expect(severity.getByRole('button', { name: 'Warning' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(severity).toBeHidden();
  await expect(findings.getByRole('button', { name: 'Severity', exact: true })).toBeFocused();
});

test('appends exact pages, retries the same failed offset and keeps source links and real counts', async ({ page }) => {
  await readiness(page);
  let fail = true;
  const requested: number[] = [];
  await page.route('**/api/v1/audit/findings?**', route => {
    const params = new URL(route.request().url()).searchParams;
    const pageNo = Number(params.get('page'));
    requested.push(pageNo);
    const total = 45;
    if (pageNo === 2 && fail) return route.fulfill({ status: 503, json: {} });
    const items = Array.from({ length: Math.min(20, total - (pageNo - 1) * 20) }, (_, index) => fixtureItem((pageNo - 1) * 20 + index + 1));
    return route.fulfill({ json: { page: pageNo, limit: 20, total, items } });
  });
  await page.goto('/audits');
  const findings = scoped(page);
  const cards = findings.getByRole('list', { name: 'All findings' }).getByRole('listitem');
  await expect(cards).toHaveCount(20);
  await expect(findings.getByRole('status')).toHaveText('Showing 20 of 45 findings');
  await findings.getByRole('button', { name: 'Show 20 more' }).press('Enter');
  await expect(findings.getByRole('alert')).toHaveText('More findings could not be loaded.', { timeout: 20_000 });
  await expect(cards).toHaveCount(20);
  fail = false;
  await findings.getByRole('button', { name: 'Try again', exact: true }).press('Enter');
  await expect(cards).toHaveCount(40);
  await expect(findings.getByRole('heading', { name: 'Published finding 21', exact: true })).toBeFocused();
  await expect(findings.getByRole('status')).toHaveText('Showing 40 of 45 findings');
  await findings.getByRole('button', { name: 'Show 5 more' }).tap();
  await expect(cards).toHaveCount(45);
  await expect(findings.getByRole('status')).toHaveText('Showing 45 of 45 findings');
  await expect(cards.last().getByRole('link', { name: 'Source: report p.31' })).toHaveAttribute('href', source);
  await expect(findings.getByRole('button', { name: /Show \d+ more/ })).toHaveCount(0);
  expect(Array.from(new Set(requested))).toEqual([1, 2, 3]);
});

test('a delayed append cannot cross a changed filter scope', async ({ page }) => {
  await readiness(page);
  let release = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/v1/audit/findings?**', async route => {
    const params = new URL(route.request().url()).searchParams;
    const pageNo = Number(params.get('page'));
    if (params.get('severity') === 'WARNING') return route.fulfill({ json: {
      page: pageNo, limit: 20, total: 1, items: [fixtureItem(99, 'Filtered finding')],
    } });
    if (pageNo === 2) await pending;
    await route.fulfill({ json: {
      page: pageNo, limit: 20, total: 40,
      items: Array.from({ length: 20 }, (_, index) => fixtureItem((pageNo - 1) * 20 + index + 1)),
    } }).catch(() => {});
  });
  try {
    await page.goto('/audits');
    const findings = scoped(page);
    const second = page.waitForRequest(request => {
      const url = new URL(request.url());
      return url.pathname === '/api/v1/audit/findings' && url.searchParams.get('page') === '2';
    });
    await findings.getByRole('button', { name: 'Show 20 more' }).press('Enter');
    await second;
    await findings.getByRole('button', { name: 'Severity', exact: true }).press('Enter');
    await page.getByRole('dialog', { name: 'Severity' }).getByRole('button', { name: 'Warning' }).press('Enter');
    await expect(findings.getByRole('heading', { name: 'Filtered finding 99' })).toBeVisible();
    release();
    await expect(findings.getByRole('status')).toHaveText('Showing 1 of 1 findings');
    await expect(findings.getByRole('heading', { name: /Published finding/ })).toHaveCount(0);
  } finally {
    release();
  }
});

test('keeps accepted cards through a mismatched append and counts overlapping findings only once', async ({ page }) => {
  await readiness(page);
  let mismatched = true;
  await page.route('**/api/v1/audit/findings?**', route => {
    const requested = Number(new URL(route.request().url()).searchParams.get('page'));
    const items = requested === 1
      ? Array.from({ length: 20 }, (_, index) => fixtureItem(index + 1))
      : [fixtureItem(20), fixtureItem(21)];
    return route.fulfill({ json: {
      page: requested === 2 && mismatched ? 1 : requested, limit: 20, total: 22, items,
    } });
  });
  await page.goto('/audits');
  const findings = scoped(page);
  const cards = findings.getByRole('list', { name: 'All findings' }).getByRole('listitem');
  await expect(findings.getByRole('status')).toHaveText('Showing 20 of 22 findings');
  await findings.getByRole('button', { name: 'Show 2 more' }).tap();
  await expect(findings.getByRole('alert')).toHaveText('More findings could not be loaded.');
  await expect(cards).toHaveCount(20);
  mismatched = false;
  await findings.getByRole('button', { name: 'Try again' }).tap();
  await expect(findings.getByRole('status')).toHaveText('Showing 21 of 22 findings');
  await expect(cards).toHaveCount(21);
  await expect(findings.getByRole('heading', { name: 'Published finding 20', exact: true })).toHaveCount(1);
  await expect(findings.getByRole('button', { name: /Show \d+ more/ })).toHaveCount(0);
});

test('distinguishes unavailable opinion counts from measured zero and puts money caveats one tap away', async ({ page }) => {
  await readiness(page);
  let opinions: Record<string, number> | null = null;
  await page.route('**/api/v1/audit/summary', route => route.fulfill({ json: {
    total_findings: 12,
    findings_by_type: {},
    findings_by_opinion: opinions,
    findings_by_opinion_reason: opinions ? null : 'modified opinions not fully extracted',
    year_range: { min_year: 2023, max_year: 2024 },
  } }));
  await page.goto('/audits');

  const card = page.getByRole('heading', { name: 'Findings under adverse or disclaimer opinions' }).locator('..');
  await expect(card.getByText('Count unavailable')).toBeVisible();
  await expect(card.getByText('We cannot verify that all modified opinions were captured.')).toBeVisible();
  await expect(page.getByText('Questioned ≠ confirmed loss')).toBeVisible();

  const source = card.getByRole('button', { name: 'Source: Auditor-General' });
  await source.press('Enter');
  const receipt = page.getByRole('dialog', { name: 'Source and coverage for opinion counts' });
  await expect(receipt.getByText('Recorded audit years 2023–2024')).toBeVisible();
  await expect(receipt.getByText(/One opinion can apply to multiple findings/)).toBeVisible();
  await expect(receipt.getByRole('link', { name: 'View data sources' })).toHaveAttribute('href', '/sources');
  await page.keyboard.press('Escape');
  await expect(source).toBeFocused();

  const why = page.getByRole('button', { name: 'Why is there no total?' });
  await expect(page.getByText('No combined money amount is published.')).toBeVisible();
  await expect(page.getByText(/A finding may mention an account balance/)).toBeHidden();
  await why.tap();
  await expect(page.getByRole('dialog', { name: 'Why there is no combined money amount' })
    .getByText(/A finding may mention an account balance/)).toBeVisible();
  await page.keyboard.press('Escape');

  opinions = { 'Adverse Opinion': 0, 'Qualified Opinion': 3 };
  await page.reload();
  await expect(card.getByText('0', { exact: true })).toBeVisible();
  await expect(card.getByText('Alarm', { exact: true })).toHaveCount(0);
  opinions = { 'Qualified Opinion': 3 };
  await page.reload();
  await expect(card.getByText('Count unavailable')).toBeVisible();
  opinions = { 'Adverse Opinion': 3, 'Disclaimer of Opinion': 2, 'Qualified Opinion': 4 };
  await page.reload();
  await expect(card.getByText('5', { exact: true })).toBeVisible();
  await expect(card.getByText('Alarm', { exact: true })).toBeVisible();
});
