'use client';

import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { decodeMoved, decodeTakenBack, postPlan, type PlannedPost } from '@/lib/api/postPlan';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { socialKeys, useSocialMutation } from './useSocial';

function useReader() {
  const { isAdmin } = useAdmin(), { user } = useAuth();
  return { enabled: isAdmin && !!user?.id, root: [...socialKeys.root(user?.id), 'plan'] };
}

/** One month in Kenya time, such as 2027-01 */
export function usePostMonth(month: string) {
  const { enabled, root } = useReader();
  return useQuery({ queryKey: [...root, 'month', month], queryFn: ({ signal }) => postPlan.month(month, signal), enabled, retry: false, staleTime: 30_000 });
}
export function useReportsToWatch() {
  const { enabled, root } = useReader();
  return useQuery({ queryKey: [...root, 'reports'], queryFn: ({ signal }) => postPlan.reports(signal), enabled, retry: false, staleTime: 3_600_000 });
}
/** What went out, newest first, a page at a time */
export function usePosted() {
  const { enabled, root } = useReader();
  return useInfiniteQuery({ queryKey: [...root, 'posted'], queryFn: ({ pageParam, signal }) => postPlan.posted(pageParam, signal), initialPageParam: 1,
    getNextPageParam: last => last.has_more ? last.page + 1 : undefined, enabled, retry: false, staleTime: 30_000 });
}

/** Move a post, take it back, or try one place again. Afterwards every page about posts reads again. */
export function useChangePost() {
  const qc = useQueryClient(), { user } = useAuth();
  const command = useSocialMutation();
  const again = () => qc.invalidateQueries({ queryKey: socialKeys.root(user?.id) });
  const then = async <T,>(answer: Promise<T>) => { try { return await answer; } finally { await again(); } };
  return {
    busy: command.isPending,
    move: (post: PlannedPost, localTime: string) => then(command.run(`/posting/posts/${post.post_id}/move`, { expected_version: post.version, local_time: localTime }, decodeMoved)),
    takeBack: (post: PlannedPost) => then(command.run(`/posts/${post.post_id}/cancel`, { expected_version: post.version }, decodeTakenBack)),
    tryAgain: (target: string) => then(command.run(`/targets/${target}/retry`, { reason: 'Tried again from Posted' }, () => true)),
  };
}
