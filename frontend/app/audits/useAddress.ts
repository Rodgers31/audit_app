'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';

const CHANGED = 'auditgava:address';
/**
 * The last choice made here, held for a moment. After each change Next writes its
 * own copy of the address, so of two quick choices the first can come back for a
 * moment, and the second would be lost.
 */
let last: { path: string; search: string } | null = null;
let settle: ReturnType<typeof setTimeout> | undefined;
const SETTLED = 1000;
const now = () => (last && last.path === window.location.pathname ? last.search : window.location.search);
const letGo = () => { clearTimeout(settle); last = null; };

const subscribe = (changed: () => void) => {
  const moved = () => { letGo(); changed(); };
  window.addEventListener('popstate', moved);
  window.addEventListener(CHANGED, changed);
  return () => {
    letGo();
    window.removeEventListener('popstate', moved);
    window.removeEventListener(CHANGED, changed);
  };
};

/**
 * What the reader chose, kept in the page's address. Unlike `useSearchParams`,
 * the server can still send the whole page: it draws the first choice, and a
 * shared link's own choice is drawn as soon as the page is ready.
 */
export function useAddress() {
  const search = useSyncExternalStore(subscribe, now, () => '');
  const asked = useMemo(() => new URLSearchParams(search), [search]);
  /** Null or an empty text takes a choice out. `push` adds a step the back button undoes. */
  const choose = useCallback((next: Record<string, string | null | undefined>, push = false) => {
    const params = new URLSearchParams(now());
    for (const [name, value] of Object.entries(next)) {
      if (value) params.set(name, value); else params.delete(name);
    }
    const text = params.toString();
    last = { path: window.location.pathname, search: text ? `?${text}` : '' };
    window.history[push ? 'pushState' : 'replaceState'](null, '', `${last.path}${last.search}${window.location.hash}`);
    window.dispatchEvent(new Event(CHANGED));
    clearTimeout(settle);
    settle = setTimeout(() => { last = null; window.dispatchEvent(new Event(CHANGED)); }, SETTLED);
  }, []);
  return { asked, choose };
}
