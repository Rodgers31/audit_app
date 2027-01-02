import { officeCards } from '@/app/audits/ministries/[group]/accounts';
import { biggestPieceFirst } from '@/app/audits/pieces';
import { oldProblems } from '@/data/pages/issues';
import { namesOffice } from '@/data/pages/ministries';
import { COMMON_PROBLEMS_SW } from '@/data/pages/ministryFacts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'fs';
import { join } from 'path';
import UnaccountedPage from '@/app/accountability/unaccounted-funds/UnaccountedPage';
import AuditsPage from '@/app/audits/AuditsPage';
import { together } from '@/app/audits/EveryFinding';
import MinistriesPage from '@/app/audits/ministries/MinistriesPage';
import MinistryGroupPage from '@/app/audits/ministries/[group]/MinistryGroupPage';
import { apiClient } from '@/lib/api/axios';
import type { AuditFinding, MinistryGroup } from '@/lib/api/auditRecords';
import { LangProvider } from '@/lib/i18n/LangProvider';

jest.mock('@/lib/api/axios', () => ({ apiClient: { get: jest.fn() } }));
const push = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push }), usePathname: () => '/audits', useSearchParams: () => new URLSearchParams(window.location.search),
}));

const get = apiClient.get as jest.Mock;
const sample = (name: string) => JSON.parse(readFileSync(join(__dirname, '../fixtures/records', `${name}.json`), 'utf8'));
const NAIROBI = sample('s2-findings-nairobi-2024-25');
const HEALTH = sample('s2-ministry-health');
const UNREAD = sample('s2-findings-unread-year');

type Answers = Record<string, (url: URL) => unknown>;
const usual: Answers = {
  '/audit-reports': () => sample('s1-report-list'),
  '/audit-records/verdicts': url => sample(url.searchParams.get('scope') === 'national' ? 's2-verdicts-national-cut-to-3-accounts' : 's2-verdicts-tana-river'),
  '/audit-records/counts': () => sample('s2-counts-all-counties-cut-to-3'),
  '/audit-records/findings': url => (url.searchParams.get('scope') === 'national' ? sample('s2-findings-education-search') : NAIROBI),
  '/audit-records/ministries': () => sample('s2-ministries-cut-to-3-groups'),
  '/audit-records/ministries/health': () => HEALTH,
};
const asked = () => get.mock.calls.map(([url]) => new URL(url, 'https://x.test'));

function show(page: React.ReactNode, changes: Answers = {}, address = '/audits') {
  window.history.replaceState(null, '', address);
  const answers = { ...usual, ...changes };
  get.mockImplementation((url: string) => {
    const at = new URL(url, 'https://x.test');
    try { return Promise.resolve({ data: answers[at.pathname](at) }); } catch (error) { return Promise.reject(error); }
  });
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><LangProvider>{page}</LangProvider></QueryClientProvider>
  );
}
const down = () => { throw new Error('down'); };
beforeEach(() => { get.mockReset(); push.mockReset(); });

