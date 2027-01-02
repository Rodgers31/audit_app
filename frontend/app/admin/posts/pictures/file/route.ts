/**
 * GET /admin/posts/pictures/file?key=…&style=…
 *
 * One figure's picture as a JPEG, for an admin. The words come from our own
 * server by the figure's key. Nothing the browser sends is ever drawn.
 */
import { NextResponse } from 'next/server';
import { pictureName } from '@/lib/admin/pictureMatch';
import { pictureInStyle, PICTURE_STYLES } from '@/lib/admin/pictureStyles';
import { figureByKey } from '@/lib/server/postFigure';
import { pictureFile } from '@/lib/server/pictureFile';
import { createClient } from '@/lib/supabase/server';
import { profileMatchesIdentity } from '@/lib/auth/roles';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PRIVATE = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const no = (status: number, error: string) => NextResponse.json({ error }, { status, headers: PRIVATE });

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const keys = query.getAll('key'), chosen = query.getAll('style');
  const extra = Array.from(query.keys()).some(name => name !== 'key' && name !== 'style');
  const style = chosen.length ? PICTURE_STYLES.find(item => item.style === chosen[0])?.style : null;
  if (extra || keys.length !== 1 || !keys[0] || keys[0].length > 200 || chosen.length > 1 || style === undefined) return no(400, 'Pick a figure first.');

  const supabase = await createClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) return no(401, 'Sign in first.');
  const { data: profile } = await supabase.from('profiles').select('id, roles').eq('id', user.id).maybeSingle();
  if (!profileMatchesIdentity(profile, user.id) || !profile.roles.includes('admin')) return no(403, 'Only an admin can do this.');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session || session.user.id !== user.id) return no(401, 'Sign in first.');

  try {
    // The server checks again that this person is an admin.
    const figure = await figureByKey(keys[0], session.access_token);
    if (!figure) return no(404, 'We don’t have that figure any more.');
    const picture = style ? pictureInStyle(figure, style) : figure.picture;
    if (!picture) return no(422, 'This figure can’t be drawn in that style.');
    const file = await pictureFile({ ...figure, picture });
    return new NextResponse(new Uint8Array(file), { headers: { ...PRIVATE, 'Content-Type': 'image/jpeg', 'Content-Length': String(file.length), 'X-Picture-Name': pictureName(figure, picture.style) } });
  } catch {
    // The reason may name our own servers, so it stays here.
    console.error('[post-picture] the picture could not be made');
    return no(503, 'We couldn’t make the picture. Try again.');
  }
}
