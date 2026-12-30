import { useMemo, useSyncExternalStore } from 'react';
import { findChapterForArticle } from '@/data/constitution';

const STORAGE_KEY = 'auditgava-constitution-saved-articles';
const CHANGE_EVENT = 'auditgava-constitution-saved-articles-changed';
const EMPTY_SNAPSHOT = '[]';

function getSnapshot() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? EMPTY_SNAPSHOT;
  } catch {
    return EMPTY_SNAPSHOT;
  }
}

function getServerSnapshot() {
  return EMPTY_SNAPSHOT;
}

function readArticleNumbers(snapshot: string): number[] {
  try {
    const values: unknown = JSON.parse(snapshot);
    if (Array.isArray(values)) {
      return Array.from(new Set(values.filter((value): value is number =>
        typeof value === 'number' && Number.isInteger(value) && Boolean(findChapterForArticle(value)),
      )));
    }
  } catch {
    // Malformed browser data is treated as an empty list and repaired on save.
  }
  return [];
}

function subscribe(listener: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === STORAGE_KEY || event.key === null) listener();
  }
  window.addEventListener('storage', onStorage);
  window.addEventListener(CHANGE_EVENT, listener);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(CHANGE_EVENT, listener);
  };
}

export function useSavedArticles() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return useMemo(() => readArticleNumbers(snapshot), [snapshot]);
}

export function toggleSavedArticle(articleNumber: number) {
  try {
    const saved = readArticleNumbers(window.localStorage.getItem(STORAGE_KEY) ?? EMPTY_SNAPSHOT);
    const updated = saved.includes(articleNumber)
      ? saved.filter(number => number !== articleNumber)
      : [...saved, articleNumber];
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return true;
}
