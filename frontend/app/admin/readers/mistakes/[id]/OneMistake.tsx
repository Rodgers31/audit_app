'use client';

import { useId, useState, type ReactNode } from 'react';
import { AdminPage, Dialog, DoneMessage, Facts, LoadingShape, NoServer, NoticeBar } from '@/components/admin/kit';
import ForThisAdmin from '@/components/admin/people/ForThisAdmin';
import { Box, Button, ButtonLink, LinkButton, Picker, TextLink } from '@/components/kit';
import { clock, day, SAID_BY, useMistake, useMistakeStep, useOpenEmail, VERDICTS, whyNot, type Mistake, type Verdict, type Work } from '@/lib/admin/mistakes';
import styles from '../../readers.module.css';

const CHOICES: readonly [Verdict, string][] = [['they_right', 'They’re right'], ['we_right', 'We’re right'], ['no_figure', 'Not about a figure']];

/** What the server answers when it can't go out as it is. */
const WHY: Record<string, string> = {
  changed: 'The other admin changed this report. Reload the page to see it.',
  private_words: 'What readers will see holds the sender’s own words, email or link. Say it in your own words.',
  nothing_for_readers: 'Write what readers will see first.',
  whose_reply: 'Write whose reply it is, as it will be printed.',
  switched_off: '“Report a mistake” is switched off, so nothing can go out.',
  email_not_set_up: 'The server has no email settings, so no answer can go out.',
  no_email: 'They left no email, so there is nobody to answer.',
};

type At = '/admin/readers/mistakes/[id]';

export default function OneMistake({ id, at }: { id: string; at: At }) {
  return <ForThisAdmin><Load id={id} at={at} /></ForThisAdmin>;
}

function Load({ id, at }: { id: string; at: At }) {
  const { data, isError, error, isFetching, refetch } = useMistake(id);
  if (data) return <Report at={at} one={data} reload={async () => (await refetch()).data} />;
  const gone = (error as { response?: { status?: number } } | null)?.response?.status === 404;
  if (isError && gone) return (
    <AdminPage at={at} title='Not here any more'>
      <Box caption='This report'><p>There is no report at this address. It may have been deleted on time.</p><div><ButtonLink href='/admin/readers'>See all reports</ButtonLink></div></Box>
    </AdminPage>
  );
  return (
    <AdminPage at={at} title={isError ? 'One report' : null}>
      {isError ? <NoServer title='What they said' unknown='what this report says' onRetry={() => void refetch()} retrying={isFetching} />
        : <div className={styles.two}><Box title='What they said'><LoadingShape lines={5} /></Box><Box title='Who is right?'><LoadingShape lines={3} /></Box></div>}
    </AdminPage>
  );
}

const line = (one: Mistake) => `${SAID_BY[one.sender]}, ${day(one.received_at)}`;

function Report({ at, one, reload }: { at: At; one: Mistake; reload: () => Promise<Mistake | undefined> }) {
  const step = useMistakeStep(one.id);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <AdminPage at={at} title={one.title} line={line(one)}>
      {message && <DoneMessage>{message}</DoneMessage>}
      {one.done ? <Finished one={one} /> : <Working one={one} step={step} reload={reload} say={setMessage} />}
    </AdminPage>
  );
}

/* ── What they said ── */

function WhatTheySaid({ one }: { one: Mistake }) {
  const open = useOpenEmail(one.id);
  const [email, setEmail] = useState<string | null>(null);
  const reply = one.sender !== 'reader';
  return (
    <Box title='What they said'>
      <Facts items={[
        { label: 'Page', value: one.title },
        { label: 'Sent', value: `${day(one.received_at)}, ${clock(one.received_at)}` },
        { label: 'From', value: one.message === null ? 'Deleted' : reply ? `${SAID_BY[one.sender]}, who left ${one.left_email ? 'an' : 'no'} email` : `A reader who left ${one.left_email ? 'an' : 'no'} email` },
        ...(one.organisation ? [{ label: 'Office, as they wrote it', value: one.organisation }] : []),
        ...(one.left_email ? [{ label: 'Email', value: email ? <span className={styles.wrap}>{email}</span>
          : <LinkButton disabled={open.isPending} onClick={() => open.mutate(undefined, { onSuccess: setEmail })}>Show it</LinkButton> }] : []),
      ]} />
      {open.isError && <p role='alert' className={styles.wrong}>It couldn’t be opened. Try again.</p>}
      {one.message === null ? <p className={styles.quiet}>Their words were deleted after {one.setup.kept_days} days.</p> : <blockquote className={styles.quote}>“{one.message}”</blockquote>}
      {one.link && <TheirLink address={one.link} />}
      {reply && !one.done && <p className={styles.quiet}>Anyone can write the name of an office. Make sure it’s really them before you publish it as their reply.</p>}
    </Box>
  );
}

