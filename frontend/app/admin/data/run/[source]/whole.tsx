import { useState } from 'react';
import { Dialog, Row, Rows, StateMark, markOf, type NightSource } from '@/components/admin/kit';
import { Box, Button, ButtonLink, TillSlip } from '@/components/kit';
import { goesOn, useRun, WHOLE_LOAD, type Run, type RunPlace } from '@/lib/admin/runs';
import { broughtToReaders, BUDGET_WAITS, capital, saidOf } from '@/lib/admin/sources';
import { sourceLabel } from '@/lib/admin/sourceLabels';
import { Out, UNKNOWN } from '../../parts';
import { Begin, number, pagesSaid, slipTitle, useAsk, useNow, usually } from './shared';
import styles from './run.module.css';

const sources = (many: number) => `${many} source${many === 1 ? '' : 's'}`;
/** The ones that are done and have nothing new to show. */
const missed = (run: Run) => run.sources!.filter(row => row.state !== null && row.state !== 'loaded' && row.state !== 'switched_off').length;

function outcome(run: Run): string {
  if (run.state === 'asked') return 'Waiting';
  if (run.state === 'started') return 'Reading';
  if (run.state === 'not_started') return 'Didn’t start';
  if (run.state === 'failed') return 'Failed';
  return run.sources_loaded === run.sources_total ? 'Loaded' : `${run.sources_loaded} of ${run.sources_total}`;
}

/** What came of it, in a sentence or two. */
function said(run: Run): string {
  const { state, reason, sources_loaded: loaded, sources_total: total } = run;
  if (state === 'asked') return 'GitHub has our request. It hasn’t started yet.';
  if (state === 'started') return 'GitHub is reading them now. You can close this page. It goes on, and you find it here again.';
  const why = reason?.text ?? `${UNKNOWN} why.`;
  if (state === 'not_started') return `${why} Nothing on the site moved.`;
  if (state === 'failed') return `${why} ${loaded} of ${total} sources had loaded by then.`;
  const brought = broughtToReaders(run.sources!), pages = `${brought ? pagesSaid(run, `the new ${brought}`) : 'None of them changes a page.'} ${BUDGET_WAITS}`;
  if (loaded === total) return `All ${total} sources loaded. ${pages}`;
  if (!loaded) return 'No source loaded. Every figure on the site is the one we had.';
  const not = total! - loaded!;
  return `${sources(not)} didn’t load, and ${not === 1 ? 'keeps the figures it' : 'keep the figures they'} had. ${pages}`;
}

function Slip({ run, now }: { run: Run | null; now: number }) {
  const known = run && run.state !== 'not_started' && run.state !== 'asked' ? run : null, not = known && missed(known);
  return (
    <TillSlip title={run ? slipTitle(run, now) : 'Not run yet'} total={{ label: 'Result', value: run ? outcome(run) : '–' }} lines={[
      { label: 'Sources', value: number(run?.sources_total ?? null) },
      { label: 'Loaded', value: number(known?.sources_loaded ?? null) },
      { label: 'Didn’t load', value: number(not), wrong: !!not },
    ]} />
  );
}

const wordOf = (row: NightSource) => row.state ? capital(saidOf(row)) : row.started_at ? 'Reading now' : 'Waiting';

/** Every source, in the order it was read. */
function SourceBySource({ run }: { run: Run }) {
  return (
    <Box title='Source by source' line='In the order they are read.'>
      <Rows>
        {run.sources!.map(row => (
          <Row key={row.source} title={sourceLabel(row.source)} note={row.reason?.text}
            start={row.state ? <StateMark mark={markOf(row.state)} size={18} label='' /> : <i className={styles.noMark} />}>
            <span className={styles.word}>{wordOf(row)}</span>
          </Row>
        ))}
      </Rows>
    </Box>
  );
}

/** The night's own load, started now. There is no try: the night has none either. */
export function RunWholeLoad({ place }: { place: RunPlace }) {
  const now = useNow();
  const [sure, setSure] = useState(false);
  const [mine, setMine] = useState<string | null>(null);
  const { ask, asking, refused } = useAsk(WHOLE_LOAD, answer => setMine(answer.id));
  const id = place.open?.id ?? mine;
  const watched = useRun(id);
  const run = (id && watched.data) || place.open || place.last;
  const going = !!run && goesOn(run), many = place.sources;
  const off = going ? 'This one is still going.' : place.why_not?.text ?? null;
  return <>
    <div className={styles.twoBoxes}>
      <Box title='What it does'>
        <div className={styles.ask}>
          <p>Reads every source that is switched on, runs the checks and saves the figures. {BUDGET_WAITS} It is the nightly load, started now, so it can’t be tried first.</p>
          <Begin facts={{ label: 'Sources', value: !many ? UNKNOWN : many.on === many.of ? `${many.on}, all of them` : `${many.on}. You switched ${many.of - many.on} off` }} place={place} now={now}
            still='It still runs' off={off} asking={asking} refused={refused} main going={going} back='/admin/data' onStart={() => setSure(true)} />
        </div>
      </Box>
      <Box title='What you get back' line={run ? undefined : 'It fills in as the run goes.'}>
        <div className={styles.back}>
          <Slip run={run} now={now} />
          <p role='status'>{run && said(run)}</p>
          {watched.error && going && <p role='alert' className={styles.refused}>We can’t reach the server, so this may have moved on.</p>}
          {run && !going && <div className={styles.buttons}>
            <ButtonLink href='/admin/data'>Done</ButtonLink>
            {run.state !== 'finished' && run.record_url && <Out href={run.record_url}>Open on GitHub</Out>}
          </div>}
        </div>
      </Box>
    </div>
    {run && run.state !== 'asked' && run.state !== 'not_started' && <SourceBySource run={run} />}
    <Dialog open={sure} title='Run the whole load now?' onClose={() => setSure(false)} actions={<>
      <Button kind='main' onClick={() => { setSure(false); ask({ kind: 'load' }); }}>Run it</Button>
      <Button onClick={() => setSure(false)}>Cancel</Button>
    </>}>
      <p>It reads {many ? sources(many.on) : 'every source that is switched on'} with the same checks as every night, and saves the new figures. {BUDGET_WAITS}
        {' '}{place.usual_minutes ? `It usually takes ${usually(place.usual_minutes)}.` : 'It takes about an hour.'}</p>
    </Dialog>
  </>;
}
