'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

const EVERY = 8000;

/**
 * Moves to the next county by itself while the map is on screen.
 *
 * It waits while the reader points at the map or the report, or has another
 * tab in front. It stops for good once they tap, tab into it or choose a
 * county, and never starts when motion is turned off. Only the play button
 * starts it again. It never scrolls and never moves focus.
 */
export function useCountyTour(whole: RefObject<HTMLElement | null>, map: RefObject<HTMLElement | null>, next: () => void) {
  const [playing, setPlaying] = useState(false);
  const [near, setNear] = useState(false);
  const held = useRef(false);
  const seen = useRef(false);
  const go = useRef(next);
  useEffect(() => { go.current = next; }, [next]);

  useEffect(() => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPlaying(!still.matches);
    const changed = () => { if (still.matches) setPlaying(false); };
    still.addEventListener('change', changed);
    return () => still.removeEventListener('change', changed);
  }, []);

  useEffect(() => {
    if (!map.current || typeof IntersectionObserver === 'undefined') { setNear(true); return; }
    const onScreen = new IntersectionObserver(([entry]) => { seen.current = entry.isIntersecting; }, { threshold: 0.5 });
    const coming = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setNear(true); }, { rootMargin: '400px' });
    onScreen.observe(map.current);
    coming.observe(map.current);
    return () => { onScreen.disconnect(); coming.disconnect(); };
  }, [map]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => { if (seen.current && !held.current && !document.hidden) go.current(); }, EVERY);
    return () => window.clearInterval(timer);
  }, [playing]);

  const stop = useCallback(() => setPlaying(false), []);
  const isPlay = (target: EventTarget) => target instanceof Element && !!target.closest('[data-play]');
  return {
    playing, near, stop,
    toggle: useCallback(() => setPlaying(now => !now), []),
    /** Goes on the whole block: any touch or tab stop inside it stops the tour, except the play button itself. */
    stops: {
      onPointerDownCapture: (event: { target: EventTarget }) => { if (!isPlay(event.target)) stop(); },
      onFocusCapture: (event: { target: EventTarget; relatedTarget: EventTarget | null }) => {
        const from = event.relatedTarget;
        if (!isPlay(event.target) && !(from instanceof Node && whole.current?.contains(from) && !isPlay(from))) stop();
      },
    },
    /** Goes on the parts a reader points at to read. */
    holds: {
      onPointerEnter: (event: { pointerType: string }) => { if (event.pointerType !== 'touch') held.current = true; },
      onPointerLeave: () => { held.current = false; },
    },
  };
}
