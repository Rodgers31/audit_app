import { readFileSync } from 'fs';
import { YearsProvider } from '@/components/YearsProvider';
import { TYPED_YEARS, type Years } from '@/lib/years';
import { join } from 'path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import CountyDetailPage, { generateMetadata } from '@/app/counties/[id]/page';
import CountyPageClient from '@/app/counties/[id]/CountyPageClient';
import CountyLoading from '@/app/counties/[id]/loading';
import { tabFrom, viewFrom, viewQuery } from '@/app/counties/[id]/countyView';
import { billsTitle } from '@/app/counties/[id]/county/Bills';
import { noteUnit } from '@/app/counties/[id]/county/MoneyTab';
import { CANCELLED, UNACCOUNTED } from '@/data/pages/countyNairobi';
import { apiClient } from '@/lib/api/axios';
import { LangProvider } from '@/lib/i18n/LangProvider';
import { allCounties } from '@/test-support/allCounties';

// On the server every read has its own client. This test runs the server's part in a browser, where they'd share one.
jest.mock('@/lib/react-query/getQueryClient', () => ({
  getQueryClient: () => new (jest.requireActual('@tanstack/react-query').QueryClient)({ defaultOptions: { queries: { retry: false } } }),
}));
jest.mock('@/lib/api/axios', () => ({ apiClient: { get: jest.fn() } }));
jest.mock('next/cache', () => ({ unstable_cache: (read: unknown) => read }));
jest.mock('next/server', () => ({ connection: jest.fn() }));
const mockReplace = jest.fn();
jest.mock('next/navigation', () => {
  const { useSyncExternalStore } = jest.requireActual('react');
  const listen = (tell: () => void) => { window.addEventListener('address', tell); return () => window.removeEventListener('address', tell); };
  const useAddress = (part: 'search' | 'pathname'): string => useSyncExternalStore(listen, () => window.location[part], () => '');
  return {
    useSearchParams: () => new URLSearchParams(useAddress('search')), usePathname: () => useAddress('pathname'),
    useParams: () => ({ id: useAddress('pathname').split('/')[2] }), useRouter: () => ({ replace: mockReplace }),
    notFound: () => { throw new Error('not found page'); },
  };
});
let mockArrived = false;
jest.mock('@/lib/navigation/historyGuard', () => ({ ...jest.requireActual('@/lib/navigation/historyGuard'), takeHistoryArrival: () => { const arrived = mockArrived; mockArrived = false; return arrived; } }));
let mockSignedIn = false;
let mockItems: object[] = [];
const mockAdd = jest.fn(), mockRemove = jest.fn();
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ isAuthenticated: mockSignedIn }) }));
jest.mock('@/lib/auth/WatchlistProvider', () => ({ useWatchlist: () => ({ items: mockItems, add: mockAdd, remove: mockRemove }) }));
jest.mock('@/components/county/CountyFollowEmail', () => ({ __esModule: true, default: ({ countyId }: { countyId: string }) => <p>Report emails for {countyId}</p> }));

/** What our server answered for six counties on 23 December 2026, with long findings cut short. */
const real: Record<string, unknown> = JSON.parse(readFileSync(join(__dirname, 'fixtures/records/s7-county-pages.json'), 'utf8'));
const { verdicts } = allCounties();
const same = (address: string) => {
  const [path, query = ''] = address.split('?');
  const asked = new URLSearchParams(query);
  asked.sort();
  return `${path}?${asked}`;
};
const answers = new Map(Object.entries({ ...real, '/audit-records/verdicts?scope=county': verdicts }).map(([address, answer]) => [same(address), answer]));
const get = apiClient.get as jest.Mock;

type Changes = Record<string, (answer: any) => unknown>;
/** Answers as the server did. A change is applied to a copy of any answer whose address contains its key. */
function serve(changes: Changes = {}) {
  get.mockImplementation((address: string) => {
    if (!answers.has(same(address))) return Promise.reject(new Error(`Not in the sample: ${address}`));
    const answer = JSON.parse(JSON.stringify(answers.get(same(address))));
    const change = Object.entries(changes).find(([part]) => address.includes(part));
    return change ? Promise.resolve().then(() => ({ data: change[1](answer) })) : Promise.resolve({ data: answer });
  });
}

