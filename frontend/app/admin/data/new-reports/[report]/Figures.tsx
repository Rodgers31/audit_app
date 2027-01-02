import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Box, Button, Field, LinkButton, SourceLine } from '@/components/kit';
import { ReportMark, NO_ANSWER, Wrong } from '../parts';
import { ChangedMeanwhile, jumpName, jumpSaid, longAmount, lookFirstLine, noteSeen, publishedOn, useChangeReport, type Ask, type Jump, type OneReport, type ToConfirm } from '@/lib/admin/newReports';
import { whyRefused } from '@/lib/admin/runs';
import { Out } from '../../parts';
import styles from '../reports.module.css';

/* What the owner can change on a report: a note beside a figure, and their word on a figure we couldn't check. */

const MOST = 300, NEARLY = 50, SHORT = 3;

function useChange(report: OneReport, onChanged: () => void) {
  const change = useChangeReport(report), sending = useRef(false);
  const save = (ask: Ask, onSaved?: () => void) => {
    if (sending.current) return;
    sending.current = true;
    change.mutate(ask, { onSuccess: onSaved, onError: error => { if (error instanceof ChangedMeanwhile) { onSaved?.(); onChanged(); } }, onSettled: () => { sending.current = false; } });
  };
  const error = change.error && !(change.error instanceof ChangedMeanwhile) ? change.error : null;
  return { save, saving: change.isPending, asked: change.variables, forget: change.reset, refused: error && (whyRefused(error) ?? `${NO_ANSWER} if it was saved.`) };
}

function NoteForm({ jump, report, onChanged, onClose }: { jump: Jump; report: OneReport; onChanged: () => void; onClose: () => void }) {
  const [words, setWords] = useState(jump.note?.words ?? '');
  const [page, setPage] = useState(String(jump.note?.page ?? jump.page ?? ''));
  const { save, saving, refused } = useChange(report, onChanged);
  const box = useRef<HTMLTextAreaElement>(null), id = useId(), left = MOST - words.length;
  useEffect(() => { box.current?.focus(); }, []);
  const number = /^\s*\d{1,4}\s*$/.test(page) && Number(page) > 0 ? Number(page) : null, empty = !words.trim();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (empty && !jump.note) return onClose();
    save({ do: 'note', county: jump.county, office: jump.office, what: jump.what, words: words.trim(), page: empty ? null : number }, onClose);
  };
  return (
    <form className={`${styles.note} ${styles.form}`} onSubmit={submit}>
      <div>
        <label htmlFor={id}>Your note</label>
        <p id={`${id}-hint`} className={styles.small}>Readers see it {noteSeen(jump)}. Keep to what the report says.</p>
        <textarea ref={box} id={id} rows={2} maxLength={MOST} aria-describedby={`${id}-hint`} value={words} onChange={event => setWords(event.target.value)} />
        <p role='status' className={styles.small}>{left < NEARLY && `${left} ${left === 1 ? 'letter' : 'letters'} left`}</p>
      </div>
      <div className={styles.pageField}>
        <Field label='Page of the report' inputMode='numeric' autoComplete='off' required={!empty} pattern='\s*[1-9][0-9]{0,3}\s*' title='The number of a page' value={page} onChange={event => setPage(event.target.value)} />
      </div>
      <div className={styles.buttons}>
        <Button kind='main' type='submit' disabled={saving}>{saving ? 'Saving it' : 'Save the note'}</Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
      <Wrong>{refused}</Wrong>
    </form>
  );
}

function OneJump({ jump, report, onChanged }: { jump: Jump; report: OneReport; onChanged: () => void }) {
  const [writing, setWriting] = useState(false), row = useRef<HTMLLIElement>(null), wrote = useRef(false), noted = !!jump.note;
  const [old, now] = jumpSaid(jump), name = jumpName(jump);
  // The keyboard goes back to this figure's own button: "Add a note", or "Change" once there is one.
  useEffect(() => { if (writing) wrote.current = true; else if (wrote.current) row.current?.querySelector('button')?.focus(); }, [writing, noted]);
  const about = <span className='sr-only'>, {name}</span>;
  return (
    <li ref={row}>
      <div className={styles.item}>
        <div><b className={styles.name}>{name}</b>{old} <span aria-hidden='true'>→</span><span className='sr-only'>to</span> <b>{now}</b></div>
        <div className={styles.buttons}>
          {jump.link && jump.page !== null && <Out href={jump.link}>Open page {jump.page}</Out>}
          {!writing && !jump.note && <Button onClick={() => setWriting(true)}>Add a note{about}</Button>}
        </div>
      </div>
      {writing ? <NoteForm jump={jump} report={report} onChanged={onChanged} onClose={() => setWriting(false)} /> : jump.note && (
        <div className={styles.note}>
          <p className={styles.small}>Your note, shown {jump.county ? 'beside the figure' : 'under the office'}</p>
          <p>{jump.note.words}</p>
          <div className={`${styles.noteFoot} ${styles.pressInside}`}><SourceLine publisher='Report' page={jump.note.page} href={jump.note.link} /><LinkButton className={styles.press} onClick={() => setWriting(true)}>Change<span className='sr-only'> the note, {name}</span></LinkButton></div>
        </div>
      )}
    </li>
  );
}

