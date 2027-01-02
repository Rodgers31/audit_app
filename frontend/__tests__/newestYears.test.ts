/** @jest-environment node */
/** The county pages ask which years to show, and no visit waits longer for it. */
import { isValidElement, type ReactNode } from 'react';
import type { DehydratedState } from '@tanstack/react-query';
import { readFileSync } from 'fs';
import { apiClient } from '@/lib/api/axios';
import { TYPED_YEARS, type Years } from '@/lib/years';

jest.mock('next/server', () => ({ connection: () => Promise.resolve() }));
jest.mock('next/cache', () => ({ unstable_cache: (read: () => Promise<string>) => read }));
jest.mock('@/lib/api/axios', () => ({ apiClient: { get: jest.fn() } }));
jest.mock('@/lib/fiscal/pageSnapshot', () => ({
  ...jest.requireActual('@/lib/fiscal/pageSnapshot'),
  pageSnapshot: async (_name: string, fill: (client: import('@tanstack/react-query').QueryClient) => Promise<void>) => {
    const { QueryClient, dehydrate } = jest.requireActual('@tanstack/react-query');
    const client = new QueryClient();
    await fill(client);
    return dehydrate(client);
  },
}));
jest.mock('@/app/debt/DebtPageClient', () => () => null);

const sample = (name: string) => JSON.parse(readFileSync(`__tests__/fixtures/records/${name}.json`, 'utf8'));
const get = apiClient.get as jest.Mock;
const next: Years = { county_spending: '2026-27', national_spending: '2026-27', plan: '2027-28', county_audit: '2025/26', national_audit: '2025/26' };
const answer = (years?: unknown) => ({ data: { ...(sample('s3-periods') as object), ...(years ? { years } : {}) } });
/** A server that hasn't heard any years yet. */
function fresh() {
  let found!: typeof import('@/lib/counties/snapshot');
  jest.isolateModules(() => {
    jest.doMock('@/lib/api/axios', () => ({ apiClient: { get } }));
    found = jest.requireActual('@/lib/counties/snapshot');
  });
  return found.inNewestYears;
}
beforeEach(() => get.mockReset());

it('asks for the figures at the same time as the years, and once when the years are as we knew', async () => {
  let tell!: (value: unknown) => void;
  get.mockReturnValue(new Promise(resolve => { tell = resolve; }));
  const read = jest.fn(async (years: Years) => years.plan);
  const page = fresh()(read);
  // Before the list of periods has come.
  expect(read).toHaveBeenCalledTimes(1);
  await new Promise(setImmediate);
  tell(answer(TYPED_YEARS));
  await expect(page).resolves.toEqual({ years: TYPED_YEARS, figures: '2026-27' });
  expect(read).toHaveBeenCalledTimes(1);
});

it('reads the new years as soon as there are any, and only once from then on', async () => {
  const inNewestYears = fresh();
  get.mockResolvedValue(answer(next));
  const read = jest.fn(async (years: Years) => years.plan);
  await expect(inNewestYears(read)).resolves.toEqual({ years: next, figures: '2027-28' });
  expect(read).toHaveBeenCalledTimes(2);
  await expect(inNewestYears(read)).resolves.toEqual({ years: next, figures: '2027-28' });
  expect(read).toHaveBeenCalledTimes(3);
  // A list that does not come later takes nobody back a year.
  get.mockRejectedValue(new Error('down'));
  await expect(inNewestYears(read)).resolves.toEqual({ years: next, figures: '2027-28' });
});

it('figures for the old year that fail do not fail the page', async () => {
  get.mockResolvedValue(answer(next));
  const read = (years: Years) => years.plan === next.plan ? Promise.resolve('new') : Promise.reject(new Error('no longer held'));
  await expect(fresh()(read)).resolves.toEqual({ years: next, figures: 'new' });
});

describe('the debt page', () => {
  const open = async () => {
    let page!: { default: () => Promise<ReactNode> };
    jest.isolateModules(() => {
      jest.doMock('@/lib/api/axios', () => ({ apiClient: { get } }));
      page = jest.requireActual('@/app/debt/page');
    });
    const element = await page.default();
    if (!isValidElement<{ state: DehydratedState }>(element)) throw new Error('no page');
    return element.props.state.queries.map(query => JSON.stringify(query.queryKey));
  };
  const bills = (path: string) => path.startsWith('/budget-records/') && !path.endsWith('/periods');
  /** Answers the list of periods, and the unpaid bills of the year asked for. */
  const server = (years?: unknown) => get.mockImplementation((path: string) => {
    if (path.endsWith('/periods')) return Promise.resolve(answer(years));
    if (bills(path)) return Promise.resolve({ data: sample(path.includes('national') ? 's3-national-2025-26' : 's3-counties-2025-26-cut-to-3-counties') });
    return Promise.reject(new Error('not in this test'));
  });
  const asked = () => get.mock.calls.filter(([path]) => bills(path)).map(([path, options]) => options?.params?.year ?? new URLSearchParams(path.split('?')[1]).get('year'));

  it('asks for the unpaid bills once, in the year we knew', async () => {
    server(TYPED_YEARS);
    const keys = await open();
    expect(asked()).toEqual(['2025-26', '2025-26']);
    expect(keys.filter(key => key.includes('unpaid'))).toEqual(['["debt","page","unpaid-bills","2025-26"]']);
  });
  it('sends the browser only the new year’s, once there is one', async () => {
    server(next);
    const keys = await open();
    expect(asked()).toEqual(['2025-26', '2025-26', '2026-27', '2026-27']);
    expect(keys.filter(key => key.includes('unpaid') && !key.includes('2026-27'))).toEqual([]);
  });
});
