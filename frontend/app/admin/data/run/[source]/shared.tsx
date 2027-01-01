import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Facts } from '@/components/admin/kit';
import { Button, ButtonLink } from '@/components/kit';
import { clock, nightDate } from '@/lib/admin/nights';
import { useStartRun, whyRefused, type Run, type RunPlace } from '@/lib/admin/runs';
import { UNKNOWN } from '../../parts';
import styles from './run.module.css';

/* What running one source and running the whole load have in common. */

export const number = (value: number | null) => value === null ? '–' : value.toLocaleString('en-GB');
export const figures = (value: number) => `${number(value)} figure${value === 1 ? '' : 's'}`;
/** "8 pm", "7:30 am" */
const shortClock = (moment: string) => clock(moment).replace(':00', '');
const sameDay = (moment: string, now: number) => nightDate(moment) === nightDate(new Date(now).toISOString());
/** "at 9:40 am", and with its date when that wasn't today */
export const when = (moment: string, now: number) => sameDay(moment, now) ? `at ${clock(moment)}` : `on ${nightDate(moment)}, ${clock(moment)}`;

/** The time now, kept fresh: a try may only be loaded for an hour. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function slipTitle(run: Run, now: number): string {
  if (run.state === 'asked' || run.state === 'not_started') return `Asked ${when(run.asked_at, now)}`;
  if (run.state === 'started') return `Started ${when(run.started_at ?? run.asked_at, now)}`;
  return `${run.kind === 'try' ? 'Tried' : run.state !== 'finished' ? 'Stopped' : run.kind === 'load' ? 'Loaded' : 'Put back'} ${when(run.finished_at ?? run.asked_at, now)}`;
}

/** What came of the page refresh after a load. */
export const pagesSaid = (run: Run, them: string) => run.pages_refreshed ? `The pages show ${them} now.`
  : run.pages_refreshed === false ? 'The pages weren’t refreshed, so they can be up to a day behind.'
    : run.over ? 'We can’t tell right now whether the pages were refreshed.' : 'The pages are being refreshed now.';

export function usually(minutes: RunPlace['usual_minutes']): string {
  if (!minutes) return UNKNOWN;
  const { from, to } = minutes;
  return from === to ? `${to} minute${to === 1 ? '' : 's'}` : `${from} to ${to} minutes`;
}

/** Ask GitHub for it. Two clicks at once are one. */
export function useAsk(source: string, onAsked: (run: Run) => void) {
  const start = useStartRun(source), sending = useRef(false);
  return {
    asking: start.isPending, forget: start.reset,
    refused: start.error ? whyRefused(start.error) ?? 'We can’t reach the server, so we don’t know if it started.' : null,
    ask: (what: Parameters<typeof start.mutate>[0]) => {
      if (sending.current) return;
      sending.current = true;
      start.mutate(what, { onSuccess: onAsked, onSettled: () => { sending.current = false; } });
    },
  };
}

/** The facts, and the way to begin. An off button says why. */
export function Begin({ facts, place, now, still, off, asking, refused, main, going, back, onStart }: {
  /** What it is about, above how long it takes */
  facts: { label: string; value: ReactNode }; place: RunPlace; now: number;
  /** What becomes of the nightly load */
  still: string; off: string | null; asking: boolean; refused: string | null; main: boolean; going: boolean; back: string; onStart: () => void;
}) {
  const why = useId(), night = place.why_not?.code.startsWith('night_');
  return <>
    <Facts items={[
      facts,
      { label: 'Usually takes', value: usually(place.usual_minutes) },
      { label: sameDay(place.next_night_at, now) ? 'Tonight’s load' : 'The next load', value: `${shortClock(place.next_night_at)}${night || !place.can_run ? '' : `. ${still}`}` },
    ]} />
    <div className={styles.buttons}>
      {place.can_run && <Button kind={main ? 'main' : 'other'} disabled={!!off || asking} aria-describedby={off ? why : undefined} onClick={onStart}>{asking ? 'Asking GitHub' : 'Start'}</Button>}
      {!going && <ButtonLink href={back}>Cancel</ButtonLink>}
      {(off || !place.can_run) && <span id={why} className={styles.why}>{place.can_run ? off : 'Nothing can be started from here yet. The server has no key for GitHub.'}</span>}
    </div>
    {refused && <p role='alert' className={styles.refused}>{refused}</p>}
  </>;
}