const show = (page: React.ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><LangProvider>{page}</LangProvider></QueryClientProvider>);
/** A zero where a figure is missing */
const NO_MONEY = /KES 0(\.0+)?[BM]?(?![.\d])/;
const LOADING = /Loading .+’s figures/;
async function open(id: string, asked = '', years: Years = TYPED_YEARS) {
  window.history.replaceState(null, '', `/counties/${id}${asked}`);
  const view = show(<YearsProvider years={years}><CountyPageClient id={id} /></YearsProvider>);
  await waitFor(() => expect(view.container).not.toHaveTextContent(LOADING));
  return view.container;
}
// The test page has no dialogs of its own.
beforeAll(() => { HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; });
const press = (element: HTMLElement) => act(async () => { fireEvent.click(element); window.dispatchEvent(new Event('address')); });
const box = (name: string | RegExp) => screen.getByRole('region', { name });

beforeEach(() => { get.mockReset(); serve(); mockReplace.mockReset(); mockArrived = false; mockAdd.mockReset(); mockRemove.mockReset(); mockSignedIn = false; mockItems = []; window.localStorage.clear(); });

describe('the address', () => {
  it('keeps old links to a tab working', () => {
    expect(['budget', 'audit', 'accountability', 'money', 'auditor', 'scores', 'overview', 'nonsense', 'constructor', null].map(tabFrom))
      .toEqual(['money', 'auditor', 'scores', 'money', 'auditor', 'scores', 'overview', 'overview', 'overview', 'overview']);
    expect(viewFrom(new URLSearchParams('tab=audit&fy=2023&layout=table&view=all&p=3'), 'nairobi', '2024/25')).toMatchObject({ tab: 'auditor', year: '2024/25', level: 'all', office: 'whole', finding: null });
  });

  it('holds the year, the level, the office and the open finding', () => {
    const view = { tab: 'auditor', year: '2022/23', level: 'serious', office: 'assembly', finding: 'oag:abc:p1:2', beside: 'kiambu' } as const;
    expect(viewFrom(new URLSearchParams(viewQuery(view, '2024/25')), 'nairobi', '2024/25')).toEqual(view);
    expect(viewQuery({ tab: 'overview' })).toBe('');
    // A county can't be compared with itself.
    expect(viewFrom(new URLSearchParams('tab=auditor&with=nairobi&year=1999/00'), 'nairobi', '2024/25')).toMatchObject({ beside: null, year: '2024/25' });
  });
});

