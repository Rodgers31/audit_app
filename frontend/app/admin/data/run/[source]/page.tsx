'use client';

import { notFound, useParams } from 'next/navigation';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AdminPage, Dialog, Facts, LoadingShape, NoServer } from '@/components/admin/kit';
import { Box, Button, ButtonLink, TillSlip } from '@/components/kit';
import { clock, nightDate } from '@/lib/admin/nights';
import { amount, goesOn, useRun, useRunPlace, useStartRun, whyRefused, type Change, type Run, type RunKind, type RunPlace } from '@/lib/admin/runs';
import { sourceLabel } from '@/lib/admin/sourceLabels';
import { isSource } from '@/lib/admin/sources';
import { Out, UNKNOWN } from '../../parts';
import styles from './run.module.css';

/** "Run county budgets now": only a name that starts with a common word loses its capital. */
const inTitle = (name: string) => /^[A-Z][a-z]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name;
const number = (value: number | null) => value === null ? '–' : value.toLocaleString('en-GB');
const figures = (value: number) => `${number(value)} figure${value === 1 ? '' : 's'}`;
/** "8 pm", "7:30 am" */
const shortClock = (moment: string) => clock(moment).replace(':00', '');
const sameDay = (moment: string, now: number) => nightDate(moment) === nightDate(new Date(now).toISOString());
/** "at 9:40 am", and with its date when that wasn't today */
const when = (moment: string, now: number) => sameDay(moment, now) ? `at ${clock(moment)}` : `on ${nightDate(moment)}, ${clock(moment)}`;

/** The time now, kept fresh: a try may only be loaded for an hour. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/* ── What you get back ── */

function slipTitle(run: Run, now: number): string {
  if (run.state === 'asked' || run.state === 'not_started') return `Asked ${when(run.asked_at, now)}`;
  if (run.state === 'started') return `Started ${when(run.started_at ?? run.asked_at, now)}`;
  return `${run.kind === 'try' ? 'Tried' : run.state === 'finished' ? 'Loaded' : 'Stopped'} ${when(run.finished_at ?? run.asked_at, now)}`;
}

function outcome({ kind, state, result }: Run): string {
  if (state === 'asked') return 'Waiting';
  if (state === 'started') return 'Reading';
  if (state === 'not_started') return 'Didn’t start';
  if (state === 'failed') return 'Failed';
  if (result!.would_change === null) return 'Can’t tell';
  if (result!.would_change === 0) return 'Nothing new';
  return kind === 'load' ? 'Loaded' : `${number(result!.would_change)} new`;
}

/** What came of it, in a sentence or two. */
function said(run: Run): string {
  const { kind, state, result, reason } = run;
  if (state === 'asked') return 'GitHub has our request. It hasn’t started yet.';
  if (state === 'started') return 'GitHub is reading it now. You can close this page. It goes on, and you find it here again.';
  if (state !== 'finished') return `${reason?.text ?? `${UNKNOWN} why.`}${kind === 'try' || state === 'not_started' ? ' Nothing on the site moved.' : ''}`;
  if (result!.cant_tell) return result!.cant_tell;
  if (result!.would_change === 0) return 'The report hasn’t changed since we last read it, so there is nothing to load.';
  if (kind === 'try') return `${figures(result!.would_change!)} on the site would change.`;
  const pages = run.pages_refreshed ? 'The pages show them now.'
    : run.pages_refreshed === false ? 'The pages weren’t refreshed, so they can be up to a day behind.'
      : run.over ? 'We can’t tell right now whether the pages were refreshed.' : 'The pages are being refreshed now.';
  return `${figures(result!.would_change!)} changed. ${pages}`;
}

function Slip({ run, now }: { run: Run | null; now: number }) {
  const result = run?.result ?? null, told = (value: number | null | undefined) => number(value ?? null);
  return (
    <TillSlip title={run ? slipTitle(run, now) : 'Not tried yet'} total={{ label: 'Result', value: run ? outcome(run) : '–' }} lines={[
      // Some sources hold forecasts, names or questions, and have no year to show.
      ...(result && result.report === null && !result.cant_tell ? [] : [{ label: 'Report', value: result?.report ?? '–' }]),
      { label: 'Figures read', value: told(result?.read) },
      { label: 'The same as now', value: told(result?.same) },
      { label: run?.kind === 'load' ? 'Changed' : 'Would change', value: told(result?.would_change) },
      { label: 'Refused', value: told(result?.refused), wrong: !!result?.refused },
    ]} />
  );
}

