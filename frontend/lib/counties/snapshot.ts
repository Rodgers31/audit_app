import { dehydrate, type DehydratedState, type QueryClient } from '@tanstack/react-query';
import { unstable_cache } from 'next/cache';
import { connection } from 'next/server';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { getQueryClient } from '@/lib/react-query/getQueryClient';
import { ISR_REVALIDATE_SECONDS } from '@/lib/react-query/isr';
import { prefetchRecords, type RecordQueries } from '@/lib/react-query/recordsQuery';

const compress = promisify(gzip);
const expand = promisify(gunzip);

class Incomplete extends Error {
  declare readonly snapshot: DehydratedState;
  constructor(snapshot: DehydratedState) {
    super('Some county figures did not arrive in time');
    Object.defineProperty(this, 'snapshot', { value: snapshot });
  }
}

/**
 * A page's figures, read on the server and kept for an hour. An answer with
 * something missing is shown once and not kept, so the next visit asks again.
 * `then` is for what can only be asked once the first answers are in.
 */
export function countySnapshot(
  name: string,
  first: (...asked: string[]) => RecordQueries,
  then?: (client: QueryClient, ...asked: string[]) => RecordQueries,
) {
  const read = unstable_cache(async (...asked: string[]) => {
    const client = getQueryClient();
    const queries = [...first(...asked)];
    await prefetchRecords(client, queries);
    if (then) {
      const more = then(client, ...asked);
      queries.push(...more);
      await prefetchRecords(client, more);
    }
    const state = dehydrate(client);
    if (queries.some(query => client.getQueryData(query.queryKey!) === undefined)) throw new Incomplete(state);
    // The answers are over the cache's limit as plain JSON.
    return (await compress(JSON.stringify(state))).toString('base64');
  }, ['county-pages', name, process.env.VERCEL_GIT_COMMIT_SHA ?? 'local'], { revalidate: ISR_REVALIDATE_SECONDS });

  return async (...asked: string[]): Promise<DehydratedState> => {
    await connection();
    try {
      return JSON.parse((await expand(Buffer.from(await read(...asked), 'base64'))).toString('utf8'));
    } catch (error) {
      return error instanceof Incomplete ? error.snapshot : { mutations: [], queries: [] };
    }
  };
}
