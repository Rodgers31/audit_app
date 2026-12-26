/** @jest-environment node */
import { AxiosError } from 'axios';
import { apiClient } from '@/lib/api/axios';
import { getQueryClient } from '@/lib/react-query/getQueryClient';

describe('server prefetch retry budget', () => {
  const originalAdapter = apiClient.defaults.adapter;

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('bounds a fresh server QueryClient and Axios request to three HTTP attempts', async () => {
    jest.useFakeTimers();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    let attempts = 0;
    apiClient.defaults.adapter = async (config) => {
      attempts += 1;
      throw new AxiosError('Network error', AxiosError.ERR_NETWORK, config);
    };

    const result = getQueryClient().fetchQuery({
      queryKey: ['server', 'cold-start'],
      queryFn: ({ signal }) => apiClient.get('/server-cold-start', { signal }),
    }).then(() => 'success', () => 'error');

    await jest.runAllTimersAsync();

    expect(await result).toBe('error');
    expect(attempts).toBe(3);
  });
});

jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }));

it('reports a monitored read once after its final HTTP attempt and ignores recoveries and expected responses', async () => {
  const { captureException } = jest.requireMock('@sentry/nextjs');
  const oldDsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
  const originalAdapter = apiClient.defaults.adapter;
  process.env.NEXT_PUBLIC_SENTRY_DSN = 'https://public@example.invalid/1';
  jest.useFakeTimers();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  try {
    for (const [family, statuses, reports, retryAfter] of [
      ['debt', [502, 502, 502], 1], ['budget', [504, 200], 0], ['counties', [404], 0],
      ['audits', [503], 0], ['admin', [500], 0], ['counties', [503, 503, 503], 1, '1'],
      ['debt', [503], 1, '30'],
    ] as const) {
      captureException.mockClear();
      let attempts = 0;
      apiClient.defaults.adapter = async config => {
        expect(captureException).not.toHaveBeenCalled();
        const status = statuses[attempts++];
        const headers = retryAfter ? { 'Retry-After': retryAfter } : {};
        const response = { config, status, data: {}, headers, statusText: 'test' };
        if (status === 200) return response;
        throw new AxiosError('private upstream message', AxiosError.ERR_BAD_RESPONSE, config, undefined, response);
      };
      const settled = getQueryClient().fetchQuery({
        queryKey: [family, 'private-key'], queryFn: () => apiClient.get('/test'),
      }).catch(() => undefined);
      await jest.runAllTimersAsync();
      await settled;
      expect(attempts).toBe(statuses.length);
      expect(captureException).toHaveBeenCalledTimes(reports);
      if (reports) expect(captureException.mock.calls[0][1].tags).toEqual({ data_family: family, http_status: statuses.at(-1) });
    }
  } finally {
    if (oldDsn === undefined) delete process.env.NEXT_PUBLIC_SENTRY_DSN;
    else process.env.NEXT_PUBLIC_SENTRY_DSN = oldDsn;
    apiClient.defaults.adapter = originalAdapter;
    jest.restoreAllMocks();
    jest.useRealTimers();
  }
});