/** Shown as text. It never opens by itself: we don’t know where it goes. */
function TheirLink({ address }: { address: string }) {
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <div>
      <LinkButton aria-expanded={shown} onClick={() => setShown(!shown)}>The link they sent</LinkButton>
      {shown && <div className={styles.link}>
        <code>{address}</code>
        <p className={styles.quiet}>We haven’t checked where it goes. <LinkButton onClick={() => navigator.clipboard.writeText(address).then(() => setCopied(true), () => setCopied(false))}>Copy it</LinkButton>{' '}
          <span role='status'>{copied ? 'Copied' : copied === false && 'It couldn’t be copied. Select it instead.'}</span></p>
      </div>}
    </div>
  );
}

/* ── Who is right, and what goes out ── */

const same = (a: string, b: string) => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase();
const given = (words: string) => words.trim() || null;

function Working({ one, step, reload, say }: {
  one: Mistake; step: ReturnType<typeof useMistakeStep>; reload: () => Promise<Mistake | undefined>; say: (message: string | null) => void;
}) {
  const figures = one.on_the_site;
  const [revision, setRevision] = useState(one.revision);
  const fill = (work: Work) => ({
    verdict: work.verdict, figure: work.figure ?? (figures?.length === 1 ? figures[0].name : ''), report_says: work.report_says ?? '',
    public_summary: work.public_summary ?? '', named_body: work.named_body ?? '', answer: work.answer ?? '',
  });
  const [mine, setMine] = useState(() => fill(one.work));
  const [asking, setAsking] = useState(false);
  const [theirs, setTheirs] = useState<Mistake | null>(null);
  const [both, setBoth] = useState(false);
  const write = (name: Exclude<keyof Work, 'verdict'>) => (value: string) => { say(null); setMine(now => ({ ...now, [name]: value })); };

  const reply = one.sender !== 'reader';
  const { verdict } = mine;
  const publishes = verdict === 'they_right' || (reply && verdict !== null);
  const work: Work = {
    verdict, figure: given(mine.figure), report_says: given(mine.report_says),
    public_summary: publishes ? given(mine.public_summary) : null, named_body: publishes && reply && given(mine.public_summary) ? given(mine.named_body) : null,
    answer: one.left_email ? given(mine.answer) : null,
  };
  const figure = figures?.find(shown => shown.name === mine.figure);
  const differs = !!figure && !!work.report_says && !same(figure.says, work.report_says);

  const take = async (which: 'save' | 'finish') => {
    say(null);
    // Nothing typed is dropped when it is only kept for later, also not in a box that is closed now.
    const body: Work = which === 'finish' ? work : {
      ...work, public_summary: given(mine.public_summary), named_body: given(mine.named_body), answer: one.left_email ? given(mine.answer) : null };
    try {
      const saved = await step.mutateAsync({ step: which, revision, work: body });
      setRevision(saved.revision);
      setAsking(false);
      say(which === 'save' ? 'Saved. Readers don’t see it.' : saidAfter(saved));
      window.scrollTo({ top: 0 });
    } catch (error) {
      if (whyNot(error) !== 'changed') return;
      setAsking(false);
      const latest = await reload();
      if (latest) { setTheirs(latest); setBoth(false); }
    }
  };
  const why = step.error && whyNot(step.error);
  const problem = step.isError && !theirs && (WHY[why ?? ''] ?? 'We can’t tell if that went through. Reload the page to see.');

  const off = !one.setup.server;
  const noMail = one.left_email && !one.setup.email;
  const puts = verdict === 'they_right' || !!work.public_summary;
  const button = puts ? work.answer ? 'Publish and send' : 'Publish' : work.answer ? 'Send the answer' : 'Close it';
  const missing = verdict === 'they_right' && !work.public_summary ? 'Write what readers will see first.'
    : publishes && reply && work.public_summary && !work.named_body ? 'Write whose reply it is first.' : null;
  const stopped = off && (puts || work.answer) ? WHY.switched_off : missing;

  return <>
    {off && <NoticeBar lead='“Report a mistake” is switched off.' action={<ButtonLink href='/admin/readers'>See what it needs</ButtonLink>}>You can save your work, but nothing can be published or sent.</NoticeBar>}
    {theirs && <Box title='Someone changed this report'>
      <div role='alert' className={styles.stack}>
        <p>The other admin saved it at {clock(theirs.done?.at ?? theirs.saved_at ?? theirs.received_at)}, after you opened it. Yours is not lost.</p>
        {both && <Facts items={theirWords(theirs)} />}
        <div className={styles.buttons}>
          {!both && <Button kind='main' onClick={() => { setBoth(true); setRevision(theirs.revision); }}>See both</Button>}
          <Button onClick={() => { setMine(fill(theirs.work)); setRevision(theirs.revision); setTheirs(null); step.reset(); }}>Use theirs</Button>
          {both && <Button onClick={() => { setTheirs(null); step.reset(); }}>Keep mine</Button>}
        </div>
      </div>
    </Box>}
    <div className={styles.two}>
      <WhatTheySaid one={one} />
      <Box title='Who is right?'>
        {!!figures && figures.length > 1 && <Picker label='Which figure' wide value={mine.figure} onChange={write('figure')}
          options={[{ value: '', label: 'Pick the figure they mean' }, ...figures.map(shown => ({ value: shown.name, label: shown.name }))]} />}
        <div className={styles.compare}>
          <div>
            <span>On the site</span>
            {figure ? <b>{figure.says}</b> : <p>{figures === null ? 'We can’t tell right now.' : figures.length ? 'Pick a figure above.' : 'Open the page and look.'}</p>}
            <TextLink href={one.page} newTab>Open the page</TextLink>
          </div>
          <div>
            <label>In the report
              <input value={mine.report_says} maxLength={200} placeholder='What it says' autoComplete='off' data-differs={differs || undefined} onChange={event => write('report_says')(event.target.value)} />
            </label>
            {figure?.report_url && <TextLink href={figure.report_url} newTab>Open the report</TextLink>}
          </div>
        </div>
        <div role='group' aria-label='Who is right?' className={styles.choices}>
          {CHOICES.map(([value, words]) => <Button key={value} kind={verdict === value ? 'main' : 'other'} aria-pressed={verdict === value}
            onClick={() => { say(null); setMine(now => ({ ...now, verdict: value })); }}>{words}</Button>)}
        </div>
        {verdict === 'they_right' && <p>This doesn’t change the figure on the site. Put it right first, under <TextLink href='/admin/data/needs-a-look'>Needs a look</TextLink> or with a new load of <TextLink href='/admin/data'>its source</TextLink>.</p>}
      </Box>
    </div>
    <Box title='Tell readers' line={verdict === null || verdict === 'they_right' ? 'Opens once you say they’re right.' : undefined}>
      {verdict ? <div className={styles.form}>
        {publishes && <>
          <Words label='What readers will see' note='On the Corrections page' rows={3} value={mine.public_summary} onChange={write('public_summary')}
            hint={reply && verdict !== 'they_right' ? 'Leave it empty to publish nothing.' : undefined} />
          {reply && <Words label='Whose reply it is' note='Printed as “Reply from …”' rows={1} limit={200} value={mine.named_body} onChange={write('named_body')} />}
        </>}
        {!publishes && <p>Nothing goes on the site.</p>}
        {one.left_email && !noMail && <Words label='Your answer to them' note='By email' rows={1} value={mine.answer} onChange={write('answer')} />}
        {noMail && <p>The server has no email settings, so no answer can go out yet.</p>}
        {!one.left_email && <p>They left no email, so there is nobody to answer.</p>}
        {problem && !asking && <p role='alert' className={styles.wrong}>{problem}</p>}
        <div className={styles.buttons}>
          <Button kind='main' disabled={!!stopped || step.isPending || !!theirs} onClick={() => { step.reset(); setAsking(true); }}>{button}</Button>
          <Button disabled={step.isPending || !!theirs} onClick={() => void take('save')}>Save for later</Button>
          {stopped && <span className={styles.quiet}>{stopped}</span>}
        </div>
      </div> : <p className={styles.quiet}>Say who is right first.</p>}
    </Box>
    <Dialog open={asking} title={`${button}?`} onClose={() => { if (!step.isPending) setAsking(false); }}
      actions={<><Button kind='main' disabled={step.isPending} onClick={() => void take('finish')}>{step.isPending ? 'One moment…' : button}</Button>
        <Button disabled={step.isPending} onClick={() => setAsking(false)}>Not yet</Button></>}>
      <div className={styles.check}>
        {differs && verdict === 'they_right' && work.public_summary && <p className={styles.warning}>The site still says {figure.says}. Put it right first, or readers will read one thing here and another there.</p>}
        {work.public_summary && <Printed label='On the Corrections page' title={reply ? `Reply from ${work.named_body}` : 'Correction'}>{work.public_summary}</Printed>}
        {work.answer && <Printed label='By email, to the address they left' title={one.email.subject}>{`${one.email.before}\n\n${work.answer}\n\n${one.email.after}`}</Printed>}
        {one.left_email && !work.answer && <p>They asked for an answer, and you haven’t written one.</p>}
        {puts || work.answer ? <p>It can’t be undone.</p> : <p>Nothing is published and nobody is written to. It moves to Done. It can’t be opened again.</p>}
        {problem && <p role='alert' className={styles.wrong}>{problem}</p>}
      </div>
    </Dialog>
  </>;
}

