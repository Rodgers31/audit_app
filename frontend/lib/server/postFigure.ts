import type { PostFigure } from '@/components/admin/kit/types';
import { readFigure } from '@/lib/admin/postFigures';
import { getApiBase } from '@/lib/api/base';

/** The figure with this key as our own server has it now, or null when it has none. */
export async function figureByKey(key: string, token: string): Promise<PostFigure | null> {
  const answer = await fetch(`${getApiBase()}/api/v1/admin/post-figures/one?${new URLSearchParams({ key })}`, {
    headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20_000),
  });
  if (answer.status === 404) return null;
  if (!answer.ok) throw new Error('figures unavailable');
  const figure = readFigure(await answer.json());
  if (figure.key !== key) throw new Error('not the figure that was asked for');
  return figure;
}
