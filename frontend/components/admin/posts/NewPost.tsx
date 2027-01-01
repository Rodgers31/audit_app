'use client';

import { useSearchParams } from 'next/navigation';
import { AdminPage, LoadingShape, NoServer } from '@/components/admin/kit';
import { SocialEditorPage } from '@/components/admin/social/SocialWorkspace';
import { useFigure, useFigures } from './posts';

/** A new post. `?figure=` names the figure to fill it in from, as "Make a post" does. */
export default function NewPost({ at = '/admin/posts/new' }: { at?: '/admin/posts/new' }) {
  const key = useSearchParams().get('figure');
  const { data, error, refetch, isFetching } = useFigure(key);
  // The list comes first, so nothing on the page moves once it is there. A list that failed says so in its own place.
  const list = useFigures(null, '', 1);
  if (key && !data || !list.isFetched) {
    return <AdminPage at={at}>{key && error ? <NoServer title='Pick a figure' unknown='what that figure says' onRetry={() => void refetch()} retrying={isFetching} /> : <LoadingShape title='Pick a figure' label='Loading the figure' lines={9} />}</AdminPage>;
  }
  return <SocialEditorPage at={at} startFrom={data} />;
}