describe('Audits', () => {
  it('reaches a county, a ministry and an office from the box at the top, without the apostrophe', async () => {
    show(<AuditsPage />);
    const box = await screen.findByRole('combobox', { name: /find/i });
    fireEvent.change(box, { target: { value: 'tana' } });
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: /Tana River/ }));
    expect(push).toHaveBeenLastCalledWith('/counties/tana-river?tab=auditor');
    fireEvent.change(box, { target: { value: 'muranga' } });
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: /Murang’a/ }));
    expect(push).toHaveBeenLastCalledWith('/counties/Murang%27a?tab=auditor');
    fireEvent.change(box, { target: { value: 'health' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(push).toHaveBeenLastCalledWith('/audits/ministries/health');
    for (const name of [/Education/, /Health/, /National security/]) {
      expect(screen.getAllByRole('link', { name }).some(link => link.getAttribute('href')?.startsWith('/audits/ministries/'))).toBe(true);
    }
  });

  it('searches every finding by word, from two letters, on our server', async () => {
    show(<AuditsPage />);
    const search = await screen.findByRole('searchbox');
    await waitFor(() => expect(asked().some(url => url.pathname === '/audit-records/findings')).toBe(true));
    jest.useFakeTimers();
    try {
      fireEvent.change(search, { target: { value: 'f' } });
      await act(async () => { jest.advanceTimersByTime(500); });
      expect(asked().some(url => url.searchParams.get('q'))).toBe(false);
      fireEvent.change(search, { target: { value: 'fuel' } });
      await act(async () => { jest.advanceTimersByTime(500); });
    } finally { jest.useRealTimers(); }
    const scopes = asked().filter(url => url.searchParams.get('q') === 'fuel').map(url => url.searchParams.get('scope')).sort();
    expect(scopes).toEqual(['county', 'national']);
    expect(window.location.search).toBe('?q=fuel');
  });

  it('has no filter for what was fixed: the records don’t say', async () => {
    show(<AuditsPage />);
    await screen.findByRole('searchbox');
    const choices = Array.from(document.querySelectorAll<HTMLSelectElement>('#findings select')).map(select => Array.from(select.options, option => option.text));
    expect(choices).toHaveLength(3);
    expect(choices[2]).toEqual(['How serious', 'Serious', 'Warning', 'Note only']);
    expect(choices.flat().join()).not.toMatch(/unresolved|critical|significant/i);
  });

  it('says the national report is still being read, and never counts it as nothing', async () => {
    const { container } = show(<AuditsPage />, {
      '/audit-records/findings': url => (url.searchParams.get('scope') === 'national' ? { ...UNREAD, absent_reason: 'report_not_read_to_the_end' } : NAIROBI),
    }, '/audits?year=2024/25');
    await waitFor(() => expect(container.textContent).toMatch(/still reading/i));
    expect(container.textContent).not.toMatch(/\b0 (national|findings)/i);
  });

  it('keeps the rest of the page when the findings don’t load, with a way to try again', async () => {
    show(<AuditsPage />, { '/audit-records/findings': down });
    const again = await screen.findByRole('button', { name: /try again/i });
    expect(screen.getByRole('heading', { level: 1 })).toBeVisible();
    const before = asked().length;
    fireEvent.click(again);
    await waitFor(() => expect(asked().length).toBeGreaterThan(before));
  });
});

describe('Putting county and national findings together', () => {
  const finding = (key: string, level: string, year: string) => ({ key, level, year } as AuditFinding);
  it('puts the most serious first, then the newest, one from each in turn, and drops none', () => {
    const county = [finding('a', 'serious', '2024/25'), finding('b', 'serious', '2020/21'), finding('c', 'warning', '2024/25'), finding('d', 'warning', '2024/25')];
    const national = [finding('w', 'warning', '2024/25'), finding('x', 'warning', '2024/25'), finding('y', 'note', '2024/25')];
    expect(together([county, national]).map(({ key }) => key).join('')).toBe('abwcxdy');
    expect(together([county, national], 3)).toHaveLength(3);
    expect(together([[], []])).toEqual([]);
  });
});

