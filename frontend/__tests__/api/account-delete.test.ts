/** @jest-environment node */
import { DELETE } from '@/app/api/account/delete/route';

const accountId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const otherAccount = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const mockGetUser = jest.fn();
const mockDeleteUser = jest.fn();
const mockCreateAdminClient = jest.fn();
const mockFrom = jest.fn();

jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: mockGetUser } }),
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

beforeEach(() => {
  jest.resetAllMocks();
  mockGetUser.mockResolvedValue({ data: { user: { id: accountId } }, error: null });
  mockDeleteUser.mockResolvedValue({ error: null });
  mockCreateAdminClient.mockReturnValue({
    auth: { admin: { deleteUser: mockDeleteUser } },
    from: mockFrom,
  });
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
  expect(mockFrom).not.toHaveBeenCalled();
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