describe('Overview', () => {
  it('opens Nairobi with its verdict, bills, building money, findings and grades', async () => {
    const page = await open('nairobi');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Nairobi County');
    expect(page).toHaveTextContent('4.40 million people in the 2019 census. Governor Sakaja Arthur Johnson.');
    expect(box('The auditor found problems in parts of Nairobi’s accounts')).toHaveTextContent('44 of 47 counties got the same one, and only Makueni’s was clean.');
    expect(screen.getByRole('link', { name: 'See all 272 findings' })).toHaveAttribute('href', '?tab=auditor&year=all');
    expect(box('Nairobi owes suppliers almost twice a year’s budget')).toHaveTextContent('KES 86.90B');
    // 3.82 of 13.42 is 28.46. Its one decimal, 28.5, must not round it up to 29.
    expect(box('The salaries money was spent, but not the building money')).toHaveTextContent('28 of every 100');
    expect(box('The auditor has raised 272 findings in five years')).toHaveTextContent('181 are about the county executive, and 91 about the assembly.');
    expect(box('More about Nairobi')).toHaveTextContent('57 projects meant to cost KES 2.24B');
  });

  it('gives a grade’s letter from one scale, with its bands beside it', async () => {
    await open('nairobi');
    const grades = box('How Nairobi’s two grades add up');
    expect(grades).toHaveTextContent('Money management: needs work');
    expect(grades).toHaveTextContent('Audit record: needs work');
    expect(grades).toHaveTextContent('A from 85, B from 70, C from 55, D from 40, F below 40.');
  });

  it.each([
    ['makueni', 'Makueni got the only clean report of 47', 'It means the accounts can be trusted.'],
    ['tana-river', 'Tana River’s accounts are wrong, the auditor says', '2 of 47 counties got the same one'],
    ['kericho', 'Kericho’s accounts are wrong, the auditor says', '2 of 47 counties got the same one'],
  ])('tells %s’s own verdict', async (id, title, line) => {
    await open(id);
    expect(box(title)).toHaveTextContent(line);
  });

  it('shows the auditor’s most serious findings first, and never adds amounts up', async () => {
    const page = await open('tana-river');
    const cards = within(box(/accounts are wrong/)).getAllByRole('article');
    expect(cards).toHaveLength(2);
    cards.forEach(card => expect(card).toHaveTextContent('Serious'));
    expect(page).toHaveTextContent('Not added up, because some may overlap.');
    expect(page).not.toHaveTextContent(/total flagged|in all, KES/i);
  });

  it('says why Nandi has no bills, and never prints a zero for them', async () => {
    const page = await open('nandi');
    expect(box('Nandi’s unpaid bills')).toHaveTextContent('Nandi did not report its unpaid bills for 30 June 2026.');
    expect(page).not.toHaveTextContent(NO_MONEY);
    expect(box('How Nandi’s two grades add up')).not.toHaveTextContent('Unpaid bills, of');
  });

  it('keeps red for bills above a quarter of a year’s budget', async () => {
    await open('makueni');
    const bills = box(/^Makueni owes suppliers 3 shillings for every 100/);
    expect(bills.querySelector('[data-wrong]')).toBeNull();
  });

  it.each([[null, 'billsOf'], [0.4, 'billsLittle'], [1.2, 'billsOne'], [25, 'billsShare'], [101, 'billsMore'], [180, 'billsTwice'], [194.8, 'billsTwice'], [230, 'billsMoreThanTwice']])('sizes the bills at %s%%', (percent, word) => {
    expect(billsTitle(((key: string) => key) as never, 'X', percent)).toBe(word);
  });

  it('keeps no figure and no worry apart: an answer that failed says so', async () => {
    get.mockImplementation((address: string) => address.startsWith('/budget-records') ? Promise.reject(new Error('down')) : Promise.resolve({ data: answers.get(same(address)) }));
    const page = await open('nairobi');
    expect(screen.getAllByText('Did not load').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Try again' })[0]).toBeEnabled();
    expect(page).not.toHaveTextContent('No figure');
    // What did load still shows.
    expect(box('The auditor found problems in parts of Nairobi’s accounts')).toBeVisible();
  });
});

describe('who runs the county', () => {
  const read = async (id: string) => { await open(id); await press(screen.getByRole('button', { name: /^Who runs/ })); return screen.findByRole('dialog'); };

  it('names the governor and deputy with the publisher and the day we checked', async () => {
    const sheet = await read('nairobi');
    expect(sheet).toHaveTextContent('Sakaja Arthur Johnson');
    const links = within(sheet).getAllByRole('link').map(link => link.getAttribute('href'));
    expect(links).toEqual(['https://cog.go.ke/current-governors/', 'https://cog.go.ke/current-deputy-governors/']);
    expect(sheet).toHaveTextContent('Council of Governors, checked 22 December 2026');
  });

  it('prints no name without a dated source, though the server sends one', async () => {
    serve({ '/counties/kericho/comprehensive': answer => ({ ...answer, officials_source: { ...answer.officials_source, governor: { ...answer.officials_source.governor, fetched_at: null } } }) });
    const sheet = await read('kericho');
    expect(document.body).not.toHaveTextContent('Erick Kipkoech Mutai');
    expect(sheet).toHaveTextContent('No name with a dated source yet');
  });
});

describe('Money', () => {
  it('shows what Nairobi got and spent, late salaries, travel and old bills', async () => {
    const page = await open('nairobi', '?tab=money');
    expect(box('Nairobi planned KES 44.6B, got 37.9B and spent 33.1B')).toHaveTextContent('Never came inKES 6.70B');
    const raised = box('Nairobi raised 72 of every 100 shillings it aimed for');
    expect(raised).toHaveTextContent('Land rates');
    expect(raised).toHaveTextContent('51 of every 100 it aimed for');
    expect(raised).toHaveTextContent('KES 59.09B');
    expect(box('Nairobi paid 10 of 12 months of salaries')).toHaveTextContent('It ran a bank overdraft of KES 3.26B');
    expect(within(box('Nairobi paid 10 of 12 months of salaries')).getAllByText(/: not paid$/)).toHaveLength(2);
    expect(page).toHaveTextContent('And 135 people to games in Kampala');
    // Dropped by the owner: the bills do have an age, and the assembly's are in them.
    expect(page).not.toHaveTextContent(/No date given|have no dates/);
  });

  it('leaves out what was only read for Nairobi, and says so', async () => {
    const page = await open('west-pokot', '?tab=money');
    expect(page).not.toHaveTextContent(/months of salaries|no breakdown/);
    expect(page).toHaveTextContent('Late salaries, overdrafts and travel');
    expect(page).toHaveTextContent('The lines printed on p. 900 of the report do not add up to the total under them, so they are not shown.');
  });

  it('gives the reason for each figure Nandi has not published', async () => {
    const page = await open('nandi', '?tab=money');
    expect(page).toHaveTextContent('The report gives this county’s own income as one figure, with no list.');
    // That one figure still gets its row, or the biggest part of the income would be missing.
    expect(page).toHaveTextContent('Taxes, fees and charges');
    expect(box('Unpaid bills by age')).toHaveTextContent('Nandi did not report how old its unpaid bills are.');
    expect(page).not.toHaveTextContent(NO_MONEY);
  });

  it('picks a note small enough to see and big enough to fit', () => {
    expect([6.73e9, 0.64e9, 0.45e9, 2e6, 40e9].map(noteUnit)).toEqual([250e6, 25e6, 25e6, 0.5e6, 500e6]);
  });
});

describe('What the auditor found', () => {
  it.each(['auditor', 'audit'])('opens the finding that a link to ?tab=%s names', async tab => {
    const key = 'oag:033e2aa26aa7:p51:78';
    await open('tana-river', `?tab=${tab}&year=2024-25&finding=${encodeURIComponent(key)}`);
    const rows = screen.getAllByRole('button', { expanded: true });
    expect(rows).toHaveLength(1);
    const { findings } = answers.get(same('/audit-records/findings?scope=county&county=tana-river&year=2024/25&page=1&limit=50')) as unknown as { findings: { key: string; text: string }[] };
    const words = findings.find(finding => finding.key === key)!.text.slice(0, 60).trim().replace(/\s+/g, ' ');
    expect(document.getElementById(rows[0].getAttribute('aria-controls')!)).toHaveTextContent(words);
  });

  it('lists every finding of the newest year, serious first', async () => {
    await open('tana-river', '?tab=auditor');
    expect(screen.getByRole('heading', { name: '43 findings in the newest audit' })).toBeVisible();
    const headings = screen.getAllByRole('heading', { level: 3 }).map(item => item.textContent);
    expect(headings.findIndex(text => /^Serious/.test(text!))).toBeLessThan(headings.findIndex(text => /^Warnings/.test(text!)));
    expect(box('Tana River’s accounts are wrong, the auditor says')).toHaveTextContent('Only 2 of 47 counties got this verdict for 2024/25.');
    expect(screen.getByText(/No finding is proof that money was lost/)).toBeVisible();
  });

  it('changes the office and the level in the address, and counts what is left', async () => {
    await open('tana-river', '?tab=auditor');
    await act(async () => { fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'assembly' } }); window.dispatchEvent(new Event('address')); });
    expect(window.location.search).toContain('office=assembly');
    const kept = (answers.get(same('/audit-records/findings?scope=county&county=tana-river&year=2024/25&page=1&limit=50')) as unknown as { findings: { office: string }[] }).findings.filter(item => /assembly/i.test(item.office)).length;
    expect(kept).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { name: `${kept} findings in the newest audit` })).toBeVisible();
    expect(screen.getByRole('link', { name: '28 serious' })).toHaveAttribute('href', '?tab=auditor&year=all&level=serious#findings');
  });

  it('leads back to two counties side by side', async () => {
    await open('tana-river', '?tab=auditor&with=nairobi');
    const back = screen.getByRole('navigation', { name: 'Back to side by side' });
    expect(within(back).getByRole('link', { name: 'Tana River 203' })).toHaveAttribute('aria-current', 'page');
    expect(within(back).getByRole('link', { name: 'Nairobi 272' })).toHaveAttribute('href', '/counties/nairobi?tab=auditor&year=all&with=tana-river');
    expect(within(back).getByRole('link', { name: 'Back to side by side' })).toHaveAttribute('href', '/counties/compare?ids=tana-river,nairobi');
  });
});

