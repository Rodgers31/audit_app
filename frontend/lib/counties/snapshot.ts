import { dehydrate, hashKey, type DehydratedState, type QueryClient, type QueryFunctionContext } from '@tanstack/react-query';
import { unstable_cache } from 'next/cache';
import { connection } from 'next/server';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { getQueryClient } from '@/lib/react-query/getQueryClient';
import { COUNTY_PAGES_SECONDS } from '@/lib/react-query/isr';
import { prefetchRecords, type RecordQueries } from '@/lib/react-query/recordsQuery';
import { budgetRecordQueries } from '@/lib/react-query/useBudgetRecords';
import { TYPED_YEARS, yearsFrom, type Years } from '@/lib/years';

const compress = promisify(gzip);
const expand = promisify(gunzip);

/**
 * The same queries, each reading its kept copy first. A copy belongs to one
 * answer and not to one page, so a county's four tabs share what they have in
 * common, and all 47 counties share the lists that cover every county. An
 * answer that fails is not kept, and it does not lose the others.
 */
function fromKeptCopies(queries: RecordQueries, keptFor: number, readAt: Map<string, number>): RecordQueries {
  return queries.map(query => {
    const hash = hashKey(query.queryKey!);
    return {
      ...query,
      queryFn: async (context: QueryFunctionContext) => {
        const read = unstable_cache(async () => {
          const data = await (query.queryFn as (context: QueryFunctionContext) => Promise<unknown>)(context);
          // The largest answers are over the cache's limit as plain JSON.
          return (await compress(JSON.stringify({ at: Date.now(), data }))).toString('base64');
        }, ['county-answers', process.env.VERCEL_GIT_COMMIT_SHA ?? 'local', hash], { revalidate: keptFor });
        const kept = JSON.parse((await expand(Buffer.from(await read(), 'base64'))).toString('utf8')) as { at: number; data: unknown };
        readAt.set(hash, kept.at);
        return kept.data;
      },
    };
  });
}

/** A page doesn't wait longer than this to hear which years to show. */
const YEARS_LIMIT_MS = 2000;

/** The years this server last heard. */
let lastYears = TYPED_YEARS;

/** Which years the county pages ask for. One copy serves all of them, so few visits wait for it. */
async function readYears(): Promise<Years> {
  await connection();
  const client = getQueryClient();
  const periods = budgetRecordQueries.periods();
  await prefetchRecords(client, fromKeptCopies([periods], COUNTY_PAGES_SECONDS, new Map()), YEARS_LIMIT_MS);
  const said = client.getQueryData(periods.queryKey);
  client.clear();
  return said ? yearsFrom(said) : lastYears;
}

/**
 * Reads a page's figures for the years to show. Asking for the years first would
 * add a wait to the first visit of the day, so the figures are asked for at the
 * same time, for the years we last heard, and again only if those have changed.
 */
export async function inNewestYears<Figures>(read: (years: Years) => Promise<Figures>): Promise<{ years: Years; figures: Figures }> {
  const guessed = lastYears;
  const early = read(guessed);
  // If the guess is wrong nobody waits for it, and its failure is nobody's.
  early.catch(() => undefined);
  const years = await readYears();
  lastYears = years;
  const same = (Object.keys(years) as (keyof Years)[]).every(kind => years[kind] === guessed[kind]);
  return { years, figures: await (same ? early : read(years)) };
}

/**
 * A page's figures, read on the server. What is missing is left out, and the
 * page's own hook then asks for it. `then` is for what can only be asked once
 * the first answers are in.
 */
export function countySnapshot<Asked extends unknown[] = string[]>(
  first: (...asked: Asked) => RecordQueries,
  then?: (client: QueryClient, ...asked: Asked) => RecordQueries,
  keptFor: number = COUNTY_PAGES_SECONDS,
) {
  return async (...asked: Asked): Promise<DehydratedState> => {
    await connection();
    const client = getQueryClient();
    const readAt = new Map<string, number>();
    await prefetchRecords(client, fromKeptCopies(first(...asked), keptFor, readAt));
    if (then) await prefetchRecords(client, fromKeptCopies(then(client, ...asked), keptFor, readAt));
    const state = dehydrate(client);
    // Otherwise the server holds every visit's figures for an hour.
    client.clear();
    // A copy that may still be used counts as read now, or the browser would ask the server
    // for the same answer again. An older one keeps its real time, so the browser does ask.
    const oldest = Date.now() - keptFor * 1000;
    return {
      ...state,
      queries: state.queries.map(query => {
        const at = readAt.get(query.queryHash);
        return at !== undefined && at < oldest ? { ...query, state: { ...query.state, dataUpdatedAt: at } } : query;
      }),
    };
  };
}
