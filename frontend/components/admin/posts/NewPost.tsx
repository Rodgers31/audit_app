'use client';

import { useSearchParams } from 'next/navigation';
import { AdminPage, LoadingShape, NoServer } from '@/components/admin/kit';
import { SocialEditorPage } from '@/components/admin/social/SocialWorkspace';
import { stylesFor } from '@/lib/admin/pictureStyles';
import { useMediaCapabilities, useSavedPictures } from '@/lib/hooks/useSocialMedia';
import { useFigure, useFigures } from './posts';

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * A new post. `?figure=` names the figure to fill it in from, as "Make a post"
 * does, `style` how its picture is drawn, and `picture` one of the owner's own.
 * A style or a picture we don't know is left out, and the page opens as always.
 */
export default function NewPost({ at = '/admin/posts/new' }: { at?: '/admin/posts/new' }) {
  const asked = useSearchParams(), key = asked.get('figure'), wanted = asked.get('picture') ?? '';
  const { data, error, refetch, isFetching } = useFigure(key);
  const { known, looking } = useSavedPictures(ID.test(wanted) ? [wanted.toLowerCase()] : []);
  const { isFetched: toldIfSaved } = useMediaCapabilities();
  // The list comes first, so nothing on the page moves once it is there. A list that failed says so in its own place.
  const list = useFigures(null, '', 1);
  if (key && !data || !list.isFetched || looking || !toldIfSaved) {
    return <AdminPage at={at}>{key && error ? <NoServer title='Pick a figure' unknown='what that figure says' onRetry={() => void refetch()} retrying={isFetching} /> : <LoadingShape title='Pick a figure' label='Loading the figure' lines={9} />}</AdminPage>;
  }
  const own = known.get(wanted.toLowerCase()), style = data && stylesFor(data).find(given => given === asked.get('style'));
  return <SocialEditorPage at={at} startFrom={data} startStyle={style} startOwn={own?.state === 'ready' ? own : undefined} />;
}
