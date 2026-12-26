/**
 * DELETE /api/account/delete
 *
 * Permanently deletes the authenticated user's account.
 * The coordinator also erases county email records once deployed. Dormant
 * installs use a server-side Auth hard delete and the existing Auth cascades.
 */
import { createClient as createAuthenticatedClient } from '@/lib/supabase/server';
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { getApiBase } from '@/lib/api/base';

export async function DELETE(request: Request) {
  const supabaseUser = await createAuthenticatedClient();
  const {
    data: { user },
    error: authError,
  } = await supabaseUser.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  }

  // The confirmation dialog belongs to the account displayed when it opened.
  // A changed session must not delete the account that replaced it.
  if (request.headers.get('x-auditgava-account-id') !== user.id) {
    return NextResponse.json({ error: 'Account confirmation no longer matches' }, { status: 409 });
  }

  // This rollout switch applies to account erasure, even when county SMTP
  // is paused. An unconfirmed coordinator result never falls through to Auth.
  if (process.env.COUNTY_FOLLOW_ACCOUNT_ERASURE_ENABLED === 'true') {
    try {
      const { data: { session }, error } = await supabaseUser.auth.getSession();
      if (error || !session || session.user.id !== user.id) {
        return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
      }
      const result = await fetch(getApiBase() + '/api/v1/user/county-follow/account', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session.access_token}`, 'X-AuditGava-Account-Id': user.id },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(25_000),
      });
      if (result.ok && (await result.json()).ok === true) return NextResponse.json({ ok: true });
    } catch {
      // The coordinator may have accepted Auth deletion before losing its reply.
    }
    return NextResponse.json({ error: 'Account erasure has not finished' }, { status: 503 });
  }

  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );

  // The auth-project migration defines cascades for all three account tables.
  // This single operation preserves dependent rows when account deletion fails.
  const { error } = await admin.auth.admin.deleteUser(user.id, false);

  if (error) {
    console.error('[delete-account]', error.message);
    return NextResponse.json({ error: 'Failed to delete account' }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