const SHORT = 20;
const WHAT = { changed: null, added: 'new', gone: 'taken out' } as const;

/** Every figure that would change, old beside new. */
function Changes({ run }: { run: Run }) {
  const [all, setAll] = useState(false);
  const { changes, changes_total: total } = run.result!;
  const rows = all ? changes : changes.slice(0, SHORT);
  const moved = (change: Change) => change.parts.filter(part => part.old !== part.new);
  return (
    <Box title={run.kind === 'load' ? 'What changed' : 'What would change'} line='The figure we have, and the new one.' flush>
      <ul className={styles.changes}>
        {rows.map((change, i) => (
          <li key={i}>
            <div><b>{change.place}</b><span>{[change.what, change.period, WHAT[change.kind]].filter(Boolean).join(', ')}</span></div>
            <dl>{moved(change).map(part => (
              <div key={part.label}>
                <dt className={change.parts.length === 1 ? 'sr-only' : undefined}>{part.label}</dt>
                <dd>{change.kind !== 'added' && <span><span className='sr-only'>now </span>{amount(part.old, part.unit)}</span>}
                  {change.kind === 'changed' && <i aria-hidden='true'>→</i>}
                  {change.kind !== 'gone' && <b><span className='sr-only'>new </span>{amount(part.new, part.unit)}</b>}</dd>
              </div>
            ))}</dl>
          </li>
        ))}
      </ul>
      {(changes.length > SHORT || changes.length < total!) && (
        <div className={styles.more}>
          {changes.length > SHORT && <Button onClick={() => setAll(!all)} aria-expanded={all}>{all ? 'Show fewer' : `Show ${number(changes.length)}`}</Button>}
          {changes.length < total! && <span>{number(total)} in all. We list the first {number(changes.length)}.</span>}
        </div>
      )}
    </Box>
  );
}

/* ── What should it do? ── */

const CHOICES: readonly { kind: RunKind; name: string; note: string }[] = [
  { kind: 'try', name: 'Try it first', note: 'Reads the report and shows what would change. Nothing on the site moves.' },
  { kind: 'load', name: 'Load it', note: 'Reads the report, runs the checks and puts the figures on the site.' },
];

function usually(minutes: RunPlace['usual_minutes']): string {
  if (!minutes) return UNKNOWN;
  const { from, to } = minutes;
  return from === to ? `${to} minute${to === 1 ? '' : 's'}` : `${from} to ${to} minutes`;
}

