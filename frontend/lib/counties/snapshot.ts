import { dehydrate, hashKey, type DehydratedState, type QueryClient, type QueryFunctionContext } from '@tanstack/react-query';
import { unstable_cache } from 'next/cache';
import { connection } from 'next/server';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { getQueryClient } from '@/lib/react-query/getQueryClient';
import { COUNTY_PAGES_SECONDS } from '@/lib/react-query/isr';
import { prefetchRecords, type RecordQueries } from '@/lib/react-query/recordsQuery';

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

/**
 * A page's figures, read on the server. What is missing is left out, and the
 * page's own hook then asks for it. `then` is for what can only be asked once
 * the first answers are in.
 */
export function countySnapshot(
  first: (...asked: string[]) => RecordQueries,
  then?: (client: QueryClient, ...asked: string[]) => RecordQueries,
  keptFor: number = COUNTY_PAGES_SECONDS,
) {
  return async (...asked: string[]): Promise<DehydratedState> => {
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
