import { useEffect, useId, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DangerButton, Dialog, DoneMessage, Row, Rows, StateMark, type Mark } from '@/components/admin/kit';
import { Box, Button, ButtonLink, TextLink } from '@/components/kit';
import { partSaid, useThrowAway, type AddedFile, type Part } from '@/lib/admin/reports';
import { goesOn, useRun, useRunPlace, whyRefused, type Run } from '@/lib/admin/runs';
import { sourceLabel } from '@/lib/admin/sourceLabels';
import { Changes } from '../run/[source]/Changes';
import { figures, number, pagesSaid, useAsk, useNow } from '../run/[source]/shared';
import styles from './add.module.css';

const TITLE = 'We check it before it goes on the site';
interface Line { mark: Mark; /** Read out, because the mark is only a shape */ word: string; title: string; note: string; button?: ReactNode }

const Lines = ({ lines }: { lines: Line[] }) => (
  <Rows>{lines.map(line => <Row key={line.title} start={<StateMark mark={line.mark} size={18} label={line.word} />} title={line.title} note={line.note}>{line.button}</Row>)}</Rows>
);

/** What it looks like, before there is anything to show. It has no buttons, because they would do nothing. */
export function Example({ gone }: { gone: boolean }) {
  return (
    <Box title={TITLE} line='An example of what you would see after adding a file.'>
      {gone && <div className={styles.gone}><DoneMessage>It is thrown away. Nothing on the site moved.</DoneMessage></div>}
      <Lines lines={[
        { mark: 'done', word: 'Right', title: 'It is the Controller of Budget’s report', note: 'The cover names them and the year, 2025/26' },
        { mark: 'done', word: 'Right', title: 'The tables add up', note: 'Every county’s lines match its printed total' },
        { mark: 'late', word: 'Look', title: '421 figures read, 3 changed', note: 'See each one beside the old figure' },
      ]} />
    </Box>
  );
}

/** Only what was really added up. The county reports don't always match their own totals, so that is said and not hidden. */
function tables(kind: AddedFile['kind'], found: { checked: number; match: number } | null): Line {
  if (!found?.checked) return { mark: 'not_started', word: 'Not checked', title: 'We couldn’t add up the tables', note: 'We didn’t find a printed total to hold them against' };
  const { checked, match } = found;
  if (match < checked) return { mark: 'late', word: 'Look', title: 'Some tables don’t add up', note: `In ${match} of ${checked} ${kind === 'county' ? 'counties' : 'tables'} the lines match the printed total. We can’t tell if the others were printed that way` };
  return { mark: 'done', word: 'Right', title: 'The tables add up', note: kind === 'county' ? `The lines match the printed total in every county we could check, ${number(checked)} of them`
    : checked === 1 ? 'The lines of the one table we found match its printed total' : 'The lines of both tables match their printed totals' };
}

/** What a check found, each in one line. */
function found({ result }: Run, kind: AddedFile['kind'], see: ReactNode): Line[] {
  const { handed_in: cover, read, would_change: changed, refused, cant_tell } = result!;
  return [
    ...(cover ? [{ mark: 'done' as const, word: 'Right', title: 'It is the Controller of Budget’s report', note: `The cover names them and the year, ${cover.year}${cover.part ? `, for ${partSaid(cover.part as Part)}` : ''}` }, tables(kind, cover.tables)] : []),
    ...(refused ? [{ mark: 'failed' as const, word: 'Refused', title: 'We refused part of it', note: 'The rest can still go on the site' }] : []),
    changed === null ? { mark: 'not_started', word: 'Not known', title: 'We can’t tell what would change', note: cant_tell! }
      : changed === 0 ? { mark: 'done', word: 'Right', title: `${figures(read ?? 0)} read, none changed`, note: 'There is nothing to put on the site' }
        : { mark: 'late', word: 'Look', title: `${figures(read ?? 0)} read, ${number(changed)} changed`, note: 'See each one beside the old figure', button: see },
  ];
}

/** What is wrong with the report itself. Checking it again won't help. */
const ITS_OWN_FAULT = ['wrong_report', 'older_report', 'tables_differ', 'file_broken', 'file_not_understood'];

function ended(run: Run): Line {
  const text = run.reason?.text ?? 'We can’t tell right now why.';
  if (run.kind === 'try' || run.state === 'not_started') return { mark: 'failed', word: 'No', title: ITS_OWN_FAULT.includes(run.reason?.code ?? '') ? 'We didn’t take it' : run.kind === 'try' ? 'We couldn’t check it' : 'It didn’t start', note: `${text} Nothing on the site moved.` };
  return { mark: 'failed', word: 'No', title: 'It didn’t go on the site', note: text };
}

