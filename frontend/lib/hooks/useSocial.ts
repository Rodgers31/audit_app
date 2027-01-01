'use client';

import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { DeliveryFilter, EditorialState, sendSocialCommand, SocialApiError, SocialPost, socialApi, SocialSummary } from '@/lib/api/social';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { confirmSocialCommand, socialCommandKey, socialCommandIdentity, recoverGeneratedRulePath } from '@/lib/api/socialCommandRecovery';

export const socialKeys = {
  root: (actor: string | undefined) => ['admin', 'social', actor] as const,
  lists: (actor: string | undefined) => [...socialKeys.root(actor), 'posts'] as const,
  list: (actor: string | undefined, page: number, state?: EditorialState, delivery_filter: DeliveryFilter = 'all', origin_type?: string, content_type?: string) => [...socialKeys.lists(actor), { page, editorial_state: state, delivery_filter, origin_type, content_type }] as const,
  detail: (actor: string | undefined, id: string) => [...socialKeys.root(actor), 'post', id] as const,
  status: (actor: string | undefined, id: string) => [...socialKeys.root(actor), 'status', id] as const,
  histories: (actor: string | undefined, id: string) => [...socialKeys.root(actor), 'history', id] as const,
  history: (actor: string | undefined, id: string, page: number) => [...socialKeys.histories(actor, id), page] as const,
};
function useSocialAccess() {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return { enabled: isAdmin, actor: user?.id };
}
export function useSocialPosts(page: number, state?: EditorialState, active = true, delivery: DeliveryFilter = 'all', origin_type?: string, content_type?: string) {
  const { enabled, actor } = useSocialAccess();
  return useQuery({ queryKey: socialKeys.list(actor, page, state, delivery, origin_type, content_type), queryFn: ({ signal }) => socialApi.posts(page, state, signal, delivery, origin_type, content_type), enabled: enabled && active, staleTime: 30_000, gcTime: 60_000, retry: false, refetchOnWindowFocus: false });
}
export function useSocialHistory(id: string, page: number, active: boolean) {
  const { enabled, actor } = useSocialAccess();
  return useQuery({ queryKey: socialKeys.history(actor, id, page), queryFn: ({ signal }) => socialApi.history(id, page, signal), enabled: enabled && active, staleTime: 30_000, gcTime: 60_000, retry: false, refetchOnWindowFocus: false });
}
export function hasActiveDelivery(post: SocialSummary | undefined) {
  return !!post?.targets.some(t => ['queued', 'claimed', 'dispatching', 'processing', 'retry_wait', 'reconciling'].includes(t.state));
}
function inconsistentStatus(compact: SocialSummary, current: SocialSummary | undefined) {
  return !!current && (compact.id !== current.id || compact.version < current.version || (compact.version === current.version && compact.revision_id !== current.revision_id));
}
function statusError() {
  return new SocialApiError('INVALID_RESPONSE', 'Delivery status is stale or refers to an inconsistent revision. The current document and results were preserved; refresh the full revision.');
}
export function useSocialPost(id: string | undefined, active = true) {
  const { enabled, actor } = useSocialAccess();
  return useQuery({
    queryKey: socialKeys.detail(actor, id ?? ''), queryFn: ({ signal }) => socialApi.post(id!, signal),
    enabled: enabled && !!id && active, staleTime: 60_000, gcTime: 60_000, retry: false,
    refetchOnWindowFocus: false,
  });
}
export function useSocialDeliveryStatus(post: SocialPost | undefined) {
  const { enabled, actor } = useSocialAccess();
  const qc = useQueryClient();
  const requestedVersions = useRef(new Map<string, number>());
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden');
    update(); document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  const status = useQuery({
    queryKey: socialKeys.status(actor, post?.id ?? ''),
    queryFn: async ({ signal }) => {
      const id = post!.id;
      const compact = await socialApi.postStatus(id, signal);
      // Read this actor's latest values after the request completes. A full
      // refresh or a prior compact response may have advanced meanwhile.
      const current = qc.getQueryData<SocialPost>(socialKeys.detail(actor, id)) ?? post;
      const previous = qc.getQueryData<SocialSummary>(socialKeys.status(actor, id));
      if (compact.id !== id || inconsistentStatus(compact, current) || inconsistentStatus(compact, previous)) throw statusError();
      return compact;
    },
    // A contract failure stays stopped across visibility changes/rerenders.
    // The returned refetch still permits an explicit administrator retry.
    enabled: query => enabled && visible && hasActiveDelivery(post) && !query.state.error,
    staleTime: 15_000, gcTime: 60_000, retry: false,
    refetchOnWindowFocus: false, refetchIntervalInBackground: false,
    refetchInterval: query => {
      const compact = query.state.data;
      if (!visible || query.state.error || !post) return false;
      if (compact && inconsistentStatus(compact, post)) return false;
      return hasActiveDelivery(compact ?? post) ? 15_000 : false;
    },
  });
  useEffect(() => {
    const compact = status.data;
    if (status.error || !compact || !post || compact.id !== post.id) return;
    const key = socialKeys.detail(actor, compact.id);
    const detail = qc.getQueryData<SocialPost>(key);
    if (!detail) return;
    if (compact.version === detail.version && compact.revision_id === detail.revision_id) {
      // Only delivery fields change. Never replace a document/revision with a summary.
      qc.setQueryData(key, { ...detail, targets: compact.targets, publication: compact.publication, historical_targets: compact.historical_targets, historical_target_count: compact.historical_target_count, delivery_status: compact.delivery_status, updated_at: compact.updated_at });
    } else if (compact.version > detail.version) {
      const scope = JSON.stringify([actor, compact.id]);
      if ((requestedVersions.current.get(scope) ?? 0) >= compact.version) return;
      requestedVersions.current.set(scope, compact.version);
      void qc.invalidateQueries({ queryKey: key, exact: true });
    }
  }, [status.data, status.error, post?.id, actor, qc]);
  const inconsistent = status.data && post && inconsistentStatus(status.data, post);
  return { ...status, error: status.error ?? (inconsistent ? statusError() : null) };
}
export function useSocialAccounts() {
  const { enabled, actor } = useSocialAccess();
  return useQuery({ queryKey: [...socialKeys.root(actor), 'accounts'], queryFn: ({ signal }) => socialApi.accounts(signal), enabled, staleTime: 60_000, gcTime: 60_000, retry: false, refetchOnWindowFocus: false });
}
export function useSocialSystem() {
  const { enabled, actor } = useSocialAccess();
  return useQuery({ queryKey: [...socialKeys.root(actor), 'system'], queryFn: ({ signal }) => socialApi.status(signal), enabled, staleTime: 30_000, gcTime: 60_000, retry: false, refetchOnWindowFocus: false });
}
interface Command {
  path: string; body: object; method: 'post' | 'patch'; identity: string; key?: string;
  decode: (value: unknown) => unknown; postId?: string; actor?: string;
}
/** A rejected/ambiguous command keeps its key and exact body for explicit retries. */
export function useSocialMutation() {
  const { enabled, actor } = useSocialAccess();
  const qc = useQueryClient();
  const mutation = useMutation<unknown, SocialApiError, Command>({
    retry: false,
    mutationFn: c => {
      if (!enabled || !c.actor) throw new SocialApiError('ACCESS_DENIED', 'An authenticated admin session is required.');
      c.path = recoverGeneratedRulePath(c.actor, c.method, c.path, c.body);
      c.identity = socialCommandIdentity(c.actor, c.method, c.path, c.body);
      c.key = socialCommandKey(c.actor, c.identity);
      return sendSocialCommand(c.path, c.body, c.key, c.decode, c.method);
    },
    onSuccess: async (result, c) => {
      // Keep returned detail current without marking asynchronous publication successful.
      if (result && typeof result === 'object' && 'document' in result && 'id' in result) {
        const post = result as SocialPost;
        qc.setQueryData(socialKeys.detail(c.actor, post.id), post);
      } else if (c.postId) {
        await qc.invalidateQueries({ queryKey: socialKeys.detail(c.actor, c.postId), exact: true });
      }
      if (c.postId) await qc.invalidateQueries({ queryKey: socialKeys.status(c.actor, c.postId), exact: true });
      if (c.postId) await qc.invalidateQueries({ queryKey: socialKeys.histories(c.actor, c.postId) });
      if (c.path !== '/controls') await qc.invalidateQueries({ queryKey: socialKeys.lists(c.actor) });
      // The gold counts in the menu: a post that was checked no longer waits.
      if (c.path.startsWith('/posts')) void qc.invalidateQueries({ queryKey: ['admin', 'waiting'] });
      if (c.path === '/controls' || /\/(publish|publish-now|schedule|reschedule|cancel|retry|resume)$/.test(c.path)) {
        await qc.invalidateQueries({ queryKey: [...socialKeys.root(c.actor), 'system'], exact: true });
      }
      // React Query surfaces storage failures through the same error boundary
      // as transport/decoder failures. Never silently discard uncertain intent.
      confirmSocialCommand(c.actor, c.identity, c.key!);
    },
  });
  async function run<T>(path: string, body: object, decode: (value: unknown) => T, options: { method?: 'post' | 'patch'; postId?: string } = {}): Promise<T> {
    const method = options.method ?? 'post';
    const identity = socialCommandIdentity(actor, method, path, body);
    const result = await mutation.mutateAsync({ path, body, decode, method, identity, postId: options.postId, actor }) as T;
    // Success confirms this intent. A later intentional duplicate/retry is a new
    // command; ambiguous transport or decoder failures keep the original key.
    return result;
  }
  return { ...mutation, run };
}
