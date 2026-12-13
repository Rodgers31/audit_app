// Route-local URL and display contracts. The API verifies public page and finding identity.
const PUBLIC_ORIGINS = new Set([
  'https://auditgava.com', 'https://www.auditgava.com',
  'https://auditgava.org', 'https://www.auditgava.org',
]);
const PUBLIC_PAGES = new Set([
  '/', '/about', '/audits', '/accountability/unaccounted-funds', '/budget',
  '/debt', '/counties', '/counties/compare', '/sources', '/transparency',
  '/learn', '/learn/glossary', '/learn/government', '/learn/quiz',
  '/learn/videos', '/learn/why-it-matters',
]);
const COUNTY_PAGE = /^\/counties\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FIGURE_PAGE = /^\/sources\/figures\/(budget_lines|loans|gdp_data|economic_indicators|poverty_indices|debt_timeline|revenue_by_source)\/[1-9][0-9]{0,9}$/;
const REPORT_PAGE = /^\/reports\/(national_budget|revenue_by_source|audits|pending_bills|counties_budget)\/[1-9][0-9]{0,9}$/;
const PUBLIC_RECORD = /^[1-9][0-9]{0,9}$/;
const COUNTY_TABS = new Set(['money', 'budget', 'audit', 'accountability']);

export function publicCorrectionPath(input: string): string | null {
  const value = input.trim();
  if (!value || value.length > 2048 || /[\\\s]/.test(value) || value.startsWith('//')) return null;
  if (!value.startsWith('/') && !/^https:\/\/[^/]/.test(value)) return null;
  if (/(?:%|\/\.\.?(?:\/|$))/.test(value.split(/[?#]/, 1)[0])) return null;
  try {
    const url = new URL(value, 'https://www.auditgava.com');
    if (!PUBLIC_ORIGINS.has(url.origin) || url.username || url.password) return null;
    const path = url.pathname.replace(/\/$/, '') || '/';
    const isCounty = COUNTY_PAGE.test(path) && path !== '/counties/compare';
    const report = REPORT_PAGE.test(path);
    if (!PUBLIC_PAGES.has(path) && !isCounty && !report && !FIGURE_PAGE.test(path)) return null;

    if (report) {
      const read = (key: string) => {
        const values = url.searchParams.getAll(key);
        return values.length === 1 ? values[0] : '';
      };
      const view = read('view');
      const entity = read('entity');
      const record = read('record');
      const snapshot = read('snapshot');
      if ((view !== 'report' && view !== 'financial') || !/^[a-f0-9]{64}$/.test(snapshot)) return null;
      const query = new URLSearchParams({ view, snapshot });
      if (view === 'report') {
        if (!PUBLIC_RECORD.test(entity)) return null;
        query.set('entity', entity);
      }
      if (view === 'financial' || path.startsWith('/reports/counties_budget/')) {
        if (!PUBLIC_RECORD.test(record)) return null;
        query.set('record', record);
      }
      return path + '?' + query.toString();
    }

    // Only carry recognised public selectors. Arbitrary query strings and
    // fragments can contain account tokens or personal information.
    if (!isCounty) return path;
    const query = new URLSearchParams();
    const tabs = url.searchParams.getAll('tab');
    const years = url.searchParams.getAll('fy');
    if (tabs.length === 1 && COUNTY_TABS.has(tabs[0])) query.set('tab', tabs[0]);
    if (years.length === 1 && /^(?:FY)?[0-9]{4}\/[0-9]{2}$/.test(years[0])) query.set('fy', years[0]);
    return query.size ? path + '?' + query.toString() : path;
  } catch {
    return null;
  }
}

export function correctionFindingId(value: unknown): number | null {
  if (typeof value === 'string' && /^[1-9]\d*$/.test(value)) value = Number(value);
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function findingPath(path: string) {
  return path === '/audits' || path === '/accountability/unaccounted-funds'
    || (COUNTY_PAGE.test(path.split('?')[0])
      && ['audit', 'accountability'].includes(new URLSearchParams(path.split('?')[1]).get('tab') ?? ''));
}

type CorrectionTarget = { page: string; finding: number | null };

export function correctionPrefill(page: unknown, finding: unknown): CorrectionTarget {
  const path = typeof page === 'string' ? publicCorrectionPath(page) : null;
  return { page: path ?? '', finding: path && findingPath(path) ? correctionFindingId(finding) : null };
}

export function correctionsHref(page: string, finding?: number): string {
  const target = correctionPrefill(page, finding);
  if (!target.page) return '/corrections';
  const query = new URLSearchParams({ page: target.page });
  if (target.finding !== null) query.set('finding', String(target.finding));
  return '/corrections?' + query.toString();
}

export type PublicCorrection = {
  id: string;
  date: string;
  path: string;
  summary: string;
} & ({ kind: 'error' } | { kind: 'reply'; namedBody: string; findingId: number });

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
    // Explicit allowlist. A queued submission, contact, organisation, private
    // message, evidence URL or operator notes never belong in this result.
    const entry = { id, date, path, summary };
    if (kind === 'error') {
      entries.set(id, { ...entry, kind });
    } else {
      const findingId = findingPath(path) ? correctionFindingId(item.findingId) : null;
      if (kind !== 'reply' || !publicText(namedBody, 200) || findingId === null) return null;
      entries.set(id, { ...entry, kind, namedBody, findingId });
    }
  }
  return Array.from(entries.values()).sort((a, b) => b.date.localeCompare(a.date));
}
