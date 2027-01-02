import { dehydrate, type DehydratedState, type QueryClient } from '@tanstack/react-query';
import { unstable_cache } from 'next/cache';
import { getQueryClient } from '@/lib/react-query/getQueryClient';
import type { BudgetPeriods } from '@/lib/api/budgetRecords';
import { ISR_REVALIDATE_SECONDS } from '@/lib/react-query/isr';
import { budgetRecordQueries } from '@/lib/react-query/useBudgetRecords';
import { yearsFrom } from '@/lib/years';

class Incomplete extends Error {
  declare readonly snapshot: DehydratedState;
  constructor(snapshot: DehydratedState) {
    super('The main figure was not available on the server');
    Object.defineProperty(this, 'snapshot', { value: snapshot });
  }
}

/**
 * The figures a page arrives with. A good answer is kept for an hour within
 * this release. When the main figure is missing, what did arrive is still
 * used, but it is not kept, so the next visit asks again.
 */
export async function pageSnapshot(
  name: string, read: (client: QueryClient) => Promise<void>, complete: (client: QueryClient) => boolean,
): Promise<DehydratedState> {
  const load = unstable_cache(async () => {
    const client = getQueryClient();
    await read(client);
    const snapshot = dehydrate(client);
    if (complete(client)) return snapshot;
    // Old enough for the browser to ask again, and never to replace a newer answer it already has.
    throw new Incomplete({ ...snapshot, queries: snapshot.queries.map(query => ({ ...query, state: { ...query.state, dataUpdatedAt: 0 } })) });
  }, [name, process.env.VERCEL_GIT_COMMIT_SHA ?? 'local'], { revalidate: ISR_REVALIDATE_SECONDS });
  try {
    return await load();
  } catch (error) {
    return error instanceof Incomplete ? error.snapshot : { mutations: [], queries: [] };
  }
}

const PERIODS = JSON.stringify(budgetRecordQueries.periods().queryKey);

/** The years for a page whose snapshot has the list of periods. */
export const yearsIn = (snapshot: DehydratedState) => yearsFrom(fromSnapshot<BudgetPeriods>(snapshot, budgetRecordQueries.periods().queryKey));

/** For a page that is given the years and has no use for the rest of the list. */
export const withoutPeriods = (snapshot: DehydratedState): DehydratedState =>
  ({ ...snapshot, queries: snapshot.queries.filter(query => JSON.stringify(query.queryKey) !== PERIODS) });

/** One answer out of a snapshot, for the page's title. */
export const fromSnapshot = <T>(snapshot: DehydratedState, key: readonly unknown[]) =>
  snapshot.queries.find(query => JSON.stringify(query.queryKey) === JSON.stringify(key))?.state.data as T | undefined;
