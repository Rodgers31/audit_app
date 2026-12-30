import { useSyncExternalStore } from 'react';

/** The width at which the open book shows both of its pages. Keep it the same as in book.module.css. */
const WIDE = '(min-width: 820px)';

function subscribe(listener: () => void) {
  const query = window.matchMedia?.(WIDE);
  query?.addEventListener('change', listener);
  return () => query?.removeEventListener('change', listener);
}

export function useWide(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia?.(WIDE).matches ?? true, () => true);
}
