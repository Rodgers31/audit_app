import { readFileSync } from 'fs';
import { join } from 'path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { TYPED_YEARS } from '@/lib/years';
import ComparePage, { generateMetadata } from '@/app/counties/compare/page';
import ComparePageClient from '@/app/counties/compare/ComparePageClient';
import { difference, idsFrom } from '@/app/counties/compare/compareView';
import { countyQueries } from '@/app/counties/[id]/countyQueries';
import { countiesQueries } from '@/app/counties/countiesQueries';
import type { AuditFinding } from '@/lib/api/auditRecords';
import { apiClient } from '@/lib/api/axios';
import { countyFigures } from '@/lib/counties/figures';
import { sharedSubjects } from '@/lib/counties/subjects';
import { fill } from '@/lib/counties/words';
import { LangProvider } from '@/lib/i18n/LangProvider';
import { COUNTY_COMPARE_WORDS } from '@/lib/i18n/messages/countyCompare';
import { allCounties } from '@/test-support/allCounties';

// On the server every read has its own client. This test runs the server's part in a browser, where they'd share one.
jest.mock('@/lib/react-query/getQueryClient', () => ({
  getQueryClient: () => new (jest.requireActual('@tanstack/react-query').QueryClient)({ defaultOptions: { queries: { retry: false } } }),
}));
jest.mock('@/lib/api/axios', () => ({ apiClient: { get: jest.fn() } }));
jest.mock('next/cache', () => ({ unstable_cache: (read: unknown) => read }));
jest.mock('next/server', () => ({ connection: jest.fn() }));
jest.mock('next/navigation', () => {
  const { useSyncExternalStore } = jest.requireActual('react');
  const listen = (tell: () => void) => { window.addEventListener('address', tell); return () => window.removeEventListener('address', tell); };
  return { useSearchParams: () => new URLSearchParams(useSyncExternalStore(listen, () => window.location.search, () => '')) };
});

/** The newest findings of three counties, as our server sent them on 23 December 2026, with only what a match needs. */
const found: Record<string, AuditFinding[]> = JSON.parse(readFileSync(join(__dirname, 'fixtures/records/s7-newest-findings.json'), 'utf8'));
const data = allCounties();
const rows = countyFigures(data.budget, data.verdicts, data.counts, TYPED_YEARS.county_audit);
const row = (id: string) => rows.find(item => item.id === id)!;
const say = (word: keyof typeof COUNTY_COMPARE_WORDS, values?: Record<string, string | number>) => fill(COUNTY_COMPARE_WORDS[word].en, values);
const get = apiClient.get as jest.Mock;

const list = (id: string) => ({ findings: found[id], total: found[id].length, counts: null, absent_reason: null });
function open(address: string, ids = ['nairobi', 'kiambu', 'makueni']) {
  window.history.replaceState(null, '', address);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(countiesQueries.budget(TYPED_YEARS).queryKey, data.budget);
  client.setQueryData(countiesQueries.verdicts().queryKey, data.verdicts);
  client.setQueryData(countiesQueries.counts().queryKey, data.counts);
  for (const id of ids) client.setQueryData(countyQueries.findings(id, TYPED_YEARS.county_audit).queryKey, list(id));
  return render(<QueryClientProvider client={client}><LangProvider><ComparePageClient /></LangProvider></QueryClientProvider>);
}
const tell = () => window.dispatchEvent(new Event('address'));
const press = (element: HTMLElement) => act(() => { fireEvent.click(element); tell(); });
const choose = (label: string, value: string) => act(() => { fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value } }); tell(); });

beforeEach(() => { get.mockReset(); get.mockReturnValue(new Promise(() => {})); window.localStorage.clear(); });
afterEach(() => jest.useRealTimers());

describe('the address', () => {
  it('takes names and the older numbers, at most three, and never one county twice', () => {
    expect(idsFrom('nairobi,kiambu')).toEqual(['nairobi', 'kiambu']);
    expect(idsFrom('001,047')).toEqual(['nairobi', 'mombasa']);
    expect(idsFrom("Murang'a,muranga,tana-river")).toEqual(['muranga', 'tana-river']);
    expect(idsFrom('nairobi,kiambu,mombasa,kisumu')).toEqual(['nairobi', 'kiambu', 'mombasa']);
  });

  it('always has two counties to show', () => {
    expect(idsFrom(null)).toEqual(['nairobi', 'kiambu']);
    expect(idsFrom('kiambu')).toEqual(['kiambu', 'nairobi']);
    expect(idsFrom('narnia,siaya')).toEqual(['siaya', 'nairobi']);
    expect(idsFrom(null, 'kitui')).toEqual(['kitui', 'nairobi']);
    expect(idsFrom('siaya,kisii', 'kitui')).toEqual(['siaya', 'kisii']);
  });
});

