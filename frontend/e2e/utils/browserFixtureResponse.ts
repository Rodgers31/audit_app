import { expect, type APIResponse } from '@playwright/test';

async function fixtureAtCapacity(response: APIResponse): Promise<boolean> {
  if (response.status() !== 503) return false;
  const body = await response.json().catch(() => null);
  return body?.detail === 'REQUEST_CAPACITY_EXCEEDED';
}

export async function fetchBrowserFixture(fetch: () => Promise<APIResponse>, expectedStatus = 200): Promise<APIResponse> {
  let response = await fetch();
  // Concurrent SSR loads can briefly occupy the shared fixture's request slots.
  if (await fixtureAtCapacity(response)) {
    await expect.poll(async () => {
      response = await fetch();
      return fixtureAtCapacity(response);
    }, { timeout: 5_000, intervals: [100, 250, 500] }).toBe(false);
  }
  expect(response.status(), `Browser fixture returned HTTP ${response.status()}`).toBe(expectedStatus);
  return response;
}
