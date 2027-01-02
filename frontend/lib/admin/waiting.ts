import { useQuery } from '@tanstack/react-query';
import type { Waiting } from '@/components/admin/kit/types';
import api from '@/lib/api/axios';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { count, object, text } from './audit';

const orNull = <T,>(value: unknown, read: (value: unknown) => T): T | null => value === null ? null : read(value);
const words = (value: unknown) => text(value, 300);

/** Refuses an answer that isn't the promised shape, so a page never shows a wrong count. */
export function readWaiting(value: unknown): Waiting {
  const answer = object(value);
  return {
    posts_to_check: orNull(answer.posts_to_check, part => {
      const posts = object(part);
      return { count: count(posts.count), oldest_at: orNull(posts.oldest_at, words) };
    }),
    findings_held_back: orNull(answer.findings_held_back, part => ({ count: count(object(part).count) })),
    // An older server doesn't send it, and then it can't be told.
    new_reports: orNull(answer.new_reports ?? null, part => ({ count: count(object(part).count) })),
    mistakes: orNull(answer.mistakes, part => {
      const mistakes = object(part);
      if (typeof mistakes.on !== 'boolean') throw new Error('Invalid admin answer');
      return { on: mistakes.on, count: orNull(mistakes.count, count) };
    }),
    github: orNull(answer.github, part => {
      const github = object(part);
      const state = github.state;
      if (state !== 'ok' && state !== 'locked' && state !== 'unreadable') throw new Error('Invalid admin answer');
      return { state, url: orNull(github.url, words), asked_at: orNull(github.asked_at, words) };
    }),
  };
}

/** What waits for the owner. One question for the whole page, asked again after a minute. */
export function useWaiting() {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return useQuery({
    queryKey: ['admin', 'waiting', user?.id],
    queryFn: async ({ signal }) => readWaiting((await api.get('/admin/waiting', { signal })).data),
    enabled: isAdmin && !!user?.id,
    staleTime: 60_000,
    retry: 1,
  });
}