describe('the difference in words', () => {
  const words = (...ids: string[]) => difference(say, ids.map(row));
  it('says who spent more and who owes more', () => {
    expect(words('nairobi', 'kiambu')).toBe('Nairobi spent more of its budget, but owes suppliers 15 times as much.');
    // The same whichever county comes first.
    expect(words('kiambu', 'nairobi')).toBe(words('nairobi', 'kiambu'));
    expect(words('makueni', 'nairobi')).toMatch(/^Makueni spent more of its budget, and Nairobi owes suppliers over 100 times as much\.$/);
  });

  it('never treats bills no one reported as nothing owed', () => {
    expect(words('nandi', 'nairobi')).toBe('Nandi spent more of its budget, but gave no figure for its unpaid bills.');
    expect(words('nandi', 'makueni')).toBe('Makueni spent more of its budget. Nandi gave no figure for its unpaid bills.');
    expect(words('nandi', 'makueni', 'nairobi')).toBeNull();
  });

  it('says nothing while a figure is missing', () => {
    expect(difference(say, [row('nairobi'), { ...row('kiambu'), money: null }])).toBeNull();
  });
});

describe('the same subject on both sides', () => {
  it('finds the four drawn for Nairobi and Kiambu', () => {
    expect(sharedSubjects([found.nairobi, found.kiambu]).map(subject => subject.id)).toEqual(['unpaidBills', 'lawyers', 'dump', 'pay']);
  });

  it('gives each side its own finding, with the auditor’s words', () => {
    for (const { findings } of sharedSubjects([found.kiambu, found.nairobi, found.makueni])) {
      expect(findings.map(finding => finding.county)).toEqual(['kiambu', 'nairobi', 'makueni']);
      findings.forEach(finding => { expect(finding.plain!.quote).toBeTruthy(); expect(finding.level).not.toBe('note'); });
    }
  });

  it('offers nothing when no subject is shared', () => {
    expect(sharedSubjects([found.nairobi, []])).toEqual([]);
    expect(sharedSubjects([[{ ...found.nairobi[0], heading: 'Employee Costs', plain: null }], found.kiambu])).toEqual([]);
  });
});

