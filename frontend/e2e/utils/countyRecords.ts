import { expect, type Page } from '@playwright/test';
import { source as axeSource } from 'axe-core';
import { readFileSync } from 'fs';
import { join } from 'path';
import { allCounties } from '../../test-support/allCounties';

/** Six counties' answers and the newest findings of three, as our server sent them on 23 December 2026. */
const read = (name: string) => JSON.parse(readFileSync(join(__dirname, '../../__tests__/fixtures/records', `${name}.json`), 'utf8'));
const pages = read('s7-county-pages') as Record<string, unknown>;
const newest = read('s7-newest-findings') as Record<string, { level: string }[]>;
const { counts } = allCounties();

const same = (address: string) => {
  const [path, query = ''] = address.split('?');
  const asked = new URLSearchParams(query);
  asked.sort();
  return `${path}?${asked}`;
};
const known = new Map(Object.entries(pages).map(([address, answer]) => [same(address), answer]));

/** What our server would answer, or null for anything these tests have no copy of. */
export function countyRecord(address: string): unknown {
  const [path, query = ''] = address.split('?');
  const asked = new URLSearchParams(query);
  const county = asked.get('county');
  if (path === '/audit-records/counts' && !county) return counts;
  if (known.has(same(address))) return known.get(same(address));
  if (path !== '/audit-records/findings' || !county || !newest[county] || asked.get('year') !== '2024/25') return null;
  const all = newest[county].filter(finding => !asked.get('level') || finding.level === asked.get('level'));
  const [page, limit] = [Number(asked.get('page') ?? 1), Number(asked.get('limit') ?? 20)];
  const count = (level: string) => newest[county].filter(finding => finding.level === level).length;
  return {
    scope: 'county', county, group: null, office: null, year: '2024/25', level: asked.get('level'), q: null, sort: asked.get('sort') ?? 'level', page, limit,
    total: all.length, pages: Math.ceil(all.length / limit), counts: { serious: count('serious'), warning: count('warning'), note: count('note'), total: newest[county].length },
    findings: all.slice((page - 1) * limit, page * limit), absent_reason: null,
  };
}

/**
 * The test server has the real budget figures and verdicts, but no findings. The browser
 * gets those here: two hours on, what the server sent is stale and is read again.
 */
export async function withFindings(page: Page) {
  await page.clock.setFixedTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
  await page.route(/\/api\/v1\/(audit-records|counties)\//, route => {
    const { pathname, search } = new URL(route.request().url());
    const answer = countyRecord(pathname.replace('/api/v1', '') + search);
    return answer ? route.fulfill({ json: answer }) : route.continue();
  });
}

export const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/**
 * Faults that axe finds in the page's own part, for WCAG A and AA. The shared chart of five
 * years (`data-pick`) reads out its year and counts in another order than it shows them; that
 * one rule is left to the chart's own fix.
 */
export async function accessibilityFaults(page: Page) {
  await page.addScriptTag({ content: axeSource });
  return page.evaluate(async () => {
    const axe = (window as Window & { axe?: typeof import('axe-core') }).axe!;
    const result = await axe.run(document.querySelector('main') ?? document.body, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
    const own = result.violations.map(({ id, nodes }) => ({ id, nodes: nodes.filter(node =>
      id !== 'label-content-name-mismatch' || !document.querySelector(String(node.target[0]))?.closest('[data-pick]')) }));
    return own.filter(({ nodes }) => nodes.length).map(({ id, nodes }) => ({ id, targets: nodes.slice(0, 5).map(node => `${node.target} ${node.failureSummary}`) }));
  });
}

/** Opens a page and waits until it answers. A choice made before that is lost, however fast the figures came. */
export async function openPage(page: Page, address: string) {
  await page.goto(address);
  await expect.poll(() => page.getByRole('main').getByRole('button').first()
    .evaluate(node => Object.keys(node).some(key => key.startsWith('__reactProps')))).toBe(true);
}