describe('Scores', () => {
  it('never says a county gave no figure for its bills when the report has one', async () => {
    serve({ 'nairobi/comprehensive': answer => {
      answer.financial_health.components = answer.financial_health.components.filter((part: { name: string }) => part.name !== 'pending_bills');
      return answer;
    } });
    await open('nairobi', '?tab=scores');
    expect(await screen.findByText('Money, out of 100')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/gave no figure|share the other half/);
  });

  it('says how many counties do better, and that tied counties share a grade', async () => {
    await open('nairobi', '?tab=scores');
    const money = box('Money management: D, needs work');
    expect(money).toHaveTextContent('38 of 47 counties have a better grade.');
    expect(money).toHaveTextContent('Bills above 25% of a year’s budget score zero, and Nairobi’s are 195%.');
    expect(within(money).getAllByRole('listitem').map(item => item.lastElementChild!.textContent)).toEqual(['1', '10', '27', '8', '1']);
    expect(within(box('Audit record: D, needs work')).getAllByRole('listitem').map(item => item.lastElementChild!.textContent)).toEqual(['0', '1', '25', '19', '2']);
    await press(within(money).getByRole('button', { name: 'See every county’s grade' }));
    expect(within(await screen.findByRole('dialog')).getAllByRole('link')).toHaveLength(47);
  });

  it('gives Makueni every audit point, because its verdict is clean', async () => {
    await open('makueni', '?tab=scores');
    const money = box('Money management: A, strong');
    expect(money).toHaveTextContent('Auditor’s verdict, of 5050.0');
    expect(money).toHaveTextContent('Half of the score comes from the audit.');
  });

  it.each(['nairobi', 'makueni', 'tana-river', 'kericho', 'nandi', 'west-pokot'])('adds up to the score for %s', async id => {
    await open(id, '?tab=scores');
    for (const region of [box(/^Money management:/), box(/^Audit record:/)]) {
      const numbers = Array.from(region.querySelectorAll('dl dd, table td:last-child')).map(cell => Number(cell.textContent!.replace('−', '-')));
      expect(numbers.length).toBeGreaterThan(2);
      const total = numbers.pop()!;
      expect(Math.abs(Math.min(100, Math.max(0, numbers.reduce((sum, value) => sum + value, 0))) - total)).toBeLessThan(1);
    }
  });
});

