import { allowRequest } from '../browser-fixtures/production-smoke/requestPolicy';

function allowed(method: string, resourceType: string, headers: Record<string, string> = {}) {
  return allowRequest({ method: () => method, resourceType: () => resourceType, headers: () => headers });
}

test.each(['image', 'font', 'media'])('skips %s downloads', type => {
  expect(allowed('GET', type)).toBe(false);
});

test('skips speculative Next.js requests while allowing real client navigation', () => {
  expect(allowed('GET', 'fetch', { rsc: '1', 'next-router-prefetch': '1' })).toBe(false);
  expect(allowed('GET', 'fetch', { rsc: '1' })).toBe(true);
});

test.each(['document', 'script', 'stylesheet', 'fetch', 'xhr'])('allows %s reads', type => {
  expect(allowed('GET', type)).toBe(true);
});

test('preserves the read-only method guard', () => {
  expect(allowed('HEAD', 'fetch')).toBe(true);
  expect(allowed('OPTIONS', 'fetch')).toBe(true);
  expect(allowed('POST', 'fetch')).toBe(false);
  expect(allowed('PUT', 'xhr')).toBe(false);
  expect(allowed('DELETE', 'fetch')).toBe(false);
});
