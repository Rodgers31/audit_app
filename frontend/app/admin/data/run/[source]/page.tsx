'use client';

import { notFound, useParams } from 'next/navigation';
import { useId, useState, type ReactNode } from 'react';
import { AdminPage, Dialog, LoadingShape, NoServer } from '@/components/admin/kit';
import { Box, Button, ButtonLink, TextLink, TillSlip } from '@/components/kit';
import { amount, goesOn, useRun, useRunPlace, WHOLE_LOAD, type Change, type Run, type RunKind, type RunPlace, type WayBack } from '@/lib/admin/runs';
import { sourceLabel } from '@/lib/admin/sourceLabels';
import { isSource } from '@/lib/admin/sources';
import { Out, UNKNOWN } from '../../parts';
import { Begin, figures, number, pagesSaid, slipTitle, useAsk, useNow, when } from './shared';
import { RunWholeLoad } from './whole';
import styles from './run.module.css';

/** "Run county budgets now": only a name that starts with a common word loses its capital. */
const inTitle = (name: string) => /^[A-Z][a-z]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name;
/* ── What you get back ── */

function outcome({ kind, state, result }: Run): string {
  if (state === 'asked') return 'Waiting';
  if (state === 'started') return 'Reading';
  if (state === 'not_started') return 'Didn’t start';
  if (state === 'failed') return 'Failed';
  if (result!.would_change === null) return 'Can’t tell';
  if (result!.would_change === 0) return result!.refused ? 'Part refused' : 'Nothing new';
  return kind === 'load' ? 'Loaded' : kind === 'put_back' ? 'Put back' : `${number(result!.would_change)} new`;
}

/** What came of it, in a sentence or two. */
function said(run: Run, nightly: RunPlace['nightly']): string {
  const { kind, state, result, reason } = run;
  if (state === 'asked') return 'GitHub has our request. It hasn’t started yet.';
  if (state === 'started') return `GitHub is ${kind === 'put_back' ? 'putting them back' : 'reading it'} now. You can close this page. It goes on, and you find it here again.`;
  if (state !== 'finished') return `${reason?.text ?? `${UNKNOWN} why.`}${kind === 'try' || state === 'not_started' ? ' Nothing on the site moved.' : ''}`;
  if (kind === 'put_back') return [`${figures(result!.would_change!)} ${result!.would_change === 1 ? 'is what it was' : 'are what they were'} before that load.`, pagesSaid(run, 'them'), nightly?.on === false && 'This source isn’t read every night any more.'].filter(Boolean).join(' ');
  if (result!.cant_tell) return result!.cant_tell;
  const refused = !!result!.refused && ' We refused part of the report.';
  if (result!.would_change === 0) return refused ? 'We refused part of the report. Nothing in the rest of it would change, so there is nothing to load.' : 'The report hasn’t changed since we last read it, so there is nothing to load.';
  if (kind === 'try') return `${figures(result!.would_change!)} on the site would change.${refused || ''}`;
  return `${figures(result!.would_change!)} changed.${refused || ''} ${pagesSaid(run, 'them')}`;
}