describe('the page', () => {
  it('puts two counties beside each other on one scale', () => {
    open('/counties/compare?ids=nairobi,kiambu');
    expect(screen.getByRole('heading', { level: 1, name: 'Nairobi and Kiambu, side by side' })).toBeVisible();
    expect(screen.getByText('195% of a year’s budget in Nairobi, 21% in Kiambu', { exact: false })).toBeVisible();
    const bar = (name: string) => parseFloat(screen.getByRole('link', { name }).querySelector<HTMLElement>('s i')!.style.width);
    expect(bar('Warnings 242 in Kiambu')).toBe(100);
    expect(bar('Serious 62 in Nairobi')).toBeCloseTo((62 / 242) * 100, 0);
    expect(screen.getByRole('link', { name: 'Serious 12 in Kiambu' })).toHaveAttribute('href', '/counties/kiambu?tab=auditor&year=all&level=serious&with=nairobi');
  });

  it('gives the amounts not accounted for only to the two counties the auditor names', () => {
    open('/counties/compare?ids=kiambu,nairobi').unmount();
    open('/counties/compare?ids=nairobi,kiambu');
    expect(screen.getByRole('region', { name: 'The auditor names these two for the most spending not accounted for' })).toHaveTextContent('KES 8.37B');
    choose('Second county', 'makueni');
    expect(window.location.search).toBe('?ids=nairobi,makueni');
    expect(document.body).not.toHaveTextContent(/not accounted for|8\.37B|855M/);
    expect(screen.getByRole('region', { name: 'What the auditor says about each' })).toHaveTextContent('Clean');
  });

  it('adds a third county and takes it away', () => {
    open('/counties/compare?ids=nairobi,kiambu');
    press(screen.getByRole('button', { name: 'Add a third' }));
    const third = screen.getByRole('combobox', { name: 'Third county' });
    expect(within(third).getAllByRole('option')).toHaveLength(46);
    choose('Third county', 'makueni');
    expect(window.location.search).toBe('?ids=nairobi,kiambu,makueni');
    expect(screen.getByRole('heading', { level: 1, name: 'Nairobi, Kiambu and Makueni, side by side' })).toBeVisible();
    expect(document.body).not.toHaveTextContent('not accounted for');
    press(screen.getByRole('button', { name: 'Remove the third' }));
    expect(window.location.search).toBe('?ids=nairobi,kiambu');
  });

  it('swaps the two when a reader picks the one already there', () => {
    open('/counties/compare?ids=nairobi,kiambu');
    choose('First county', 'kiambu');
    expect(window.location.search).toBe('?ids=kiambu,nairobi');
  });

  it('moves to the next subject by itself until the reader takes over', () => {
    jest.useFakeTimers();
    open('/counties/compare?ids=nairobi,kiambu');
    const chosen = () => screen.getByRole('button', { pressed: true }).textContent;
    expect(chosen()).toBe('Unpaid bills');
    act(() => { jest.advanceTimersByTime(8000); });
    expect(chosen()).toBe('Lawyers and court cases');
    fireEvent.click(screen.getByRole('button', { name: 'Staff pay' }));
    act(() => { jest.advanceTimersByTime(60_000); });
    expect(chosen()).toBe('Staff pay');
    fireEvent.click(screen.getByRole('button', { name: 'Next subject' }));
    expect(chosen()).toBe('Unpaid bills');
  });

  it('stays still for a reader who asked for less motion', () => {
    jest.useFakeTimers();
    const before = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: query.includes('reduced-motion'), addEventListener() {}, removeEventListener() {} })) as never;
    try {
      open('/counties/compare?ids=nairobi,kiambu');
      act(() => { jest.advanceTimersByTime(30_000); });
      expect(screen.getByRole('button', { pressed: true })).toHaveTextContent('Unpaid bills');
      expect(screen.getByRole('button', { name: 'Play' })).toBeEnabled();
    } finally { window.matchMedia = before; }
  });

  it('gives the reason when a county published no bills', () => {
    open('/counties/compare?ids=nandi,makueni', ['makueni']);
    expect(screen.getByText('Nandi did not report its unpaid bills for 30 June 2026.')).toBeVisible();
    expect(document.body).not.toHaveTextContent(/KES 0(?![.\d])/);
  });

  it('starts with the last county the reader opened', () => {
    window.localStorage.setItem('auditgava:last-viewed-county', 'makueni');
    open('/counties/compare');
    expect(screen.getByRole('heading', { level: 1, name: 'Makueni and Nairobi, side by side' })).toBeVisible();
  });

  it('arrives from the server with both counties’ findings, and asks for nothing twice', async () => {
    window.history.replaceState(null, '', '/counties/compare?ids=nairobi,kiambu');
    get.mockImplementation((address: string) => {
      const asked = new URLSearchParams(address.split('?')[1]);
      if (address.startsWith('/budget-records')) return Promise.resolve({ data: data.budget });
      if (address.includes('/verdicts')) return Promise.resolve({ data: data.verdicts });
      if (address.includes('/counts')) return Promise.resolve({ data: data.counts });
      const all = found[asked.get('county')!], page = Number(asked.get('page'));
      return Promise.resolve({ data: { scope: 'county', county: asked.get('county'), group: null, office: null, year: TYPED_YEARS.county_audit, level: null, q: null, sort: 'level',
        page, limit: 50, total: all.length, pages: Math.ceil(all.length / 50), counts: { serious: 0, warning: 0, note: 0, total: all.length }, findings: all.slice((page - 1) * 50, page * 50), absent_reason: null } });
    });
    const page = await ComparePage({ searchParams: Promise.resolve({ ids: 'nairobi,kiambu' }) });
    const asked = get.mock.calls.length;
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><LangProvider>{page}</LangProvider></QueryClientProvider>);
    expect(screen.getByRole('button', { name: 'Dump site machines' })).toBeVisible();
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(asked);
  });

  it('is titled by the counties in the link', async () => {
    expect((await generateMetadata({ searchParams: Promise.resolve({ ids: 'nairobi,kiambu,siaya' }) })).title).toEqual({ absolute: 'Nairobi, Kiambu and Siaya, side by side | AuditGava' });
    expect((await generateMetadata({ searchParams: Promise.resolve({}) })).title).toEqual({ absolute: 'Compare Kenya’s counties, side by side | AuditGava' });
  });
});
