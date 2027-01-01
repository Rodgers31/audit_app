'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { decodeTurned, postingPaths, readPosting, type Posting, type PostingCommand } from '@/lib/api/posting';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { socialKeys, useSocialMutation } from './useSocial';

const key = (actor: string | undefined) => [...socialKeys.root(actor), 'posting'];

/** The posting switch: on or off, the accounts, and exactly what would go out. */
export function usePosting() {
  const { isAdmin } = useAdmin(), { user } = useAuth();
  return useQuery({ queryKey: key(user?.id), queryFn: ({ signal }) => readPosting(signal), enabled: isAdmin && !!user?.id, retry: false, staleTime: 30_000 });
}

/** Turns posting on or off, or sends posts that were left waiting. The page shows what the server says came of it. */
export function useTurnPosting() {
  const qc = useQueryClient(), { user } = useAuth();
  const command = useSocialMutation();
  const turn = async (what: PostingCommand, body: object) => {
    const answer = await command.run(postingPaths[what], body, decodeTurned);
    qc.setQueryData<Posting>(key(user?.id), answer);
    await Promise.all([qc.invalidateQueries({ queryKey: socialKeys.root(user?.id), refetchType: 'none' }), qc.invalidateQueries({ queryKey: ['admin', 'waiting'] })]);
    return answer;
  };
  return { turn, busy: command.isPending, error: command.error, reset: command.reset };
}

/** After one account changed: read the switch again, because every change moves its version. */
export function useReadPostingAgain() {
  const qc = useQueryClient(), { user } = useAuth();
  return () => qc.invalidateQueries({ queryKey: socialKeys.root(user?.id) });
}