function Slip({ run, now }: { run: Run | null; now: number }) {
  const result = run?.result ?? null, told = (value: number | null | undefined) => number(value ?? null);
  return (
    <TillSlip title={run ? slipTitle(run, now) : 'Not tried yet'} total={{ label: 'Result', value: run ? outcome(run) : '–' }} lines={run?.kind === 'put_back' ? [{ label: 'Figures put back', value: told(result?.would_change) }] : [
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
  const { changes, changes_total: total } = run.result!, done = run.kind !== 'try';
  const rows = all ? changes : changes.slice(0, SHORT);
  const moved = (change: Change) => change.parts.filter(part => part.old !== part.new);
  return (
    <Box title={done ? 'What changed' : 'What would change'} line={done ? 'The figure before, and the figure now.' : 'The figure we have, and the new one.'} flush>
      <ul className={styles.changes}>
        {rows.map((change, i) => (
          <li key={i}>
            <div><b>{change.place}</b><span>{[change.what, change.period, WHAT[change.kind]].filter(Boolean).join(', ')}</span></div>
            <dl>{moved(change).map(part => (
              <div key={part.label}>
                <dt className={change.parts.length === 1 ? 'sr-only' : undefined}>{part.label}</dt>
                <dd>{change.kind !== 'added' && <span><span className='sr-only'>{done ? 'before ' : 'now '}</span>{amount(part.old, part.unit)}</span>}
                  {change.kind === 'changed' && <i aria-hidden='true'>→</i>}
                  {change.kind !== 'gone' && <b><span className='sr-only'>{done ? 'now ' : 'new '}</span>{amount(part.new, part.unit)}</b>}</dd>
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

/* ── Putting the old ones back ── */

/** It switches the nightly reading off, and the night keeps its last two sources. */
const canGoBack = ({ nightly }: RunPlace) => !nightly?.on || nightly.can_switch;

function PutBack({ name, place, way, off, onYes }: { name: string; place: RunPlace; way: WayBack; off: string | null; onYes: () => void }) {
  const [sure, setSure] = useState(false), now = useNow(), id = useId();
  const why = way.why_not?.text ?? off;
  return (
    <Box title='Put the old figures back'>
      <div className={styles.ask}>
        <p>The load {when(way.loaded_at, now)} changed {figures(way.figures)}. We kept the ones from before it.</p>
        <div className={styles.buttons}>
          <Button disabled={!!why} aria-describedby={why ? id : undefined} onClick={() => setSure(true)}>Put them back</Button>
          {why && <span id={id} className={styles.why}>{why}</span>}
        </div>
      </div>
      <Dialog open={sure} title={`Put the old figures of ${name} back?`} onClose={() => setSure(false)} actions={<>
        <Button kind='main' onClick={() => { setSure(false); onYes(); }}>Put them back</Button>
        <Button onClick={() => setSure(false)}>Cancel</Button>
      </>}>
        <p>{figures(way.figures)} on the site {way.figures === 1 ? 'goes back to what it was' : 'go back to what they were'} before that load. {
          place.nightly?.on ? 'The next night would load the new ones again, so we also stop reading this source every night. You can turn that on again later.'
            : place.nightly ? 'This source isn’t read every night, so they stay.' : 'The night doesn’t read this source, so they stay.'}</p>
      </Dialog>
    </Box>
  );
}

function RunSource({ source, name, place }: { source: string; name: string; place: RunPlace }) {
  const now = useNow(), group = useId();
  const [kind, setKind] = useState<RunKind>('try');
  const [asking, setAsking] = useState(false);
  const [mine, setMine] = useState<string | null>(null);
  const id = place.open?.id ?? mine;
  const watched = useRun(id);
  const run = (id && watched.data) || place.open || place.last;
  const going = !!run && goesOn(run);
  // Only the try on this page, and only for as long as the server still takes it.
  const tried = run?.kind === 'try' && run.load_until && Date.parse(run.load_until) > now ? run : null;
  const inTheWay = place.why_not?.text ?? null;
  const off = going ? 'This one is still going.' : inTheWay
    ?? (kind === 'load' && !tried ? run?.kind === 'try' && run.result?.cant_tell || (run?.result?.would_change === 0 ? 'Nothing would change, so there is nothing to load.' : 'Try it first, then you can load it.') : null);
  const { ask, asking: sending, refused, forget } = useAsk(source, answer => { setMine(answer.id); setKind('try'); });
  const back = `/admin/data/sources/${source}`;
  return <>
    <div className={styles.twoBoxes}>
      <Box title={<span id={group}>What should it do?</span>}>
        <div className={styles.ask}>
          <div role='radiogroup' aria-labelledby={group} className={styles.choices}>
            {CHOICES.filter(choice => place.can_load || choice.kind === 'try').map(choice => (
              <label key={choice.kind}>
                <input type='radio' name='kind' checked={kind === choice.kind} disabled={going || sending} onChange={() => { forget(); setKind(choice.kind); }} />
                <span><b>{choice.name}</b><span>{choice.note}</span></span>
              </label>
            ))}
          </div>
          {!place.can_load && <p>It can’t be loaded on its own. It loads with all the others, every night or when you ask: <TextLink href='/admin/data/run/all'>Run the load now</TextLink></p>}
          <Begin facts={{ label: 'Source', value: name }} place={place} now={now} still='This won’t delay it' off={off} asking={sending} refused={refused} main={!tried}
            going={going} back={back} onStart={() => kind === 'load' ? setAsking(true) : ask({ kind: 'try' })} />
        </div>
      </Box>
      <Box title='What you get back' line={run ? undefined : 'It fills in as the run goes.'}>
        <div className={styles.back}>
          <Slip run={run} now={now} />
          <p role='status'>{run && said(run, place.nightly)}</p>
          {watched.error && going && <p role='alert' className={styles.refused}>We can’t reach the server, so this may have moved on.</p>}
          {run && !going && <div className={styles.buttons}>
            {tried && <Button kind='main' disabled={!!inTheWay || sending} onClick={() => setAsking(true)}>Load it</Button>}
            <ButtonLink href={back}>Done</ButtonLink>
            {run.state !== 'finished' && run.record_url && <Out href={run.record_url}>Open on GitHub</Out>}
          </div>}
        </div>
      </Box>
    </div>
    {place.can_run && place.back && <PutBack name={name} place={place} way={place.back} off={going || sending ? 'Another run is still going.' : inTheWay} onYes={() => ask({ kind: 'put_back', of: place.back!.run })} />}
    {run?.result && run.result.changes.length > 0 && <Changes key={run.id} run={run} />}
    <Dialog open={asking && !!tried} title={`Load ${name} for real?`} onClose={() => setAsking(false)} actions={<>
      <Button kind='main' onClick={() => { setAsking(false); ask({ kind: 'load', of: tried!.id }); }}>Load it</Button>
      <Button onClick={() => setAsking(false)}>Cancel</Button>
    </>}>
      {tried && <p>{figures(tried.result!.would_change!)} on the site will change.{canGoBack(place) && ' You can put the old ones back.'}</p>}
    </Dialog>
  </>;
}

/** County borrowing has a page, but its own load brings it in and not this one. */
const RUNS = (source: string) => source === WHOLE_LOAD || isSource(source) && source !== 'county_borrowing';

export default function Page() {
  const { source } = useParams<{ source: string }>();
  if (!RUNS(source)) notFound();
  return <RunPage key={source} source={source} />;
}

function RunPage({ source }: { source: string }) {
  const { data, error, isFetching, refetch } = useRunPlace(source);
  const whole = source === WHOLE_LOAD, name = sourceLabel(source);
  let inside: ReactNode;
  if (data) inside = whole ? <RunWholeLoad place={data} /> : <RunSource source={source} name={name} place={data} />;
  else inside = (
    <Box caption='This page'>
      {error ? <NoServer unknown='if it can be run now' onRetry={() => void refetch()} retrying={isFetching} /> : <LoadingShape lines={9} />}
    </Box>
  );
  return (
    <AdminPage at='/admin/data/run/[source]' title={whole ? 'Run the load now' : `Run ${inTitle(name)} now`}
      crumbs={[{ label: 'Data', href: '/admin/data' }, ...(whole ? [] : [{ label: name, href: `/admin/data/sources/${source}` }])]}>
      {inside}
    </AdminPage>
  );
}
