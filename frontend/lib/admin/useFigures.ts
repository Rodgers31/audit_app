import { useQuery } from '@tanstack/react-query';
import type { PictureStyle, PostFigure } from '@/components/admin/kit/types';
import api from '@/lib/api/axios';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { readFigures, STYLES } from './postFigures';

const GROUPS = ['counties', 'debt', 'audits', 'budget'] as const;
/**
 * For each style, the first figure on the site that comes in it, or null when
 * none does. One question for each group, so a style isn't missed because it
 * is further down one long list.
 */
export function useFigureForEachStyle() {
  const { isAdmin } = useAdmin();
  const { user } = useAuth();
  return useQuery({
    queryKey: ['admin', 'figure-for-each-style', user?.id],
    queryFn: async ({ signal }) => {
      const pages = await Promise.all(GROUPS.map(async group => readFigures((await api.get('/admin/post-figures', { params: { group, page: 1 }, signal })).data)));
      const all = pages.flatMap(page => page.figures);
      return Object.fromEntries(STYLES.map(style => [style, all.find(figure => figure.picture.style === style) ?? null])) as Record<PictureStyle, PostFigure | null>;
    },
    enabled: isAdmin && !!user?.id, staleTime: 5 * 60_000, retry: 1,
  });
}