function RunSource({ source, name, place }: { source: string; name: string; place: RunPlace }) {
  const now = useNow(), group = useId(), why = useId();
  const [kind, setKind] = useState<RunKind>('try');
  const [asking, setAsking] = useState(false);
  const [mine, setMine] = useState<string | null>(null);
  const start = useStartRun(source);
  const id = place.open?.id ?? mine;
  const watched = useRun(id);
  const run = (id && watched.data) || place.open || place.last;
  const going = !!run && goesOn(run);
  // Only the try on this page, and only for as long as the server still takes it.
  const tried = run?.kind === 'try' && run.load_until && Date.parse(run.load_until) > now ? run : null;
  const inTheWay = place.why_not?.text ?? null;
  const off = going ? 'This one is still going.' : inTheWay
    ?? (kind === 'load' && !tried ? run?.kind === 'try' && run.result?.cant_tell || (run?.result?.would_change === 0 ? 'Nothing would change, so there is nothing to load.' : 'Try it first, then you can load it.') : null);
  const refused = start.error ? whyRefused(start.error) ?? 'We can’t reach the server, so we don’t know if it started.' : null;
  // Two clicks at once are one.
  const sending = useRef(false);
  const ask = (what: Parameters<typeof start.mutate>[0]) => {
    if (sending.current) return;
    sending.current = true;
    start.mutate(what, { onSuccess: answer => { setMine(answer.id); setKind('try'); }, onSettled: () => { sending.current = false; } });
  };
  const back = `/admin/data/sources/${source}`;
  const night = place.why_not?.code.startsWith('night_');
  return <>
    <div className={styles.twoBoxes}>
      <Box title={<span id={group}>What should it do?</span>}>
        <div className={styles.ask}>
          <div role='radiogroup' aria-labelledby={group} className={styles.choices}>
            {CHOICES.map(choice => (
              <label key={choice.kind}>
                <input type='radio' name='kind' checked={kind === choice.kind} disabled={going || start.isPending} onChange={() => { start.reset(); setKind(choice.kind); }} />
                <span><b>{choice.name}</b><span>{choice.note}</span></span>
              </label>
            ))}
          </div>
          <Facts items={[
            { label: 'Source', value: name },
            { label: 'Usually takes', value: usually(place.usual_minutes) },
            { label: sameDay(place.next_night_at, now) ? 'Tonight’s load' : 'The next load', value: `${shortClock(place.next_night_at)}${night || !place.can_run ? '' : '. This won’t delay it'}` },
          ]} />
          <div className={styles.buttons}>
            {place.can_run && <Button kind={tried ? 'other' : 'main'} disabled={!!off || start.isPending} aria-describedby={off ? why : undefined}
              onClick={() => kind === 'load' ? setAsking(true) : ask({ kind: 'try' })}>{start.isPending ? 'Asking GitHub' : 'Start'}</Button>}
            {!going && <ButtonLink href={back}>Cancel</ButtonLink>}
            {(off || !place.can_run) && <span id={why} className={styles.why}>{place.can_run ? off : 'Nothing can be started from here yet. The server has no key for GitHub.'}</span>}
          </div>
          {refused && <p role='alert' className={styles.refused}>{refused}</p>}
        </div>
      </Box>
      <Box title='What you get back' line={run ? undefined : 'It fills in as the run goes.'}>
        <div className={styles.back}>
          <Slip run={run} now={now} />
          <p role='status'>{run && said(run)}</p>
          {watched.error && going && <p role='alert' className={styles.refused}>We can’t reach the server, so this may have moved on.</p>}
          {run && !going && <div className={styles.buttons}>
            {tried && <Button kind='main' disabled={!!inTheWay || start.isPending} onClick={() => setAsking(true)}>Load it</Button>}
            <ButtonLink href={back}>Done</ButtonLink>
            {run.state !== 'finished' && run.record_url && <Out href={run.record_url}>Open on GitHub</Out>}
          </div>}
        </div>
      </Box>
    </div>
    {run?.result && run.result.changes.length > 0 && <Changes key={run.id} run={run} />}
    <Dialog open={asking && !!tried} title={`Load ${name} for real?`} onClose={() => setAsking(false)} actions={<>
      <Button kind='main' onClick={() => { setAsking(false); ask({ kind: 'load', of: tried!.id }); }}>Load it</Button>
      <Button onClick={() => setAsking(false)}>Cancel</Button>
    </>}>
      {tried && <p>{figures(tried.result!.would_change!)} on the site will change.</p>}
    </Dialog>
  </>;
}

/** County borrowing has a page, but its own load brings it in and not this one. */
const RUNS = (source: string) => isSource(source) && source !== 'county_borrowing';

export default function Page() {
  const { source } = useParams<{ source: string }>();
  if (!RUNS(source)) notFound();
  return <RunPage key={source} source={source} />;
}

function RunPage({ source }: { source: string }) {
  const { data, error, isFetching, refetch } = useRunPlace(source);
  const name = sourceLabel(source);
  let inside: ReactNode;
  if (data) inside = <RunSource source={source} name={name} place={data} />;
  else inside = (
    <Box caption='This page'>
      {error ? <NoServer unknown='if it can be run now' onRetry={() => void refetch()} retrying={isFetching} /> : <LoadingShape lines={9} />}
    </Box>
  );
  return (
    <AdminPage at='/admin/data/run/[source]' title={`Run ${inTitle(name)} now`}
      crumbs={[{ label: 'Data', href: '/admin/data' }, { label: name, href: `/admin/data/sources/${source}` }]}>
      {inside}
    </AdminPage>
  );
}