export function LookFirst({ report, onChanged }: { report: OneReport; onChanged: () => void }) {
  const [all, setAll] = useState(false), id = useId();
  const rows = report.look_first, more = rows.length - SHORT;
  return (
    <Box title='Look at these first' line={lookFirstLine(report)}>
      <ul id={id} className={styles.items}>{(all ? rows : rows.slice(0, SHORT)).map(jump => <OneJump key={`${jump.county ?? jump.office} ${jump.what}`} jump={jump} report={report} onChanged={onChanged} />)}</ul>
      {more > 0 && <LinkButton className={`${styles.press} ${styles.more}`} aria-expanded={all} aria-controls={id} onClick={() => setAll(!all)}>{all ? `Hide the other ${more}` : `See the other ${more}`}</LinkButton>}
    </Box>
  );
}

const SIDES: Record<string, string> = { ministries: 'ministries', state_companies: 'state companies' };
function confirmSaid({ what, amounts, as_of }: ToConfirm): { title: string; line: string } {
  if (what === 'budget_stages') return { title: 'How the budget changed during the year', line: amounts.map(({ amount }, i) => longAmount(amount, i === 0)).join(', then ') };
  const total = amounts.find(one => one.name === 'total'), parts = amounts.filter(one => one.name !== 'total').map(one => `${SIDES[one.name] ?? one.name} ${longAmount(one.amount, false)}`);
  return { title: `Unpaid bills${as_of ? ` on ${publishedOn(as_of)}` : ''}`, line: [total && longAmount(total.amount), parts.join(', ')].filter(Boolean).join(': ') };
}

function OneToCheck({ one, report, onChanged }: { one: ToConfirm; report: OneReport; onChanged: () => void }) {
  const { save, saving, asked, refused } = useChange(report, onChanged), said = confirmSaid(one), first = useRef<HTMLButtonElement>(null), pressed = useRef(false);
  // The button that was pressed is gone, so the keyboard goes to the one in its place.
  useEffect(() => { if (pressed.current) first.current?.focus(); }, [one.answer]);
  const answer = (given: ToConfirm['answer']) => { pressed.current = true; save({ do: 'confirm', what: one.what, answer: given }); };
  const waits = (given: ToConfirm['answer']) => saving && asked?.do === 'confirm' && asked.answer === given, about = <span className='sr-only'>, {said.title}</span>;
  // A quote that is only the number says nothing the line above doesn't.
  const quotes = one.quotes.filter(quote => /[a-z]/i.test(quote));
  return (
    <li>
      <div className={styles.item}>
        <div>
          <b className={styles.name}>{said.title}</b>{said.line}
          <blockquote className={`${styles.quote} ${styles.pressInside}`}>{quotes.map(quote => <q key={quote}>{quote}</q>)}{one.page !== null && <SourceLine publisher={`Page ${one.page}`} href={one.link} />}</blockquote>
          <Wrong>{refused}</Wrong>
        </div>
        {one.answer ? (
          <div className={styles.answered}>
            <ReportMark mark={one.answer === 'right' ? 'done' : 'not_started'} />{one.answer === 'right' ? 'You said it’s right' : 'You left it out'}
            <LinkButton className={styles.press} disabled={saving} onClick={() => answer(null)}>{saving ? 'Saving it' : 'Change'}{about}</LinkButton>
          </div>
        ) : (
          <div className={styles.buttons}>
            <Button ref={first} disabled={saving} onClick={() => answer('right')}>{waits('right') ? 'Saving it' : 'It’s right'}{about}</Button>
            <Button disabled={saving} onClick={() => answer('left_out')}>{waits('left_out') ? 'Saving it' : 'Leave it out'}{about}</Button>
          </div>
        )}
      </div>
    </li>
  );
}

const NUMBERS = ['', 'One thing', 'Two things', 'Three things'];
/** What a national report says in one place only. */
export function ToCheck({ report, onChanged }: { report: OneReport; onChanged: () => void }) {
  const { to_confirm: rows } = report, one = rows.length === 1;
  return (
    <Box title={`${NUMBERS[rows.length] ?? `${rows.length} things`} to check`} line={`The report gives ${one ? 'this' : 'these'} in one place only, so we can’t check ${one ? 'it' : 'them'} against a total. Readers see ${one ? 'it' : 'each one'} only if you say it’s right.`}>
      <ul className={styles.items}>{rows.map(row => <OneToCheck key={row.what} one={row} report={report} onChanged={onChanged} />)}</ul>
    </Box>
  );
}
