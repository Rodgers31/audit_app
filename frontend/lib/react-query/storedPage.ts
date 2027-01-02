import type { QueryClient } from '@tanstack/react-query';
import { isAxiosError, isCancel } from 'axios';
import { unstable_cache } from 'next/cache';
import { prefetchRecords, type RecordQueries } from './recordsQuery';

/** The server is back within about 15 seconds of a restart. */
const ASK_AGAIN_AFTER_MS = 3_000;
const GIVE_UP_AFTER_MS = 25_000;
const INCOMPLETE_COPY_SECONDS = 30;

/** One limit for a page that asks in two steps, so a server that is down doesn't hold it up twice. */
export const giveUpAt = () => Date.now() + GIVE_UP_AFTER_MS;

/** Asking the page's cache for this caps how long the copy being made is kept. */
const keepBriefly = unstable_cache(async () => true, ['incomplete-page'], { revalidate: INCOMPLETE_COPY_SECONDS });

/**
 * "Not found" or an answer of the wrong shape is final. No answer, a server
 * error or "too many requests" may pass.
 */
function mayStillAnswer(error: unknown): boolean {
  if (!error || isCancel(error)) return true;
  if (!isAxiosError(error)) return false;
  return !error.response || error.response.status >= 500 || error.response.status === 429;
}

/**
 * Reads a page's figures for a page that is made once and kept for an hour.
 *
 * On 25 December 2026 three pages were made in the few seconds the server was
 * restarting, and visitors got them half empty for the rest of the hour. So
 * what did not answer is asked for again until the server is back, while
 * visitors go on seeing the last copy. If something never comes, this copy is
 * kept for half a minute and then made again.
 */
export async function prefetchRecordsToStore(client: QueryClient, queries: RecordQueries, timeoutMs?: number, until = giveUpAt()): Promise<void> {
  // Nothing is stored in development, and every visit would sit through the wait.
  if (process.env.NODE_ENV === 'development') return prefetchRecords(client, queries, timeoutMs);
  const unanswered = (asked: RecordQueries) => asked.filter(({ queryKey }) => {
    const state = client.getQueryState(queryKey!);
    return state?.data === undefined && mayStillAnswer(state?.error);
  });
  let missing = queries;
  for (;;) {
    await prefetchRecords(client, missing, timeoutMs);
    missing = unanswered(missing);
    if (!missing.length) return;
    if (Date.now() + ASK_AGAIN_AFTER_MS >= until) break;
    await new Promise(resolve => setTimeout(resolve, ASK_AGAIN_AFTER_MS));
  }
  await keepBriefly();
}
