jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: null }) }));
jest.mock('@/lib/auth/admin', () => ({ useAdmin: () => ({ isAdmin: false }) }));

import { NAMED_SOURCES } from '@/lib/admin/overview';
import { ALL_SOURCES, broughtToReaders, publicPage, reachOf, sourceLine } from '@/lib/admin/sources';

/**
 * What readers see of each source, as the public pages were traced on 2 January 2027. A new source
 * has to be added here, so nobody can promise readers something no page does.
 */
const TABLE: Record<string, [reach: string, line: string, page: string | null]> = {
  counties_budget: ['report', 'From the Controller of Budget. Readers get these from the counties’ report you put on the site.', null],
  pending_bills: ['report', 'From the Controller of Budget. Readers get these from the counties’ report you put on the site.', null],
  stalled_projects: ['report', 'From the Controller of Budget. Readers get these from the counties’ report you put on the site.', null],
  national_budget: ['report', 'From the Controller of Budget. Readers get these from the national report you put on the site.', null],
  audits: ['site', 'From the Auditor-General. Readers see its findings on the Audits page.', '/audits'],
  national_debt: ['site', 'From the National Treasury. Readers see its list of loans on the Debt page.', '/debt'],
  county_officials: ['site', 'From the Council of Governors. Readers see each governor on all 47 county pages.', '/counties'],
  county_borrowing: ['site', 'From the Controller of Budget. Readers see a county’s loans on its page.', '/counties'],
  fiscal_summary: ['quiz', 'From the National Treasury. Readers see its debt figure in the quiz. The Budget page keeps the figures from our last release.', null],
  debt_timeline: ['held', 'From the Central Bank. The Debt page keeps the figures from our last release.', null],
};

test.each(ALL_SOURCES)('%s says what readers really see of it', source => {
  const [reach, line, page] = TABLE[source] ?? ['held', null, null];
  expect(reachOf(source)).toBe(reach);
  if (line) expect(sourceLine(source)).toBe(line);
  // One that reaches no page doesn't say that it does.
  else expect(sourceLine(source)).not.toMatch(/readers|page/i);
  expect(publicPage(source) ?? null).toBe(page);
});

test('every source of the nightly load is in the table of sources', () => {
  expect(NAMED_SOURCES.filter(name => !ALL_SOURCES.includes(name))).toEqual([]);
  expect(Object.keys(TABLE).filter(name => !ALL_SOURCES.includes(name))).toEqual([]);
});

test('only what loaded, and what a page shows, is called new', () => {
  const rows = (...loaded: string[]) => ALL_SOURCES.map(source => ({ source, state: loaded.includes(source) ? 'loaded' : 'no_answer' }));
  expect(broughtToReaders(rows(...ALL_SOURCES))).toBe('findings, governors and loans');
  expect(broughtToReaders(rows('audits', 'national_debt'))).toBe('findings and loans');
  expect(broughtToReaders(rows('county_officials', 'counties_budget'))).toBe('governors');
  expect(broughtToReaders(rows('counties_budget', 'national_budget'))).toBeNull();
});