/** One report that was added: its check, what would change, and the two ways on. */
export function Checked({ file, begin, onGone }: { file: AddedFile; begin: boolean; onGone: () => void }) {
  const queries = useQueryClient(), now = useNow(), why = useId(), changesId = useId();
  // One source at a time. The file stays for the next one that takes it.
  const next = file.uses.find(use => use.ready && !use.loaded)?.source;
  const [source, setSource] = useState(file.run?.source ?? next ?? file.uses[0].source);
  const [id, setId] = useState(file.run?.id ?? null);
  const [seeing, setSeeing] = useState(false);
  const [sure, setSure] = useState<'put' | 'away' | null>(null);
  const { data: place } = useRunPlace(source);
  const { data: run, error: unread } = useRun(id);
  const { ask, asking, refused } = useAsk(source, asked => { setId(asked.id); setSeeing(false); });
  const away = useThrowAway();
  const check = () => ask({ kind: 'try', file: file.sha256 });
  // It was just added here, so it is checked without another button.
  useEffect(() => { if (begin && id === null) check(); /* once, for this file */ }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const over = run?.over;
  useEffect(() => { if (over) void queries.invalidateQueries({ queryKey: ['admin', 'reports'] }); }, [over, queries]);

  const going = asking || id !== null && !run || !!run && goesOn(run);
  const loaded = run?.kind !== 'try' && run?.state === 'finished';
  const changes = run?.state === 'finished' ? run.result!.would_change : null;
  const fresh = run?.kind === 'try' && run.load_until !== null && Date.parse(run.load_until) > now;
  const hopeless = ITS_OWN_FAULT.includes(run?.reason?.code ?? '');
  const inTheWay = place && !place.can_run ? 'Nothing can be started from here yet. The server has no key for GitHub.' : place?.why_not?.text;
  const old = run?.kind === 'try' && !!changes && !fresh;
  const kept = file.uses.some(use => use.loaded);
  const name = `${file.kind === 'county' ? 'County' : 'National'} report, ${file.year}, ${partSaid(file.part)}. For ${sourceLabel(source)}.`;
  const see = !!run?.result?.changes.length && <Button aria-expanded={seeing} aria-controls={changesId} onClick={() => setSeeing(!seeing)}>{seeing ? 'Hide them' : `See the ${number(changes)}`}</Button>;

  return <>
    <Box title={TITLE} line={name}>
      <div className={styles.checked}>
        <p role='status'>{asking ? 'Asking GitHub to read it.' : run?.state === 'asked' ? 'GitHub has our request. It hasn’t started yet.'
          : run?.state === 'started' ? `GitHub is ${run.kind === 'try' ? 'reading it' : 'putting it on the site'} now. You can close this page. It goes on, and you find it here again.` : id && !run && !unread ? 'Looking for its check.' : ''}</p>
        {unread && going && <p role='alert' className={styles.wrong}>We can’t reach the server, so this may have moved on.</p>}
        {run?.state === 'finished' && <Lines lines={loaded
          ? [{ mark: 'done', word: 'Done', title: 'It is on the site', note: `${figures(changes ?? 0)} changed. ${pagesSaid(run, 'them')}`, button: see }] : found(run, file.kind, see)} />}
        {(run?.state === 'failed' || run?.state === 'not_started') && <Lines lines={[ended(run)]} />}
        {!going && (loaded ? (
          <div className={styles.buttons}>
            {next && next !== source && <Button kind='main' onClick={() => { setSource(next); setId(null); }}>Go on with {sourceLabel(next)}</Button>}
            <ButtonLink href={`/admin/data/sources/${source}`}>See the source</ButtonLink>
            <TextLink href={`/admin/data/run/${source}`}>Put the old figures back</TextLink>
          </div>
        ) : (
          <div className={styles.buttons}>
            {fresh ? <Button kind='main' disabled={!!inTheWay} aria-describedby={inTheWay ? why : undefined} onClick={() => setSure('put')}>Put it on the site</Button>
              : !hopeless && changes !== 0 && <Button kind='main' disabled={!!inTheWay} aria-describedby={inTheWay || old ? why : undefined} onClick={check}>{run ? 'Check it again' : 'Check it'}</Button>}
            {!kept && <Button disabled={away.isPending} onClick={() => setSure('away')}>{away.isPending ? 'Deleting it' : 'Throw it away'}</Button>}
            {(inTheWay && (fresh || !hopeless) || old) && <span id={why} className={styles.why}>{inTheWay ?? 'We checked it more than an hour ago, and the site may have moved since.'}</span>}
          </div>
        ))}
        {refused && <p role='alert' className={styles.wrong}>{refused}</p>}
        {away.error && <p role='alert' className={styles.wrong}>{whyRefused(away.error) ?? 'We can’t reach the server, so we don’t know if it was deleted.'}</p>}
      </div>
    </Box>
    <div id={changesId}>{seeing && run?.result && <Changes key={run.id} run={run} />}</div>
    <Dialog open={sure === 'put' && fresh} title='Put it on the site?' onClose={() => setSure(null)} actions={<>
      <Button kind='main' onClick={() => { setSure(null); ask({ kind: 'load', of: run!.id, file: file.sha256 }); }}>Put it on the site</Button>
      <Button onClick={() => setSure(null)}>Cancel</Button>
    </>}>
      <p>{figures(changes ?? 0)} on the site will change.{(!place?.nightly?.on || place.nightly.can_switch) && ' You can put the old ones back.'}</p>
    </Dialog>
    <Dialog open={sure === 'away'} title='Throw this report away?' onClose={() => setSure(null)} actions={<>
      <DangerButton onClick={() => { setSure(null); away.mutate(file.id, { onSuccess: onGone }); }}>Throw it away</DangerButton>
      <Button onClick={() => setSure(null)}>Keep it</Button>
    </>}>
      <p>We delete our copy of the file. Nothing on the site moves. You can add it again later.</p>
    </Dialog>
  </>;
}