describe('the buttons', () => {
  it('asks a visitor to sign in before following or saving', async () => {
    const asked = jest.fn();
    window.addEventListener('open-auth-modal', asked);
    await open('nairobi');
    await press(screen.getByRole('button', { name: 'Follow' }));
    await press(screen.getByRole('button', { name: 'Save as PDF' }));
    window.removeEventListener('open-auth-modal', asked);
    expect(asked).toHaveBeenCalledTimes(2);
    expect(mockAdd).not.toHaveBeenCalled();
    expect(screen.queryByText(/Report emails/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Compare' })).toHaveAttribute('href', '/counties/compare?ids=nairobi');
  });

  it('knows a county that was followed from an older address', async () => {
    mockSignedIn = true;
    mockItems = [{ id: 7, item_type: 'county', item_id: '001' }];
    await open('nairobi');
    expect(await screen.findByText('Report emails for 001')).toBeVisible();
    await press(screen.getByRole('button', { name: 'Following', pressed: true }));
    expect(mockRemove).toHaveBeenCalledWith(7);
  });

  it('does not offer emails to someone signed out, even with a stale list', async () => {
    mockItems = [{ id: 7, item_type: 'county', item_id: '001' }];
    await open('nairobi');
    expect(screen.queryByText(/Report emails/)).toBeNull();
  });

  it('remembers the county for the Counties page', async () => {
    await open('tana-river');
    expect(window.localStorage.getItem('auditgava:last-viewed-county')).toBe('tana-river');
  });
});

describe('from the server', () => {
  const page = (id: string, asked: Record<string, string> = {}) => CountyDetailPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve(asked) });

  it.each([['001', {}], ['nairobi', { tab: 'money' }], ['tana-river', { tab: 'auditor' }], ['nairobi', { tab: 'scores' }]])('%s %o arrives with its figures, and asks for nothing twice', async (id, asked) => {
    window.history.replaceState(null, '', `/counties/${id}?${new URLSearchParams(asked as Record<string, string>)}`);
    const ready = await page(id, asked as Record<string, string>);
    const count = get.mock.calls.length;
    const { container } = show(ready);
    expect(container).not.toHaveTextContent(LOADING);
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(count);
  });

  it('shows the missing page only when the county is known not to exist', async () => {
    get.mockRejectedValue({ isAxiosError: true, response: { status: 404, data: { detail: 'County not found' } } });
    await expect(page('narnia')).rejects.toThrow('not found page');
    get.mockRejectedValue(new Error('down'));
    await expect(page('narnia')).rejects.toThrow('did not load');
  });

  it('names the tab in the title', async () => {
    const parent = Promise.resolve({}) as never;
    const title = async (tab?: string) => (await generateMetadata({ params: Promise.resolve({ id: 'nairobi' }), searchParams: Promise.resolve(tab ? { tab } : {}) }, parent)).title;
    expect(await title()).toEqual({ absolute: 'Nairobi County: its money, bills and audits | AuditGava' });
    expect(await title('audit')).toEqual({ absolute: 'What the auditor found in Nairobi County | AuditGava' });
  });
});

