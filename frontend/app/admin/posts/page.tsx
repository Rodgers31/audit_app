'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { AdminPage } from '@/components/admin/kit';
import ToCheck from '@/components/admin/posts/ToCheck';
import SocialWorkspace from '@/components/admin/social/SocialWorkspace';
import { ButtonLink } from '@/components/kit';

/** The old drafts are on the same address, behind `?view=`. */
function Posts() { return useSearchParams().has('view') ? <SocialWorkspace /> : <ToCheck />; }

export default function Page() {
  return (
    <AdminPage at='/admin/posts' actions={<ButtonLink kind='main' href='/admin/posts/new'>Write a post</ButtonLink>}>
      <Suspense><Posts /></Suspense>
    </AdminPage>
  );
}
