import { useId, useRef, useState, type DragEvent } from 'react';
import { DoneMessage } from '@/components/admin/kit';
import { Box, Button, Field } from '@/components/kit';
import { CantAdd, choose, partSaid, useAddReport, useArrived, type AddedFile, type Chosen, type Reports, type Use } from '@/lib/admin/reports';
import { whyRefused } from '@/lib/admin/runs';
import { sourceLabel } from '@/lib/admin/sourceLabels';
import { useNow, when } from '../run/[source]/shared';
import styles from './add.module.css';

const megabytes = (bytes: number) => bytes < 1024 * 1024 ? 'less than 1 MB' : `${Math.round(bytes / 1024 / 1024)} MB`;
const said = (error: unknown) => error instanceof CantAdd ? error.message : whyRefused(error) ?? 'We can’t reach the server, so we don’t know if it was added.';

/* ── Which sources can take one ── */

const nameOf = ({ source, full_year }: Use) => source !== 'national_budget' ? sourceLabel(source) : full_year === null ? 'the national report' : full_year ? 'the full-year national report' : 'the national report for part of a year';
const joined = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
function Takes({ uses }: { uses: readonly Use[] }) {
  const names = (ready: boolean) => joined(uses.filter(use => use.ready === ready).map(nameOf));
  const yes = names(true), no = names(false);
  return (
    <div className={styles.takes}>
      {yes && <p>You can add a report for {yes}.</p>}
      {no && <p>We can’t take a file yet for {no}.</p>}
    </div>
  );
}

/** One that was on its way when its page was closed. */
function OnItsWay({ file, onAdded }: { file: AddedFile; onAdded: (file: AddedFile) => void }) {
  const look = useArrived(), now = useNow();
  return (
    <div className={styles.onItsWay}>
      <p>You began adding a report {when(file.asked_at, now)}. If all of it was sent, we can go on. If not, choose it again.</p>
      <Button disabled={look.isPending} onClick={() => look.mutate(file.id, { onSuccess: onAdded })}>See if it arrived</Button>
      {look.error && <p role='alert' className={styles.wrong}>{said(look.error)}</p>}
    </div>
  );
}

export function AddOne({ reports, onAdded }: { reports: Reports; onAdded: (file: AddedFile) => void }) {
  const input = useRef<HTMLInputElement>(null), why = useId();
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [address, setAddress] = useState('');
  const [part, setPart] = useState(0);
  const [looking, setLooking] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const [kept, setKept] = useState<AddedFile | null>(null);
  const [over, setOver] = useState(false);
  const add = useAddReport(setPart);
  const off = reports.why_not?.text, busy = looking || add.isPending;

  function put(what: Chosen, at?: string) {
    if (add.isPending) return;
    setPart(0); setWrong(null);
    add.mutate({ ...what, address: at }, {
      onSuccess: file => { setChosen(null); setAddress(''); if (file.wanted) setKept(file); else onAdded(file); },
      onError: error => setWrong(said(error)),
    });
  }
  async function take(files: FileList | null) {
    if (!files?.length || off || busy) return;
    setWrong(null); setKept(null); setChosen(null);
    if (files.length > 1) return setWrong('Add one report at a time.');
    setLooking(true);
    try {
      const found = await choose(files[0], reports.most_bytes);
      // A file we wait for is known by its fingerprint, so there is nothing more to ask.
      if (reports.waiting.some(one => one.wanted === found.sha256)) put(found);
      else setChosen(found);
    } catch (error) { setWrong(said(error)); } finally { setLooking(false); }
  }
  const drop = (event: DragEvent) => { event.preventDefault(); setOver(false); void take(event.dataTransfer.files); };
  const left = add.isPending ? undefined : reports.files.find(file => file.state === 'asked');

  return (
    <Box title='Add one'>
      <div className={styles.add}>
        {add.isPending ? (
          <div className={styles.zone}>
            <b>{part < 1 ? 'Sending it' : 'Looking at what arrived'}</b>
            <span>{part < 1 ? `${Math.floor(part * 100)}% sent. Keep this page open.` : 'We check that it is the file you chose, and all of it.'}</span>
            <progress max={1} value={part} aria-label='How much is sent' />
          </div>
        ) : chosen ? (
          <form className={styles.address} onSubmit={event => { event.preventDefault(); put(chosen, address.trim()); }}>
            <p><b>{chosen.file.name}</b><span>{megabytes(chosen.file.size)}</span></p>
            <Field label='The report’s own address' type='url' required autoComplete='off' value={address} onChange={event => { setAddress(event.target.value); setWrong(null); }} error={wrong ?? undefined}
              hint='On the Controller of Budget’s page, copy the link of the report’s download button. Readers see it as the source.' />
            <div className={styles.buttons}>
              <Button kind='main' type='submit'>Add it</Button>
              <Button onClick={() => { setChosen(null); setWrong(null); }}>Choose another file</Button>
            </div>
          </form>
        ) : (
          <div className={styles.zone} data-over={over || undefined} onDragOver={event => { event.preventDefault(); setOver(!off); }} onDragLeave={() => setOver(false)} onDrop={drop}>
            <b>Drop the PDF here</b>
            <span>or pick it from your computer. Up to {Math.floor(reports.most_bytes / 1024 / 1024)} MB</span>
            <Button disabled={!!off || busy} aria-describedby={off ? why : undefined} onClick={() => input.current?.click()}>{looking ? 'Opening it' : 'Choose a file'}</Button>
          </div>
        )}
        <input ref={input} type='file' accept='application/pdf,.pdf' hidden aria-label='The PDF' onChange={event => { void take(event.target.files); event.target.value = ''; }} />
        {off && <p id={why} className={styles.takes}>{off}</p>}
        {wrong && !chosen && <p role='alert' className={styles.wrong}>{wrong}</p>}
        {kept && <DoneMessage>We have it: the national report for {kept.year}, {partSaid(kept.part)}. It stays private until the fix reads it.</DoneMessage>}
        {left && !chosen && <OnItsWay key={left.id} file={left} onAdded={file => file.wanted ? setKept(file) : onAdded(file)} />}
        {!chosen && !add.isPending && <Takes uses={reports.uses} />}
      </div>
    </Box>
  );
}
