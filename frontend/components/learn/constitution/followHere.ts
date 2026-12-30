import type { MouseEvent } from 'react';

/** A plain click opens the article in the book on this page. Any other click is the browser's: a new tab, a new window. */
export function followHere(open: () => void) {
  return (event: MouseEvent) => {
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    open();
  };
}