describe('One ministry group', () => {
  it('leads with each office, its verdict and its number of findings', async () => {
    show(<MinistryGroupPage slug='health' />, { '/audit-records/findings': () => ({ ...NAIROBI, scope: 'national' }) }, '/audits/ministries/health');
    const offices = await screen.findByRole('region', { name: /offices/i });
    expect(within(offices).getAllByRole('listitem')).toHaveLength(HEALTH.offices.length);
    for (const office of HEALTH.offices) expect(offices).toHaveTextContent(`${office.counts.total} finding`);
  });

  it('keeps the ministry’s name when its findings don’t load, and offers to try again', async () => {
    show(<MinistryGroupPage slug='health' />, { '/audit-records/findings': down }, '/audits/ministries/health');
    expect(await screen.findByRole('button', { name: /try again/i })).toBeVisible();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Health');
    expect(await screen.findByRole('region', { name: /offices/i })).toBeVisible();
  });

  it('keeps the ministry’s name when nothing loads at all', async () => {
    show(<MinistryGroupPage slug='health' />, { '/audit-records/ministries/health': down }, '/audits/ministries/health');
    expect(await screen.findByRole('button', { name: /try again/i })).toBeVisible();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Health');
  });

  it('shows four projects however many went wrong, and counts the rest above them', async () => {
    const [{ id }] = HEALTH.offices;
    const project = (n: number, verdict: string) => ({ ...HEALTH.projects[0], id: `${id}-9${n}`, name: `Clinic Project ${n}`, verdict });
    const line = async (projects: unknown[]) => {
      const { unmount } = show(<MinistryGroupPage slug='health' />, { '/audit-records/ministries/health': () => ({ ...HEALTH, projects }) }, '/audits/ministries/health');
      const box = (await screen.findByRole('heading', { level: 2, name: 'Projects paid for by lenders and donors' })).closest('section')!;
      const said = { rows: within(box).getAllByRole('listitem').length, text: box.textContent!, more: within(box).queryByRole('button')?.textContent };
      unmount();
      return said;
    };
    const many = await line([...[1, 2, 3].map(n => project(n, 'clean')), ...[4, 5, 6, 7, 8, 9].map(n => project(n, 'parts'))]);
    expect(many).toMatchObject({ rows: 4, more: 'Show 5 more' });
    expect(many.text).toContain('6 of 9 did not get a clean report.');
    expect((await line([1, 2, 3, 4, 5].map(n => project(n, 'clean')))).text).toContain('All 5 got a clean report. The auditor checks each one separately.');
    expect((await line([project(1, 'clean')])).text).toContain('It got a clean report.');
    // A verdict we don't hold is never counted as clean.
    const unknown = await line([project(1, 'clean'), { ...project(2, 'clean'), verdict: null }]);
    expect(unknown.text).not.toMatch(/clean report|\b0 of/);
  });

  it('shows only the marked sentence on phones, with a button for the rest of the paragraph', async () => {
    const bill = sample('s2-finding-malaria-bill');
    const { container } = show(<MinistryGroupPage slug='health' />, {
      '/audit-records/findings': () => ({ ...NAIROBI, scope: 'national', total: 1, pages: 1, counts: { serious: 0, warning: 0, note: 1, total: 1 }, findings: [bill] }),
    }, '/audits/ministries/health');
    const whole = await screen.findByRole('button', { name: 'Show the whole paragraph' });
    const words = container.querySelector('blockquote')!;
    // The whole paragraph is in the page once, whatever is on show.
    expect(words.textContent).toBe(`779. ${bill.text}`);
    expect(whole).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(whole);
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true');
    expect(container.querySelectorAll('blockquote mark')).toHaveLength(1);
  });

  it('draws the malaria bill as one debt that grew, and only while the report still says each amount', async () => {
    const bill = sample('s2-finding-malaria-bill');
    const open = (text: string) => show(<MinistryGroupPage slug='health' />, {
      '/audit-records/findings': () => ({ ...NAIROBI, scope: 'national', total: 1, pages: 1, counts: { serious: 0, warning: 0, note: 1, total: 1 }, findings: [{ ...bill, text }] }),
    }, '/audits/ministries/health');
    const { container, unmount } = open(bill.text);
    const figure = await screen.findByRole('figure');
    expect(figure.querySelector('figcaption')).toHaveTextContent('One unpaid bill, and how it grew');
    const steps = within(figure).getAllByRole('listitem');
    expect(steps.map(step => step.textContent)).toEqual(['The order, 1995KES 1.16B', 'Awarded in courtKES 1.86B', 'Owed, June 2025KES 15.25B']);
    const bars = Array.from(figure.querySelectorAll('i'));
    expect(bars.map(bar => bar.style.width)).toEqual(['7.59%', '12.21%', '100%']);
    expect(bars.map(bar => bar.style.background.includes('red'))).toEqual([false, false, true]);
    expect(figure.textContent).not.toMatch(/%|total|18\.27/i);
    expect(container.querySelectorAll('figure')).toHaveLength(1);
    unmount();
    open(bill.text.replace('15,250,000,000', '15,350,000,000'));
    await screen.findAllByText(/15,350,000,000/);
    expect(screen.queryByRole('figure')).toBeNull();
  });

  it('says whose accounts each lower box holds, whichever office is open', async () => {
    const [medical, publicHealth] = HEALTH.offices;
    const other = (id: string, name: string, verdict: string) => ({ ...HEALTH.projects[0], id, name, verdict, kind: 'other', counts: null, largest_finding: null });
    const others = [other(`${medical.id}-901`, 'Staff Car Loan Scheme Fund', 'clean'), other(`${medical.id}-902`, `Receiver of Revenue – ${medical.name}`, 'wrong')];
    const clean = [1, 2, 3].map(n => other(`${publicHealth.id}-91${n}`, `Clinic Project ${n}`, 'clean'));
    const held = [...clean, ...HEALTH.projects];
    const old = { ...HEALTH.not_yet_fixed[0], account: publicHealth.id, count: 1, issues: [{ title: 'Unsupported Expenditure', plain: 'Spending with no papers shown', raised_again: false }] };
    show(<MinistryGroupPage slug='health' />, {
      '/audit-records/ministries/health': () => ({ ...HEALTH, projects: held, others, not_yet_fixed: [old] }),
    }, `/audits/ministries/health?office=${publicHealth.id}`);
    const box = async (name: RegExp) => (await screen.findByRole('heading', { level: 2, name })).closest('section')!;

    const rest = within(await box(/^The rest of Health’s accounts$/)).getAllByRole('listitem');
    expect(rest).toHaveLength(2);
    expect(rest[0]).toHaveTextContent('Accounts are wrong');
    expect(rest[0]).toHaveTextContent('Medical Services');
    expect(rest[1]).not.toHaveTextContent(/medical services/i);
    expect(await box(/^1 problem from Public health’s earlier audits is still not fixed$/)).toBeVisible();

    const projects = await box(/^Projects paid for by lenders and donors$/);
    const bad = held.filter(({ verdict }: { verdict: string }) => verdict !== 'clean');
    expect(bad.some(({ id }: { id: string }) => id.startsWith(medical.id))).toBe(true);
    expect(projects).toHaveTextContent(`${bad.length} of ${held.length} did not get a clean report. The auditor checks each one separately.`);
    const rows = within(projects).getAllByRole('listitem');
    expect(rows).toHaveLength(4);
    rows.slice(0, bad.length).forEach(row => expect(row).toHaveTextContent(/Could not be judged|Accounts are wrong|Problems in parts/));
    expect(within(projects).getByRole('button', { name: `Show ${held.length - rows.length} more` })).toBeVisible();
  });

  it('reads well before the whole report has been read, with no number that isn’t known', async () => {
    const blank = (account: Record<string, unknown>) => ({ ...account, counts: null, largest_finding: null });
    const { container } = show(<MinistryGroupPage slug='health' />, {
      '/audit-records/ministries/health': () => ({
        ...HEALTH, counts: null, largest_finding: null, absent_reason: 'report_not_read_to_the_end',
        offices: HEALTH.offices.map(blank), projects: HEALTH.projects.map(blank), others: HEALTH.others.map(blank),
      }),
      '/audit-records/findings': () => ({ ...UNREAD, absent_reason: 'report_not_read_to_the_end' }),
    }, '/audits/ministries/health');
    await waitFor(() => expect(container.textContent).toMatch(/still reading/i));
    await screen.findByRole('heading', { name: /What the auditor found in medical services/i });
    await waitFor(() => expect(container.textContent).not.toMatch(/Loading/));
    expect(container.textContent).not.toMatch(/raised nothing|\b0 findings|no findings|NaN|null|undefined/i);
  });
});

