'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Box, Button, ButtonLink } from '@/components/kit';
import styles from './kit.module.css';

/** One line across the page about something the owner should know, with the way to fix it. */
export function NoticeBar({ lead, children, action }: { /** The first words, in bold */ lead: string; children?: ReactNode; action?: ReactNode }) {
  return <div className={styles.notice}><p><b>{lead}</b> {children}</p>{action}</div>;
}

/* ── States. Each draws the inside of a box, or its own box when it has a `title`. ── */

function Boxed({ title, children }: { title?: string; children: ReactNode }) {
  return title ? <Box title={title}>{children}</Box> : <>{children}</>;
}

/** The shape of what is coming. Takes its final height at once: `lines` and `block` say how much. */
export function LoadingShape({ title, label = 'Loading', lines = 3, block = true }: {
  title?: string; label?: string; lines?: number; block?: boolean;
}) {
  return (
    <Boxed title={title}>
      <div role='status' aria-label={label} className={styles.shape}>
        {Array.from({ length: lines }, (_, i) => <i key={i} style={{ width: `${[70, 92, 84][i % 3]}%` }} />)}
        {block && <i className={styles.shapeBlock} />}
      </div>
    </Boxed>
  );
}

/** Our server gave no answer. `unknown` says what we therefore don't know. */
export function NoServer({ title, unknown, onRetry, retrying = false }: {
  title?: string;
  /** Ends the sentence "We can't reach the server, so we don't know…" */
  unknown: string;
  onRetry: () => void;
  retrying?: boolean;
}) {
  return (
    <Boxed title={title}>
      <div role='alert' className={styles.state}>
        <p>We can’t reach the server, so we don’t know {unknown}. The website itself is checked separately.</p>
        <div className={styles.buttons}>
          <Button kind='main' onClick={onRetry} disabled={retrying}>Try again</Button>
          <ButtonLink href='/admin/health'>Is the site OK?</ButtonLink>
        </div>
      </div>
    </Boxed>
  );
}

/** Nothing here, and that is fine. The heading is "You're done" for a list that is finished. */
export function Empty({ title, heading = 'You’re done', children, action }: {
  title?: string; heading?: string; children?: ReactNode; action?: ReactNode;
}) {
  return (
    <Boxed title={title}>
      <div className={styles.empty}><h3>{heading}</h3>{children && <p>{children}</p>}{action}</div>
    </Boxed>
  );
}

/** For an address whose page comes with a later change. */
export function BeingBuilt() {
  return <Box caption='This page'><Empty heading='This page is being built.' /></Box>;
}

/** Signed in with an account that isn't an admin. */
export function NotAnAdmin({ onSwitch }: { /** Signs out and opens the sign-in box */ onSwitch: () => void }) {
  return (
    <Box title='This page is for admins'>
      <div className={styles.state}>
        <p>You’re signed in, but this account isn’t an admin.</p>
        <div className={styles.buttons}><ButtonLink kind='main' href='/'>Go to the site</ButtonLink><Button onClick={onSwitch}>Use another account</Button></div>
      </div>
    </Box>
  );
}

/** The sign-in ran out while the owner was writing. Only for a page that really keeps the words. */
export function SignedOut({ onSignIn }: { onSignIn: () => void }) {
  return (
    <Box title='You were signed out'>
      <div role='alert' className={styles.state}>
        <p>Your words are saved on this computer. Sign in and carry on where you were.</p>
        <div className={styles.buttons}><Button kind='main' onClick={onSignIn}>Sign in</Button></div>
      </div>
    </Box>
  );
}

/** Two people had the same post open. `time` is when the other one saved, such as "9:42 am". */
export function SomeoneChanged({ time, onSeeBoth, onUseTheirs }: { time: string; onSeeBoth: () => void; onUseTheirs: () => void }) {
  return (
    <Box title='Someone changed this post'>
      <div role='alert' className={styles.state}>
        <p>The other admin saved it at {time}, after you opened it. Yours is not lost.</p>
        <div className={styles.buttons}><Button kind='main' onClick={onSeeBoth}>See both</Button><Button onClick={onUseTheirs}>Use theirs</Button></div>
      </div>
    </Box>
  );
}

/** What just happened, and the way back. Read out when it appears. */
export function DoneMessage({ children, onUndo, undoing = false }: { children: ReactNode; /** Leave out when it can't be undone */ onUndo?: () => void; undoing?: boolean }) {
  return (
    <div role='status' className={styles.done}>
      <span>{children}</span>
      {onUndo && <button type='button' onClick={onUndo} disabled={undoing}>Undo</button>}
    </div>
  );
}

/**
 * Asks before something happens. The browser keeps the keyboard inside it, and
 * Escape is the same as the way out. Put the buttons in `actions`, the way out last.
 */
export function Dialog({ open, title, children, actions, onClose }: {
  open: boolean; title: string; children?: ReactNode; actions: ReactNode; onClose: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const name = useId();
  useEffect(() => {
    const dialog = box.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={box} aria-labelledby={name} className={styles.dialog} onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === box.current) onClose(); }}>
      {open && <div className={styles.dialogIn}><h2 id={name}>{title}</h2><div className={styles.dialogBody}>{children}</div><div className={styles.buttons}>{actions}</div></div>}
    </dialog>
  );
}
