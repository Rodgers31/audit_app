/** @jest-environment node */
/**
 * A crawler that opens every county page must not make the server work out the
 * same figures again and again (27 December 2026: three county pages at once
 * took it 3 to 9 seconds). Each answer is kept once, for a day, and shared.
 */
import { QueryClient, QueryObserver, hydrate, type DehydratedState } from '@tanstack/react-query';

const kept = new Map<string, string>();
const windows = new Map<string, number>();
jest.mock('next/server', () => ({ connection: () => Promise.resolve() }));
jest.mock('next/cache', () => ({
  unstable_cache: (read: () => Promise<string>, key: string[], { revalidate }: { revalidate: number }) => async () => {
    const name = key.join('|');
    windows.set(name, revalidate);
    if (!kept.has(name)) kept.set(name, await read());
    return kept.get(name)!;
  },
}));

import { countySnapshot } from '@/lib/counties/snapshot';
import { COUNTY_PAGES_SECONDS, ISR_REVALIDATE_SECONDS } from '@/lib/react-query/isr';
import { recordQuery } from '@/lib/react-query/recordsQuery';

const HOUR = 3600 * 1000;
const asked: string[] = [];
let failing = '';
const query = (name: string) => recordQuery(['counties', name], async () => {
  asked.push(name);
  if (name === failing) throw new Error('no answer');
  return { name };
});
const overview = countySnapshot(id => [query('every-county'), query(`about-${id}`), query(`bills-${id}`)]);
const scores = countySnapshot(id => [query('every-county'), query(`about-${id}`), query(`grade-${id}`)]);

/** What a browser asks the server for, once the page it was sent is on the screen. */
function askedByBrowser(state: DehydratedState, name: string) {
  const client = new QueryClient();
  hydrate(client, JSON.parse(JSON.stringify(state)));
  asked.length = 0;
  const stop = new QueryObserver(client, { ...query(name), retry: false }).subscribe(() => {});
  stop();
  client.clear();
  return [...asked];
}

beforeEach(() => {
  kept.clear(); windows.clear(); asked.length = 0; failing = '';
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout'], now: new Date('2026-12-28T03:00:00Z') });
});
afterEach(() => { jest.useRealTimers(); });

it('asks once for what two counties share, and once for what a county’s tabs share', async () => {
  await overview('kisumu');
  await overview('lamu');
  await scores('kisumu');
  expect(asked.sort()).toEqual(['about-kisumu', 'about-lamu', 'bills-kisumu', 'bills-lamu', 'every-county', 'grade-kisumu']);
});

it('sends every page its own figures from the shared copies', async () => {
  await overview('kisumu');
  const state = await scores('kisumu');
  expect(state.queries.map(item => (item.state.data as { name: string }).name).sort()).toEqual(['about-kisumu', 'every-county', 'grade-kisumu']);
});

it('leaves out an answer that failed, keeps the others, and asks for it again on the next visit', async () => {
  failing = 'bills-kisumu';
  expect((await overview('kisumu')).queries).toHaveLength(2);
  failing = ''; asked.length = 0;
  expect((await overview('kisumu')).queries).toHaveLength(3);
  expect(asked).toEqual(['bills-kisumu']);
});

it('keeps county answers for a day, unless a page asks for less', async () => {
  await overview('kisumu');
  expect(new Set(Array.from(windows.values()))).toEqual(new Set([COUNTY_PAGES_SECONDS]));
  expect(COUNTY_PAGES_SECONDS).toBe(24 * 3600);
  windows.clear();
  await countySnapshot(() => [query('every-county')], undefined, ISR_REVALIDATE_SECONDS)();
  expect(Array.from(windows.values())).toEqual([ISR_REVALIDATE_SECONDS]);
});

it('does not send the browser to the server for a copy that is 20 hours old', async () => {
  await overview('kisumu');
  jest.setSystemTime(Date.now() + 20 * HOUR);
  expect(askedByBrowser(await overview('kisumu'), 'about-kisumu')).toEqual([]);
});

it('does send it for a copy older than a day, which is only shown while a new one is made', async () => {
  await overview('kisumu');
  jest.setSystemTime(Date.now() + 25 * HOUR);
  expect(askedByBrowser(await overview('kisumu'), 'about-kisumu')).toEqual(['about-kisumu']);
});

it('does not go on holding a visit’s figures after the page is sent', async () => {
  const waiting = () => process.getActiveResourcesInfo().filter(kind => kind === 'Timeout').length;
  const before = waiting();
  await overview('kisumu');
  expect(waiting()).toBe(before);
});