describe('while it loads', () => {
  it('names the county and gives no figure', () => {
    window.history.replaceState(null, '', '/counties/001');
    show(<CountyLoading />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Nairobi County');
    expect(screen.getByText('Loading Nairobi’s figures')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/KES|\d{4}\/\d{2}|available/i);
  });

  it('opens the county again only when Back or Forward brought the reader to it', () => {
    window.history.replaceState(null, '', '/counties/nairobi');
    show(<CountyLoading />).unmount();
    expect(mockReplace).not.toHaveBeenCalled();
    mockArrived = true;
    show(<CountyLoading />);
    expect(mockReplace.mock.calls).toEqual([[window.location.href, { scroll: false }]]);
  });
});

it('gives every fact read by hand its report, page and the auditor’s words', () => {
  expect(UNACCOUNTED.source).toMatchObject({ page: 28, url: expect.stringMatching(/^https:\/\/oagkenya\.go\.ke\//) });
  expect(UNACCOUNTED.words).toContain('Kshs.8.37 Billion');
  expect(UNACCOUNTED.words).toContain('Kshs.855 Million');
  for (const { page, report, words, kes, payments, year } of CANCELLED) {
    expect(page).toBeGreaterThan(0);
    expect(report).toContain(year);
    for (const number of [kes, payments]) expect(words).toContain(number.toLocaleString('en-GB'));
  }
});

describe('a note kept with a figure', () => {
  const noted = (about: string) => ({ '/budget-records/counties/nairobi': (answer: any) => ({ ...answer, notes: [{ about, text: `A note on ${about}.`, source: answer.spending.source }] }) });
  const moneyBox = /^Nairobi planned/, paidBox = 'The salaries money was spent, but not the building money';

  it.each([
    ['budget', '?tab=money', moneyBox], ['spent', '?tab=money', moneyBox], ['budget', '', paidBox], ['spent', '', paidBox],
    ['stalled', '', 'More about Nairobi'],
  ])('on %s is in the box that shows it, at "%s"', async (about, tab, name) => {
    serve(noted(about));
    const page = await open('nairobi', tab);
    expect(box(name)).toHaveTextContent(`A note on ${about}.`);
    // Once on the tab, and in no other box.
    expect(page.textContent!.split(`A note on ${about}.`)).toHaveLength(2);
  });
});

describe('a link to one finding', () => {
  const list = (county: string) => answers.get(same(`/audit-records/findings?scope=county&county=${county}&year=2024/25&page=1&limit=50`)) as unknown as { findings: { key: string }[] };
  const next: Years = { ...TYPED_YEARS, county_audit: '2025/26' };
  const key = 'oag:033e2aa26aa7:p51:78';

  it('always says the year, and a list of findings only when it isn’t the newest', () => {
    expect(viewQuery({ tab: 'auditor', year: '2024/25', finding: 'a' }, '2024/25')).toBe('?tab=auditor&year=2024-25&finding=a');
    expect(viewQuery({ tab: 'auditor', year: '2024/25', finding: null }, '2024/25')).toBe('?tab=auditor');
  });

  /** A year on: the newest audit has other findings, and the one before it has those we know. */
  const aYearOn = () => {
    const known = new Map(answers);
    const empty = { ...list('tana-river'), year: '2025/26', findings: list('tana-river').findings.slice(0, 2).map((finding, i) => ({ ...finding, key: `new:${i}`, year: '2025/26' })), total: 2, pages: 1 };
    get.mockImplementation((address: string) => {
      const answer = address.includes('year=2025') ? empty : known.get(same(address));
      return answer ? Promise.resolve({ data: JSON.parse(JSON.stringify(answer)) }) : Promise.reject(new Error(address));
    });
  };
  const asked = (year: string) => get.mock.calls.filter(([address]) => address.includes('/findings') && new URLSearchParams(address.split('?')[1]).get('year') === year).length;
  const settle = () => act(async () => { await new Promise(done => setTimeout(done, 20)); window.dispatchEvent(new Event('address')); await new Promise(done => setTimeout(done, 20)); });

  it('shared before links said the year opens in the audit before the newest one', async () => {
    aYearOn();
    await open('tana-river', `?tab=auditor&finding=${encodeURIComponent(key)}`, next);
    await settle();
    expect(window.location.search).toBe(`?tab=auditor&year=2024-25&finding=${encodeURIComponent(key)}`);
    expect(screen.getByRole('heading', { name: '43 findings in 2024/25' })).toBeVisible();
    expect(screen.getAllByRole('button', { expanded: true })).toHaveLength(1);
  });

  it.each([
    ['is in the newest audit', 'finding=new:1'], ['says its year', 'year=2025-26&finding=gone'],
  ])('that %s looks nowhere else', async (_, link) => {
    aYearOn();
    await open('tana-river', `?tab=auditor&${link}`, next);
    await settle();
    expect(asked('2024/25')).toBe(0);
    expect(screen.getByRole('heading', { name: '2 findings in the newest audit' })).toBeVisible();
  });

  it('to one in neither audit stays on the newest', async () => {
    aYearOn();
    await open('tana-river', '?tab=auditor&finding=gone', next);
    await settle();
    expect(asked('2024/25')).toBe(1);
    expect(screen.getByRole('heading', { name: '2 findings in the newest audit' })).toBeVisible();
  });
});

describe('once there is an audit for 2025/26', () => {
  const next: Years = { ...TYPED_YEARS, county_audit: '2025/26' };
  const aYearOn = () => serve({
    '/audit-records/verdicts': answer => ({ ...answer, places: answer.places.map((place: any) => ({ ...place, verdicts: place.verdicts.map((verdict: any) => ({ ...verdict, year: '2025/26' })) })) }),
  });

  it('counts six years of findings, on the Overview and in the list', async () => {
    aYearOn();
    await open('nairobi', '', next);
    expect(box('The auditor has raised 272 findings in six years')).toBeVisible();
  });
  it('offers all six years in the list', async () => {
    // Two findings for each audit.
    const list = answers.get(same('/audit-records/findings?scope=county&county=tana-river&year=2024/25&page=1&limit=50')) as unknown as { findings: object[] };
    get.mockImplementation((address: string) => {
      const year = address.includes('/findings') && new URLSearchParams(address.split('?')[1]).get('year');
      const answer = year ? { ...list, year, total: 2, pages: 1, findings: list.findings.slice(0, 2).map((finding, i) => ({ ...finding, key: `${year}:${i}`, year })) } : answers.get(same(address));
      return answer ? Promise.resolve({ data: JSON.parse(JSON.stringify(answer)) }) : Promise.reject(new Error(address));
    });
    await open('tana-river', '?tab=auditor&year=all', next);
    expect(screen.getByRole('heading', { name: '12 findings in six years' })).toBeVisible();
    expect(screen.getByRole('option', { name: 'All six years' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '28 serious' }).parentElement).toHaveTextContent(/in six years$/);
    expect(document.body).not.toHaveTextContent(/five years/);
  });

  it('names page 13 only for the report it was read in', async () => {
    await open('tana-river', '?tab=auditor');
    expect(screen.getByRole('link', { name: /p\. 13, how verdicts are given/ })).toHaveAttribute('href', expect.stringMatching(/#page=13$/));
    cleanup();
    aYearOn();
    await open('tana-river', '?tab=auditor', next);
    expect(screen.getByText(/There are four verdicts/)).toBeVisible();
    expect(screen.queryByText(/how verdicts are given/)).toBeNull();
  });
});
