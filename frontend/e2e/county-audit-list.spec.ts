import { expect, test } from '@playwright/test';

test('county Audit reveals every matching finding and restores focus to new results', async ({ page, request }) => {
  const path = '/api/v1/counties/001/comprehensive';
  const response = await request.get(path);
  expect(response.ok()).toBeTruthy();
  const county = await response.json();
  const source = 'https://example.test/audit.pdf#page=31';
  const excerpt = 'The comparison lists multiple unsupported financial entries for the first group. The Auditor-General included the detailed transaction records and their dates in the cited report.';
  const findings = Array.from({ length: 45 }, (_, index) => ({
    id: 8100 + index, finding: `Audit finding ${index + 1}\n${excerpt}`,
    audited_entity_name: index < 20 ? `County Executive of ${county.name}`
      : index < 40 ? `${county.name} County Assembly` : null,
    audit_year: index < 22 ? 2022 : index < 42 ? 2024 : null,
    source_url: source, page_ref: 'p.31',
    category: index % 2 === 0 ? 'Payroll Issues' : 'other',
    severity: ['critical', 'warning', 'info'][index % 3], status: 'open',
    amount_involved: 0, recommendation: 'Provide the original report.',
  }));
  await page.setViewportSize({ width: 360, height: 820 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
  await page.route(url => url.pathname === path, route => route.fulfill({ json: {
    ...county, audit: { ...county.audit, entity_id: 101, findings_count: 45, findings, by_severity: { critical: 15, warning: 15, info: 15 } },
    missing_funds: { ...county.missing_funds, cases: [] },
  } }));
  await page.goto('/counties/001?tab=audit');
  const summary = page.getByRole('region', { name: 'Published findings at a glance' });
  const years = summary.getByRole('region', { name: 'Findings by audit year' });
  await expect(years.getByRole('listitem')).toHaveText([/2022.*22/, /2024.*20/]);
  await expect(years).toContainText('Cited audit year available for 42 of 45 findings.');
  const severity = summary.getByRole('region', { name: 'Findings by severity' });
  await expect(severity.getByRole('listitem')).toHaveText(['Serious 15', 'Warning 15', 'Note 15']);
  const office = summary.getByRole('region', { name: 'Which office was audited' });
  await expect(office.getByText('County Executive', { exact: true }).locator('..').getByText('20', { exact: true })).toBeVisible();
  await expect(office.getByText('County Assembly', { exact: true }).locator('..').getByText('20', { exact: true })).toBeVisible();
  await expect(office).toContainText('A cited county office is identified for 40 of 45 findings.');
  expect(await summary.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  const all = page.getByRole('region', { name: 'All audit findings' });
  await expect(all.getByRole('status')).toHaveText('Showing 20 of 45 findings');
  const first = all.getByRole('article', { name: 'Audit finding 1', exact: true });
  const disclosure = first.locator('summary');
  await expect(disclosure).toHaveText('Read the Auditor’s words');
  await expect(first.locator('blockquote')).toBeHidden();
  await disclosure.press('Enter');
  await expect(first.locator('blockquote')).toBeVisible();
  await expect(first.locator('blockquote')).toHaveText(`Audit finding 1 ${excerpt}`);
  await expect(first.getByRole('link', { name: 'Source report, p.31' })).toHaveAttribute('href', source);
  await disclosure.press('Enter');
  await expect(first.locator('blockquote')).toBeHidden();

  await all.getByRole('button', { name: 'Show 20 more', exact: true }).press('Enter');
  await expect(all.getByRole('status')).toHaveText('Showing 40 of 45 findings');
  await expect(all.getByRole('heading', { name: 'Audit finding 21' })).toBeFocused();
  await all.getByRole('button', { name: 'Show 5 more' }).press('Enter');
  await expect(all.getByRole('article')).toHaveCount(45);
  await expect(all.getByRole('heading', { name: 'Audit finding 41' })).toBeFocused();

  const filter = page.getByRole('button', { name: /Payroll issues/ });
  await filter.click();
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
  const matching = page.getByRole('region', { name: 'Payroll issues findings' });
  await expect(matching.getByRole('status')).toHaveText('Showing 20 of 23 findings');
  await matching.getByRole('button', { name: 'Show 3 more' }).press('Enter');
  await expect(matching.getByRole('status')).toHaveText('Showing 23 of 23 findings');
  await expect(matching.getByRole('heading', { name: 'Audit finding 41' })).toBeFocused();
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
  await expect(matching.getByRole('article', { name: 'Audit finding 2', exact: true })).toHaveCount(0);

  const scopedListing = page.getByRole('link', { name: 'Open all findings for this county' });
  await expect(scopedListing).toHaveAttribute('href', '/audits/county/101#audit-findings-heading');
  await page.route('**/api/v1/audit/findings?*', route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('county_id') !== '101') return route.continue();
    return route.fulfill({ json: { items: [{
      id: 8100, entity_id: 101, finding_title: 'County audit finding', finding_text: excerpt,
      county_name: county.name, severity: 'warning', source_document_url: source,
    }], total: 1, page: 1, limit: 20 } });
  });
  const scoped = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/v1/audit/findings' && url.searchParams.get('county_id') === '101';
  });
  await scopedListing.press('Enter');
  expect((await scoped).ok()).toBe(true);
  const countyFindings = page.getByRole('region', { name: 'County findings', exact: true });
  await expect(countyFindings.getByRole('heading', { name: 'County audit finding', exact: true })).toBeVisible();
  await expect(countyFindings.getByRole('status')).toHaveText('Showing 1–1 of 1 findings');
});
