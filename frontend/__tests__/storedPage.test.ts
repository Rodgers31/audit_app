/** @jest-environment node */
import { QueryClient } from '@tanstack/react-query';
import { AxiosError, AxiosHeaders, CanceledError, type AxiosResponse } from 'axios';
import { recordQuery } from '@/lib/react-query/recordsQuery';
import { prefetchRecordsToStore } from '@/lib/react-query/storedPage';

jest.mock('next/cache', () => {
  const keepBriefly = jest.fn(async () => true);
  return { keepBriefly, unstable_cache: jest.fn(() => keepBriefly) };
});
const { keepBriefly, unstable_cache } = jest.requireMock<{ keepBriefly: jest.Mock; unstable_cache: jest.Mock }>('next/cache');
/** How long that copy is kept is set once, when the module loads. */
const keptFor = unstable_cache.mock.calls[0];

const failure = (status?: number) => new AxiosError('failed', status ? 'ERR_BAD_RESPONSE' : 'ECONNREFUSED', undefined, undefined,
  status ? { status, data: {}, statusText: '', headers: {}, config: { headers: new AxiosHeaders() } } as AxiosResponse : undefined);
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

/** Runs the page's read with the clock sped up, and says how long the page took. */
async function make(reads: Record<string, () => Promise<unknown>>) {
  const server = client();
  const queries = Object.entries(reads).map(([name, read]) => recordQuery([name], read));
  const started = Date.now();
  let ended = 0;
  const page = prefetchRecordsToStore(server, queries).then(() => { ended = Date.now(); });
  await jest.advanceTimersByTimeAsync(60_000);
  await page;
  return { took: ended - started, has: (name: string) => server.getQueryData([name]) };
}

beforeEach(() => { jest.useFakeTimers(); keepBriefly.mockClear(); });
afterEach(() => { jest.useRealTimers(); });

it('asks once when everything answers', async () => {
  const read = jest.fn(async () => 'debt');
  const page = await make({ debt: read });
  expect([page.has('debt'), read.mock.calls.length, page.took]).toEqual(['debt', 1, 0]);
  expect(keepBriefly).not.toHaveBeenCalled();
});

it.each([['refused connections', undefined], ['a 503', 503], ['a 502', 502], ['too many requests', 429]])('waits out a 12-second restart that shows as %s', async (_, status) => {
  const back = Date.now() + 12_000;
  const debt = jest.fn(async () => 'debt');
  const counts = jest.fn(async () => { if (Date.now() < back) throw failure(status); return 'counts'; });
  const page = await make({ debt, counts });
  expect([page.has('debt'), page.has('counts')]).toEqual(['debt', 'counts']);
  expect(debt).toHaveBeenCalledTimes(1); // What had answered is not asked for again.
  expect(page.took).toBe(12_000);
  expect(keepBriefly).not.toHaveBeenCalled();
});

it('waits for an answer that was cut off by the time limit', async () => {
  let asked = 0;
  const page = await make({ debt: () => new Promise((resolve, reject) => {
    asked += 1;
    if (asked > 1) resolve('debt');
    else setTimeout(() => reject(new CanceledError()), 5_500);
  }) });
  expect(page.has('debt')).toBe('debt');
});

it('keeps an incomplete copy for half a minute, not an hour, when the server never comes back', async () => {
  const page = await make({ debt: async () => 'debt', counts: async () => { throw failure(); } });
  expect([page.has('debt'), page.has('counts')]).toEqual(['debt', undefined]);
  expect(page.took).toBeLessThanOrEqual(25_000);
  expect(keepBriefly).toHaveBeenCalledTimes(1);
  expect(keptFor.slice(1)).toEqual([['incomplete-page'], { revalidate: 30 }]);
});

it.each([['not found', failure(404)], ['the wrong shape', new Error('Unexpected answer')]])('does not wait when the answer is %s', async (_, error) => {
  const read = jest.fn(async () => { throw error; });
  const page = await make({ debt: read });
  expect([read.mock.calls.length, page.took]).toEqual([1, 0]);
  expect(keepBriefly).not.toHaveBeenCalled();
});

it('is used by every page that is made once and kept', () => {
  const { readFileSync, readdirSync } = jest.requireActual<typeof import('fs')>('fs');
  const { join } = jest.requireActual<typeof import('path')>('path');
  const app = join(__dirname, '../app');
  const kept = (readdirSync(app, { recursive: true }) as string[]).filter(name => /(^|\/)page\.tsx$/.test(name))
    .map(name => [name, readFileSync(join(app, name), 'utf8')] as const).filter(([, source]) => /^export const revalidate = /m.test(source));
  expect(kept.map(([name]) => name).sort()).toEqual([
    'accountability/unaccounted-funds/page.tsx', 'audits/ministries/page.tsx', 'audits/page.tsx', 'page.tsx']);
  for (const [name, source] of kept) {
    expect([name, source.includes('prefetchRecordsToStore('), source.includes('prefetchRecords(')]).toEqual([name, true, false]);
    expect(source).toMatch(/^export const maxDuration = 60;$/m);
  }
});
