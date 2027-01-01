'use client';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { socialMediaApi, type MediaAsset } from '@/lib/api/socialMedia';
import { useQueries, useQuery, type QueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

export function useMediaAccess() { const { isAdmin } = useAdmin(); const { user } = useAuth(); return { actor: user?.id, enabled: isAdmin && !!user?.id }; }
export const mediaKeys = { root: (actor?: string) => ['admin', 'social-media', actor] as const };
export function useMediaCapabilities() {
  const { actor, enabled } = useMediaAccess();
  return useQuery({ queryKey: [...mediaKeys.root(actor), 'capabilities'], queryFn: ({ signal }) => socialMediaApi.capabilities(signal), enabled, retry: false, staleTime: 60000, gcTime: 60000, refetchOnWindowFocus: false });
}
export function useMediaLibrary(page: number, q: string, kind: '' | 'image' | 'video', active: boolean) {
  const { actor, enabled } = useMediaAccess();
  return useQuery({ queryKey: [...mediaKeys.root(actor), 'library', { page, q, kind }], queryFn: ({ signal }) => socialMediaApi.library(page, q, kind, signal), enabled: enabled && active, retry: false, staleTime: 30000, gcTime: 60000, refetchOnWindowFocus: false });
}
export function useMediaPreview(id: string, active: boolean) {
  const { actor, enabled } = useMediaAccess();
  return useQuery({ queryKey: [...mediaKeys.root(actor), 'preview', id], queryFn: ({ signal }) => socialMediaApi.preview(id, signal), enabled: enabled && active, retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: false });
}
/** What the picture store holds, and whether a picture can go out with a post. */
export function usePictureSpace() {
  const { actor, enabled } = useMediaAccess();
  return useQuery({ queryKey: [...mediaKeys.root(actor), 'space'], queryFn: ({ signal }) => socialMediaApi.space(signal), enabled, retry: false, staleTime: 30000, gcTime: 60000 });
}
const savedKey = (actor: string | undefined, id: string) => [...mediaKeys.root(actor), 'saved', id];
/** Remembers a picture that was just saved, so nobody has to ask what it is. */
export const rememberPicture = (client: QueryClient, actor: string | undefined, asset: MediaAsset) => client.setQueryData(savedKey(actor, asset.id), asset);
/** What the saved pictures are. It reads our own records, so it works while the picture store is off. One that can't be read is left out. */
export function useSavedPictures(ids: readonly string[]): { known: ReadonlyMap<string, MediaAsset>; looking: boolean } {
  const { actor, enabled } = useMediaAccess();
  const found = useQueries({ queries: ids.map(id => ({ queryKey: savedKey(actor, id), queryFn: async ({ signal }: { signal: AbortSignal }) => (await socialMediaApi.usage(id, 1, signal)).asset, enabled, retry: false, staleTime: 5 * 60_000 })) });
  const assets = found.flatMap(({ data }) => data ? [data] : []), looking = found.some(({ isLoading }) => isLoading);
  const which = assets.map(asset => `${asset.id}:${asset.version}`).join();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the same pictures in the same versions are the same answer
  return useMemo(() => ({ known: new Map(assets.map(asset => [asset.id, asset])), looking }), [which, looking]);
}
