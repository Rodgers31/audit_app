import CountiesPage from '@/app/counties/page';
import { apiClient } from '@/lib/api/axios';

jest.mock('next/server', () => ({ connection: () => Promise.resolve() }));
jest.mock('next/cache', () => ({ unstable_cache: (read: () => Promise<string>) => read }));
jest.mock('@/lib/api/axios', () => ({ apiClient: { get: jest.fn() } }));
jest.mock('@/app/counties/CountiesPageClient', () => () => null);

const get = apiClient.get as jest.Mock;

describe('SSR prefetch timeout', () => {
  beforeEach(() => { jest.useFakeTimers(); get.mockReset(); });
  afterEach(() => { jest.useRealTimers(); });

  it('stops every late county request when the page stops waiting, and still draws the page', async () => {
    let stopped = 0;
    get.mockImplementation((_path: string, { signal }: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => { stopped += 1; reject(new Error('cancelled')); }, { once: true });
    }));

    const page = CountiesPage();
    await jest.advanceTimersByTimeAsync(11_000);
    await expect(page).resolves.toBeTruthy();

    // Which years to show, then the three answers the page opens with. The auditor's words can't be asked for without the counts.
    expect(get).toHaveBeenCalledTimes(4);
    expect(stopped).toBe(4);
  });
});
