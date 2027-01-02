import { useState, type ReactNode } from 'react';
import { DangerButton, Dialog, StateMark } from '@/components/admin/kit';
import { Button, ButtonLink } from '@/components/kit';
import type { ReportRow } from '@/lib/admin/newReports';
import { useReports, useThrowAway } from '@/lib/admin/reports';
import { whyRefused } from '@/lib/admin/runs';
import styles from './reports.module.css';

const MARK_WORDS = { done: 'Fine', late: 'Look', failed: 'Wrong', not_started: 'Not yet' } as const;
/** In front of a row: what came of it, or a ring while it is being read. */
export const ReportMark = ({ mark, size = 18 }: { mark: ReportRow['mark']; size?: number }) => mark === 'going'
  ? <span role='img' aria-label='Being read' className={styles.going} /> : <StateMark mark={mark} size={size} label={MARK_WORDS[mark]} />;

export const RowButton = ({ button: { label, href, main }, name }: { button: NonNullable<ReportRow['button']>; /** What it is about, read out */ name?: string }) => (
  <ButtonLink kind={main ? 'main' : 'other'} href={href}>{label}{name && <span className='sr-only'>, {name}</span>}</ButtonLink>
);

export const Wrong = ({ children }: { children: ReactNode }) => children ? <p role='alert' className={styles.wrong}>{children}</p> : null;
export const NO_ANSWER = 'We can’t reach the server, so we don’t know';

/** Only for a file the owner added themself, and that was never on the site. The server refuses any other. */
export function ThrowAway({ sha256, read, onGone }: { sha256: string; /** We read it, so there is more to go than the file */ read: boolean; onGone: () => void }) {
  const { data } = useReports();
  const away = useThrowAway();
  const [sure, setSure] = useState(false);
  const file = data?.files.find(one => one.sha256 === sha256 && one.state === 'here');
  if (!file) return null;
  return <>
    <Button disabled={away.isPending} onClick={() => setSure(true)}>{away.isPending ? 'Deleting it' : 'Throw it away'}</Button>
    <Wrong>{away.error && (whyRefused(away.error) ?? `${NO_ANSWER} if it was deleted.`)}</Wrong>
    <Dialog open={sure} title='Throw this report away?' onClose={() => setSure(false)} actions={<>
      <DangerButton onClick={() => { setSure(false); away.mutate(file.id, { onSuccess: onGone }); }}>Throw it away</DangerButton>
      <Button onClick={() => setSure(false)}>Keep it</Button>
    </>}>
      <p>{read ? 'We delete our copy of the file, what we read from it, and your notes on it.' : 'We delete our copy of the file.'} Nothing on the site moves. You can add it again later.</p>
    </Dialog>
  </>;
}