const theirWords = (one: Mistake) => [
  { label: 'Who is right', value: one.work.verdict ? VERDICTS[one.work.verdict] : 'Not said yet' },
  { label: 'In the report', value: one.work.report_says ?? 'Empty' },
  { label: 'What readers will see', value: one.work.public_summary ?? 'Empty' },
  { label: 'Your answer to them', value: one.work.answer ?? 'Empty' },
];

const saidAfter = ({ done }: Mistake) => [
  done?.published ? 'Done. It’s on the Corrections page.' : 'Done.',
  done?.answer === 'sent' ? 'The answer is sent.' : done?.answer === 'unconfirmed' ? 'We can’t tell if the answer arrived. It won’t be sent again.' : '',
].filter(Boolean).join(' ');

function Words({ label, note, hint, value, onChange, rows, limit = 3000 }: {
  label: string; note: string; hint?: string; value: string; onChange: (value: string) => void; rows: number; limit?: number;
}) {
  const id = useId();
  return (
    <div className={styles.words}>
      <div><label htmlFor={id}>{label}</label><span id={`${id}-note`}>{note}</span></div>
      <textarea id={id} rows={rows} maxLength={limit} value={value} aria-describedby={`${id}-note${hint ? ` ${id}-hint` : ''}`} onChange={event => onChange(event.target.value)} />
      {hint && <p id={`${id}-hint`} className={styles.quiet}>{hint}</p>}
    </div>
  );
}

