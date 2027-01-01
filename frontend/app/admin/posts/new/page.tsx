'use client';

import { Suspense } from 'react';
import NewPost from '@/components/admin/posts/NewPost';

export default function Page() { return <Suspense><NewPost at='/admin/posts/new' /></Suspense>; }
