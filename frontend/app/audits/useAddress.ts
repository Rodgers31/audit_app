'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';

const CHANGED = 'auditgava:address';
const subscribe = (changed: () => void) => {
  window.addEventListener('popstate', changed);
  window.addEventListener(CHANGED, changed);
  return () => {
    window.removeEventListener('popstate', changed);
    window.removeEventListener(CHANGED, changed);
  };
};

/**
 * What the reader chose, kept in the page's address. Unlike `useSearchParams`,
 * the server can still send the whole page: it draws the first choice, and a
 * shared link's own choice is drawn as soon as the page is ready.
 */
export function useAddress() {
  const search = useSyncExternalStore(subscribe, () => window.location.search, () => '');
  const asked = useMemo(() => new URLSearchParams(search), [search]);
  /** Null or an empty text takes a choice out. `push` adds a step the back button undoes. */
  const choose = useCallback((next: Record<string, string | null | undefined>, push = false) => {
    const params = new URLSearchParams(window.location.search);
    for (const [name, value] of Object.entries(next)) {
      if (value) params.set(name, value); else params.delete(name);
    }
    const text = params.toString();
    window.history[push ? 'pushState' : 'replaceState'](null, '', `${window.location.pathname}${text ? `?${text}` : ''}${window.location.hash}`);
    window.dispatchEvent(new Event(CHANGED));
  }, []);
  return { asked, choose };
}
