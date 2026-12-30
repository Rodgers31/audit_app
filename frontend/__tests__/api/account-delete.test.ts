/** @jest-environment node */
import { DELETE } from '@/app/api/account/delete/route';

const accountId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const otherAccount = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const mockGetUser = jest.fn();
const mockGetSession = jest.fn();
const mockDeleteUser = jest.fn();
const mockCreateAdminClient = jest.fn();
const mockFrom = jest.fn();

jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: mockGetUser, getSession: mockGetSession } }),
}));
jest.mock('@supabase/supabase-js', () => ({
  createClient: (...args: unknown[]) => mockCreateAdminClient(...args),
}));

function request(confirmedAccount?: string) {
  return new Request('https://auditgava.example.test/api/account/delete', {
    method: 'DELETE',
    headers: confirmedAccount ? { 'X-AuditGava-Account-Id': confirmedAccount } : undefined,
  });
}

const priorEnvironment = process.env;

beforeEach(() => {
  jest.resetAllMocks();
  process.env = { ...priorEnvironment };
  delete process.env.COUNTY_FOLLOW_ACCOUNT_ERASURE_ENABLED;
  process.env.INTERNAL_API_URL = 'http://internal-api.example.test';
  mockGetUser.mockResolvedValue({ data: { user: { id: accountId } }, error: null });
  mockGetSession.mockResolvedValue({ data: { session: { user: { id: accountId }, access_token: 'fixture-session' } }, error: null });
  mockDeleteUser.mockResolvedValue({ error: null });
  mockCreateAdminClient.mockReturnValue({
    auth: { admin: { deleteUser: mockDeleteUser } },
    from: mockFrom,
  });
});

afterEach(() => {
  process.env = priorEnvironment;
  jest.restoreAllMocks();
});

test('refuses unauthenticated deletion without constructing the service client', async () => {
  mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
  const result = await DELETE(request(accountId));
  expect(result.status).toBe(401);
  expect(mockCreateAdminClient).not.toHaveBeenCalled();
});

test.each([undefined, otherAccount])('refuses an absent or stale account confirmation', async confirmedAccount => {
  const result = await DELETE(request(confirmedAccount));
  expect(result.status).toBe(409);
  expect(mockCreateAdminClient).not.toHaveBeenCalled();
});

test('uses the authenticated account and issues one hard deletion', async () => {
  const result = await DELETE(request(accountId));
  expect(result.status).toBe(200);
  await expect(result.json()).resolves.toEqual({ ok: true });
  expect(mockDeleteUser).toHaveBeenCalledTimes(1);
  expect(mockDeleteUser).toHaveBeenCalledWith(accountId, false);
  expect(mockGetSession).not.toHaveBeenCalled();
  expect(mockFrom).not.toHaveBeenCalled();
});

test('the erasure switch uses only the authenticated coordinator even with delivery paused', async () => {
  process.env.COUNTY_FOLLOW_ACCOUNT_ERASURE_ENABLED = 'true';
  process.env.COUNTY_FOLLOW_EMAIL_ENABLED = 'false';
  const backend = jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ok: true }));
  const result = await DELETE(request(accountId));
  expect(result.status).toBe(200);
  await expect(result.json()).resolves.toEqual({ ok: true });
  expect(backend).toHaveBeenCalledTimes(1);
  expect(backend).toHaveBeenCalledWith(
    'http://internal-api.example.test/api/v1/user/county-follow/account',
    expect.objectContaining({
      method: 'DELETE', cache: 'no-store', redirect: 'error',
      headers: { Authorization: 'Bearer fixture-session', 'X-AuditGava-Account-Id': accountId },
    }),
  );
  expect(mockCreateAdminClient).not.toHaveBeenCalled();
});

test('the coordinator never receives a different session user', async () => {
  process.env.COUNTY_FOLLOW_ACCOUNT_ERASURE_ENABLED = 'true';
  mockGetSession.mockResolvedValue({ data: { session: { user: { id: otherAccount } } }, error: null });
  const backend = jest.spyOn(globalThis, 'fetch');
  expect((await DELETE(request(accountId))).status).toBe(401);
  expect(backend).not.toHaveBeenCalled();
  expect(mockCreateAdminClient).not.toHaveBeenCalled();
});

test.each(['unavailable', 'unacknowledged', 'transport'])('no legacy fallback after a %s erasure', async outcome => {
  process.env.COUNTY_FOLLOW_ACCOUNT_ERASURE_ENABLED = 'true';
  const backend = jest.spyOn(globalThis, 'fetch');
  if (outcome === 'transport') {
    backend.mockRejectedValue(new Error('fixture lost response'));
  } else {
    backend.mockResolvedValue(Response.json({ ok: false }, { status: outcome === 'unavailable' ? 503 : 200 }));
  }
  const result = await DELETE(request(accountId));
  expect(result.status).toBe(503);
  expect(mockCreateAdminClient).not.toHaveBeenCalled();
});

test('an auth deletion failure issues no independent child-table deletions', async () => {
  mockDeleteUser.mockResolvedValue({ error: { message: 'Inert auth fixture failure' } });
  const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const result = await DELETE(request(accountId));
    expect(result.status).toBe(500);
    await expect(result.json()).resolves.toEqual({ error: 'Failed to delete account' });
    expect(mockDeleteUser).toHaveBeenCalledTimes(1);
    expect(mockFrom).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
