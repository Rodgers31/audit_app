'use client';

import { useParams, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { queueReturnHref } from '@/components/admin/social/socialQueue';
import { SocialEditorPage } from '@/components/admin/social/SocialWorkspace';

/** `?queue=` is the list the post was opened from, so "Posts" goes back to the same place. */
function Post() {
  const { postId } = useParams<{ postId: string }>();
  return <SocialEditorPage at='/admin/posts/[postId]' postId={postId} back={queueReturnHref(useSearchParams().get('queue'))} />;
}
export default function Page() { return <Suspense><Post /></Suspense>; }
