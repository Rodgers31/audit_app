'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useReducer } from 'react';

const EVERY_MS = 150;
const LONGEST_MS = 30_000;

/**
 * Makes sure a page that has arrived is shown.
 *
 * The React inside Next 15.5 can miss the signal that a page's data is here, when
 * the page sits under a loading screen that has already gone. The reader's press
 * then does nothing: on a county's tabs, up to a third of the time. React looks
 * again after any update, so this sends a small one until the address changes.
 * `a county’s tabs open every time` in e2e/county-page.spec.ts shows the fault.
 */
export default function WakePage(): null {
  const address = `${usePathname()}?${useSearchParams()}`;
  const [, wake] = useReducer((count: number) => count + 1, 0);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      clearInterval(timer);
      const end = Date.now() + LONGEST_MS;
      timer = setInterval(() => (Date.now() < end ? wake() : clearInterval(timer)), EVERY_MS);
    };
    const events = ['click', 'change', 'submit', 'popstate'] as const;
    for (const name of events) window.addEventListener(name, start, true);
    return () => {
      clearInterval(timer);
      for (const name of events) window.removeEventListener(name, start, true);
    };
  }, [address]);
  return null;
}
