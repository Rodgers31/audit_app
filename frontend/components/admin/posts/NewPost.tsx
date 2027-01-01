'use client';

import { useSearchParams } from 'next/navigation';
import { AdminPage, LoadingShape, NoServer } from '@/components/admin/kit';
import { SocialEditorPage } from '@/components/admin/social/SocialWorkspace';
import { useFigure } from './posts';

/** A new post. `?figure=` names the figure to fill it in from, as "Make a post" does. */
export default function NewPost({ at = '/admin/posts/new' }: { at?: '/admin/posts/new' }) {
  const key = useSearchParams().get('figure');
  const { data, error, refetch, isFetching } = useFigure(key);
  if (key && !data) {
    return <AdminPage at={at}>{error ? <NoServer title='Pick a figure' unknown='what that figure says' onRetry={() => void refetch()} retrying={isFetching} /> : <LoadingShape title='Pick a figure' label='Loading the figure' lines={9} />}</AdminPage>;
  }
  return <SocialEditorPage at={at} startFrom={data} />;
}