it('lists every ministry group, and says so when the list doesn’t load', async () => {
  const { unmount } = show(<MinistriesPage />, {}, '/audits/ministries');
  await waitFor(() => {
    const links = screen.getAllByRole('link').map(link => link.getAttribute('href'));
    for (const { slug } of sample('s2-ministries-cut-to-3-groups').groups) expect(links.some(href => href?.startsWith(`/audits/ministries/${slug}`))).toBe(true);
  });
  unmount();
  show(<MinistriesPage />, { '/audit-records/ministries': down }, '/audits/ministries');
  expect(await screen.findByRole('button', { name: /try again/i })).toBeVisible();
});

describe('Money not accounted for', () => {
  it('shows what each was for with its amount, and never adds them up', async () => {
    const { container } = show(<UnaccountedPage />, {}, '/accountability/unaccounted-funds');
    expect(screen.getByRole('heading', { level: 1, name: 'Money not accounted for' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 3, name: 'Sent to another fund' }).closest('li')).toHaveTextContent('KES 1.96B');
    expect(container).toHaveTextContent('Amounts are not added up.');
    expect(container.textContent).not.toMatch(/\btotal\b|missing/i);
  });

  it('opens each report at the page, and prints the page alone when the report is gone', async () => {
    show(<UnaccountedPage />, {}, '/accountability/unaccounted-funds');
    const card = (name: string) => screen.getByRole('heading', { level: 3, name }).closest('li')!;
    await waitFor(() => expect(within(card('Sent to another fund')).getByRole('link', { name: /p\. 411/ })).toHaveAttribute('href', expect.stringMatching(/#page=411$/)));
    const gone = sample('s1-report-list').reports.filter((report: { url: string | null }) => !report.url).map((report: { key: string }) => report.key);
    expect(gone.length).toBeGreaterThan(0);
    expect(within(card('Grants')).queryByRole('link', { name: /p\. 410/ })).toBeNull();
    expect(card('Grants')).toHaveTextContent('p. 410');
  });

  it('keeps the kind in the address, shows only those, and links each office', () => {
    show(<UnaccountedPage />, {}, '/accountability/unaccounted-funds');
    fireEvent.click(screen.getByRole('button', { name: 'Vehicles and property' }));
    expect(window.location.search).toBe('?kind=property');
    expect(screen.getAllByRole('heading', { level: 3 }).map(({ textContent }) => textContent))
      .toEqual(['What the assembly owns', 'Vehicles', 'A government car', 'Four project vehicles']);
    expect(screen.getByRole('link', { name: 'Broadcasting' })).toHaveAttribute('href', expect.stringMatching(/^\/audits\/ministries\/energy-roads-ict\?office=1123&finding=/));
    expect(screen.getByText('No amount given')).toBeVisible();
  });
});

it('names an account’s office only when the auditor’s own name for the account does', () => {
  expect(namesOffice('Receiver of Revenue Financial Statements - State Department for Immigration and Citizen Affairs', 'State Department for Immigration and Citizen Services')).toBe(true);
  expect(namesOffice('E-Citizen Revenue Accountability Statements - The National Treasury', 'The National Treasury')).toBe(true);
  expect(namesOffice('Consolidated Fund Services – Pension and Gratuities', 'The National Treasury')).toBe(false);
  expect(namesOffice('Public Trustee of Kenya', 'State Law Office and Department of Justice')).toBe(false);
});

it('prints an old problem in the server’s plain words, or the auditor’s, with the ones raised again first', () => {
  const issue = (title: string, plain: string | null, raised_again: boolean | null = null) => ({ title, plain, raised_again });
  const [{ sw, headings: [common] }] = COMMON_PROBLEMS_SW;
  const issues = [issue('Zebra Crossing Ledger', null), issue(common, 'The server’s words'), issue('Late Bridge', 'A late bridge', true)];
  expect(oldProblems('none', issues, 'en').map(({ title }) => title)).toEqual(['A late bridge', 'Zebra Crossing Ledger', 'The server’s words']);
  expect(oldProblems('none', issues, 'sw').map(({ title }) => title)).toEqual(['A late bridge', 'Zebra Crossing Ledger', sw]);
});

it('keeps Public health’s 19 old problems, which the server could not read', () => {
  const lines = oldProblems('1083', [], 'en');
  expect(lines).toHaveLength(19);
  expect(lines.filter(({ again }) => again)).toHaveLength(6);
  expect(oldProblems('none', [], 'en')).toEqual([]);
});

it('orders the offices by verdict, then the biggest amount, then the number of findings', () => {
  const office = (id: string, verdict: string, kes: number | null, total: number) => ({ id, name: id, verdict, counts: { total }, largest_finding: total ? { amount: kes === null ? null : { kes, label: '' } } : null });
  const group = { slug: 'energy-roads-ict', offices: [office('none', 'clean', null, 9), office('energy', 'clean', 22e9, 13), office('few', 'clean', null, 2), office('petroleum', 'clean', 304e9, 4), office('wrong', 'parts', 1e6, 1), office('nothing', 'clean', null, 0)] };
  expect(officeCards(group as unknown as MinistryGroup).map(({ id }) => id)).toEqual(['wrong', 'petroleum', 'energy', 'none', 'few', 'nothing']);
  expect(officeCards({ ...HEALTH, offices: [...HEALTH.offices].reverse() }).map(({ id }) => id)).toEqual(['1082', '1083']);
});

it('puts the biggest piece of a torn note first, but leaves pairs, years and steps alone', () => {
  const order = (...pieces: [string, number, boolean?][]) => biggestPieceFirst({ plain: { parts: pieces.map(([label, kes, wrong = false]) => ({ label, kes, wrong })) } } as unknown as AuditFinding).plain!.parts!.map(({ label }) => label);
  expect(order(['Primary', 7.6], ['Junior school', 30.4], ['Day secondary', 54.8])).toEqual(['Day secondary', 'Junior school', 'Primary']);
  expect(order(['New work', 4], ['Price rises', 5])).toEqual(['Price rises', 'New work']);
  for (const [first, second, wrong] of [
    ['Received', 'Not received', true], ['In both records', 'Not explained', true], ['Budget', 'Above the budget', true], ['Sent to the department', 'Still due'], ['Paid', 'Owed'], ['First payment', 'Second payment'],
    ['The year before', 'This year'], ['Last year', 'Added this year'], ['Phase 1', 'Phase 2'], ['2023/24', '2024/25'],
  ] as [string, string, boolean?][]) expect(order([first, 1], [second, 9, wrong])).toEqual([first, second]);
  const none = { plain: null } as unknown as AuditFinding;
  expect(biggestPieceFirst(none)).toBe(none);
});

describe('old problems matched by hand, on the page', () => {
  const held = (year: string) => ({ ...HEALTH, year, not_yet_fixed: [
    { ...HEALTH.not_yet_fixed[0], account: '1082', count: null, issues: [{ title: 'Delayed Construction of Kisii Cancer Centre', plain: null, raised_again: false }] },
    { ...HEALTH.not_yet_fixed[0], account: '1083', count: null, issues: [], text: 'The auditor’s own table.' },
  ] });
  const open = async (year: string, office: string) => {
    const view = show(<MinistryGroupPage slug='health' />, { '/audit-records/ministries/health': () => held(year) }, `/audits/ministries/health?office=${office}`);
    const title = await screen.findByRole('heading', { name: /not (yet )?fixed|not.*fixed/i });
    const text = title.closest('section')!.textContent!;
    view.unmount();
    return text;
  };
  it('are said of the 2024/25 report and of no other', async () => {
    expect(await open('2024/25', '1082')).toMatch(/Kisii Cancer Centre.*again/i);
    expect(await open('2025/26', '1082')).not.toMatch(/again/i);
    expect(await open('2024/25', '1083')).toContain('No climate change reports');
    const later = await open('2025/26', '1083');
    expect(later).toContain('The auditor’s own table.');
    expect(later).not.toContain('No climate change reports');
  });
});
