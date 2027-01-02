// Which pages a report can be about, and how their addresses are written. The server checks the same rules
// (backend/services/correction_targets.py); both read backend/tests/fixtures/correction_pages.json.
const PUBLIC_ORIGINS = new Set([
  'https://auditgava.com', 'https://www.auditgava.com',
  'https://auditgava.org', 'https://www.auditgava.org',
]);
const PUBLIC_PAGES = new Set([
  '/', '/about', '/accessibility', '/accountability/unaccounted-funds', '/audits', '/audits/ministries', '/budget',
  '/corrections', '/counties', '/counties/compare', '/debt', '/learn', '/learn/auditor-general-guide',
  '/learn/budget-guide', '/learn/county-money-guide', '/learn/glossary', '/learn/government', '/learn/quiz',
  '/learn/videos', '/learn/why-it-matters', '/privacy', '/sources', '/terms', '/transparency',
]);
const COUNTY_PAGE = /^\/counties\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MINISTRY_PAGE = /^\/audits\/ministries\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FIGURE_PAGE = /^\/sources\/figures\/(budget_lines|loans|gdp_data|economic_indicators|poverty_indices|debt_timeline|revenue_by_source)\/[1-9][0-9]{0,9}$/;
const REPORT_PAGE = /^\/reports\/(national_budget|revenue_by_source|audits|pending_bills|counties_budget)\/[1-9][0-9]{0,9}$/;
const PUBLIC_RECORD = /^[1-9][0-9]{0,9}$/;

/** The names the county tabs had in older links. */
const OLD_TABS: Record<string, string> = { budget: 'money', audit: 'auditor', accountability: 'scores' };
const FINDING = /^oag:[a-f0-9]{12}:p[1-9][0-9]{0,4}:[1-9][0-9]{0,4}b?$/;
const YEAR = /^20[0-9]{2}-[0-9]{2}$/;
type Parts = readonly (readonly [name: string, written: RegExp])[];
/** The parts of an address that say which figure a reader was looking at, in the order they are written. */
const COUNTY_PARTS: Parts = [['tab', /^(?:money|auditor|scores)$/], ['year', YEAR], ['office', /^(?:executive|assembly)$/], ['finding', FINDING]];
const MINISTRY_PARTS: Parts = [['office', /^[0-9]{1,6}(?:-[0-9]{1,4})?$/], ['finding', FINDING]];
const PAGE_PARTS: Record<string, Parts> = {
  '/audits': [['place', /^[a-z0-9]+(?:-[a-z0-9]+)*$/], ['year', /^20[0-9]{2}\/[0-9]{2}$/], ['finding', FINDING]],
  '/budget': [['year', YEAR]],
  '/transparency': [['year', YEAR]],
  '/counties/compare': [['ids', /^[a-z0-9-]{1,40}(?:,[a-z0-9-]{1,40}){1,2}$/]],
};

/** One of our public pages, written the one way the server reads, or `null`. */
export function publicCorrectionPath(input: string): string | null {
  const value = input.trim();
  if (!value || value.length > 2048 || /[\\\s]/.test(value) || value.startsWith('//')) return null;
  if (!value.startsWith('/') && !/^https:\/\/[^/]/.test(value)) return null;
  if (/(?:%|\/\.\.?(?:\/|$))/.test(value.split(/[?#]/, 1)[0])) return null;
  try {
    const url = new URL(value, 'https://www.auditgava.com');
    if (!PUBLIC_ORIGINS.has(url.origin) || url.username || url.password) return null;
    const path = url.pathname.replace(/\/$/, '') || '/';
    const read = (key: string) => {
      const values = url.searchParams.getAll(key);
      return values.length === 1 ? values[0] : '';
    };
    const query = new URLSearchParams();

    if (REPORT_PAGE.test(path)) {
      const view = read('view'), entity = read('entity'), record = read('record'), snapshot = read('snapshot');
      if ((view !== 'report' && view !== 'financial') || !/^[a-f0-9]{64}$/.test(snapshot)) return null;
      query.set('view', view);
      query.set('snapshot', snapshot);
      if (view === 'report') {
        if (!PUBLIC_RECORD.test(entity)) return null;
        query.set('entity', entity);
      }
      if (view === 'financial' || path.startsWith('/reports/counties_budget/')) {
        if (!PUBLIC_RECORD.test(record)) return null;
        query.set('record', record);
      }
      return `${path}?${query}`;
    }

    const parts = PUBLIC_PAGES.has(path) ? PAGE_PARTS[path] ?? []
      : COUNTY_PAGE.test(path) ? COUNTY_PARTS : MINISTRY_PAGE.test(path) ? MINISTRY_PARTS : FIGURE_PAGE.test(path) ? [] : null;
    if (!parts) return null;
    // Only these parts go along. Anything else in an address can hold a login or what somebody searched for.
    for (const [name, written] of parts) {
      const given = name === 'tab' ? OLD_TABS[read(name)] ?? read(name) : read(name);
      if (written.test(given)) query.set(name, given);
    }
    return query.size ? `${path}?${query}` : path;
  } catch {
    return null;
  }
}

/** The page a link to the form names, or '' when it isn't one of ours. */
export const correctionPrefill = (page: unknown): string => typeof page === 'string' ? publicCorrectionPath(page) ?? '' : '';

/** The form, filled in with the page the reader is on. */
export function correctionsHref(page: string): string {
  const target = correctionPrefill(page);
  return target ? `/corrections?${new URLSearchParams({ page: target })}` : '/corrections';
}

export type PublicCorrection = {
  id: string;
  date: string;
  path: string;
  summary: string;
} & ({ kind: 'error' } | { kind: 'reply'; namedBody: string });

function publicText(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
}

function publicationDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function readPublicCorrections(value: unknown): PublicCorrection[] | null {
  if (!Array.isArray(value)) return null;
  const entries = new Map<string, PublicCorrection>();
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const { id, status, kind, date, path, summary, namedBody } = item;
    if (status !== 'published' || !publicText(id, 80) || entries.has(id) || !publicationDate(date)
      || typeof path !== 'string' || publicCorrectionPath(path) !== path || !publicText(summary, 3000)) return null;
    // Only these fields go on. What a reader sent never belongs in this answer.
    const entry = { id, date, path, summary };
    if (kind === 'error') entries.set(id, { ...entry, kind });
    else if (kind === 'reply' && publicText(namedBody, 200)) entries.set(id, { ...entry, kind, namedBody });
    else return null;
  }
  return Array.from(entries.values()).sort((a, b) => b.date.localeCompare(a.date));
}