/** Exactly what goes out, to read before it does. */
function Printed({ label, title, children }: { label: string; title: string; children: ReactNode }) {
  return <section className={styles.printed}><h3>{label}</h3><div><b>{title}</b><p>{children}</p></div></section>;
}

/* ── Done ── */

function Finished({ one }: { one: Mistake }) {
  const { work, done } = one;
  if (!done || one.state === 'new') return null;
  const answer = { none: null, sent: 'Sent', unconfirmed: 'We can’t tell if it arrived. It won’t be sent again' }[done.answer];
  return (
    <div className={styles.two}>
      <WhatTheySaid one={one} />
      <Box title={VERDICTS[one.state]} foot={done.published ? <ButtonLink href='/corrections'>See the Corrections page</ButtonLink> : undefined}>
        <Facts items={[
          { label: 'Done', value: `${day(done.at)}, ${clock(done.at)}` },
          ...(done.site_says ? [{ label: 'On the site, that day', value: done.site_says }] : []),
          ...(work.report_says ? [{ label: 'In the report', value: work.report_says }] : []),
          { label: 'On the Corrections page', value: done.published ? 'Yes' : 'No' },
          ...(answer ? [{ label: 'The answer by email', value: answer }] : []),
        ]} />
        {work.public_summary && <Printed label='What readers see' title={work.named_body ? `Reply from ${work.named_body}` : 'Correction'}>{work.public_summary}</Printed>}
        {work.answer && <Printed label='What you answered' title={one.email.subject}>{work.answer}</Printed>}
      </Box>
    </div>
  );
}
