/**
 * DELETE /api/account/delete
 *
 * Permanently deletes the authenticated user's account.
 * Uses the Supabase service-role key (server-side only) to call
 * auth.admin.deleteUser(), which cascades to remove
 * the profiles row, watchlist entries, and alerts via FK constraints.
 */
import { createClient as createAuthenticatedClient } from '@/lib/supabase/server';
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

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
