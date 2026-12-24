import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';

const sample = (name: string) => JSON.parse(readFileSync(join(process.cwd(), '__tests__/fixtures/records', `${name}.json`), 'utf8'));

/** A real finding, copied with new keys, so a list is long enough to page through. */
function findings(url: URL) {
  const scope = url.searchParams.get('scope') ?? 'county';
  const answer = sample(scope === 'national' ? 's2-findings-education-search' : 's2-findings-nairobi-2024-25');
  const office = url.searchParams.get('office'), q = url.searchParams.get('q'), level = url.searchParams.get('level');
  const page = Number(url.searchParams.get('page') ?? 1), limit = Number(url.searchParams.get('limit') ?? 20);
  const total = q === 'zzzz' ? 0 : office || scope === 'national' ? 1 : 45;
  const rows = Array.from({ length: total }, (_, i) => {
    const one = answer.findings[i % answer.findings.length];
    return { ...one, key: i < answer.findings.length ? one.key : `${one.key}-${i}`, level: level ?? 'warning' };
  });
  return {
    ...answer, office, q, level, year: url.searchParams.get('year'), page, limit, total, pages: Math.ceil(total / limit),
    counts: { serious: 0, warning: total, note: 0, total }, findings: rows.slice((page - 1) * limit, page * limit),
  };
}

export function auditRecord(address: string) {
  const url = new URL(address, 'http://fixture.test');
  const path = url.pathname.replace(/^.*\/api\/v1/, '');
  if (path === '/audit-reports') return sample('s1-report-list');
  if (path === '/audit-records/verdicts') return sample(url.searchParams.get('scope') === 'national' ? 's2-verdicts-national-cut-to-3-accounts' : 's2-verdicts-tana-river');
  if (path === '/audit-records/counts') return sample('s2-counts-all-counties-cut-to-3');
  if (path === '/audit-records/ministries') return sample('s2-ministries-cut-to-3-groups');
  if (path === '/audit-records/ministries/health') return sample('s2-ministry-health');
  if (path === '/audit-records/findings') return findings(url);
  return null;
}

/** Real answers cut short, in place of the server's. What the server already sent is old by now, so the browser asks again. */
export async function auditRecords(page: Page) {
  await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
  await page.route(/\/api\/v1\/audit-(records|reports)/, route => {
    const json = auditRecord(route.request().url());
    return json ? route.fulfill({ json }) : route.fulfill({ status: 404, json: { detail: 'Not found' } });
  });
}
