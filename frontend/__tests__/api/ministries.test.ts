import { apiClient } from '@/lib/api/axios';
import { getPlaceName } from '@/lib/api/ministries';
import { apiGet } from '@/lib/api/request';
import { AxiosHeaders } from 'axios';

jest.mock('@/lib/api/axios', () => ({ apiClient: {} }));
jest.mock('@/lib/api/request', () => ({ apiGet: jest.fn() }));

const request = jest.mocked(apiGet);
const ministry = { id: 1, type: 'ministry', country: 'Kenya', canonical_name: 'Ministry of Health' };

afterEach(() => request.mockReset());

function respond(data: unknown) {
  request.mockResolvedValue({ data, status: 200, statusText: 'OK', headers: {}, config: { headers: new AxiosHeaders() } });
}

test('reads the canonical identity through the bounded projection', async () => {
  const signal = new AbortController().signal;
  respond({ entity: ministry });
  await expect(getPlaceName('ministry', 1, signal)).resolves.toBe('Ministry of Health');
  expect(request).toHaveBeenCalledWith(apiClient, '/entities/1?view=identity', signal);
});

test('keeps the same identity when the backend sends the complete profile', async () => {
  respond({ entity: ministry, financial_time_series: [], audit_findings: [] });
  await expect(getPlaceName('ministry', 1)).resolves.toBe('Ministry of Health');
});

test.each([
  { ...ministry, id: 2 },
  { ...ministry, type: 'county' },
  { ...ministry, country: 'Uganda' },
])('refuses the wrong public entity identity', async entity => {
  respond({ entity });
  await expect(getPlaceName('ministry', 1)).resolves.toBeNull();
});

test.each([404, 503])('preserves the HTTP %i result for ministry page handling', async status => {
  const failure = { response: { status } };
  request.mockRejectedValue(failure);
  await expect(getPlaceName('ministry', 1)).rejects.toBe(failure);
});
