'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { draftsApi } from '@/lib/api/drafts';
import { decodeDraftControls, generationApi, type DraftControls } from '@/lib/api/socialGeneration';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useSocialMutation } from './useSocial';

function useRoot() {
  const { isAdmin } = useAdmin(), { user } = useAuth();
  return { enabled: isAdmin && !!user?.id, root: ['admin', 'social', user?.id, 'generation'] as const };
}
const once = { retry: false, refetchOnWindowFocus: false } as const;

export function useDraftControls() {
  const { enabled, root } = useRoot();
  return useQuery({ queryKey: [...root, 'controls'], queryFn: ({ signal }) => generationApi.controls(signal), enabled, ...once });
}
export function useDraftSources() {
  const { enabled, root } = useRoot();
  return useQuery({ queryKey: [...root, 'capabilities'], queryFn: ({ signal }) => generationApi.capabilities(signal), enabled, ...once });
}
export function useNightlyDrafts() {
  const { enabled, root } = useRoot();
  return useQuery({ queryKey: [...root, 'nightly'], queryFn: ({ signal }) => draftsApi.nightly(signal), enabled, ...once });
}
/** What one source would write today. Saves nothing. */
export const useTryIt = () => useMutation({ mutationFn: draftsApi.tryIt, retry: false });

/** Saves the choices, all at once, so a change somebody else made in between is refused and never undone. */
export function useSaveDrafts() {
  const qc = useQueryClient(), { root } = useRoot();
  const command = useSocialMutation();
  const save = async (now: DraftControls, change: Partial<Omit<DraftControls, 'version'>>) => {
    const { version, ...rest } = now;
    try { qc.setQueryData([...root, 'controls'], await command.run('/generation/controls', { expected_version: version, ...rest, ...change, reason: 'Changed in Settings' }, decodeDraftControls, { method: 'patch' })); }
    catch (error) { await qc.invalidateQueries({ queryKey: [...root, 'controls'] }); throw error; }
  };
  return { save, busy: command.isPending };
}
