'use client';

import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { correctionsPageSize, type CorrectionsTransport } from '@/lib/api/corrections';
import AdminPageShell from '@/components/admin/AdminPageShell';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useAdmin } from '@/lib/auth/admin';
import {
  moderateCorrection, readModerationQueue, type ModerationDecision, type PrivateCorrection,
} from '@/lib/api/corrections-moderation';
import { useLang } from '@/lib/i18n/LangProvider';
import { correctionsText, type CorrectionsMessage } from './messages';
import styles from './corrections.module.css';

function PrivateSubmission({ row, apply, blocked, transport }: {
  row: PrivateCorrection;
  transport: CorrectionsTransport;
  apply: (decision: ModerationDecision) => void;
  blocked: boolean;
}) {
  const { lang } = useLang();
  const t = (key: CorrectionsMessage) => correctionsText(lang, key);
  const title = t(row.kind === 'reply' ? 'requestedReply' : 'correction');
  const details = [
    [t('name'), row.name], [t('email'), row.email],
    [t('organisation'), row.organisation], [t('page'), row.page],
    [t('finding'), row.findingId], [t('evidence'), row.evidence], [t('message'), row.message],
  ];
  const summaryId = 'public-summary-' + row.id;
  const bodyId = 'public-body-' + row.id;

  return (
    <article className='audit-panel min-w-0 space-y-4 break-words p-4 sm:p-6'>
      <div>
        <h2 className='text-base font-semibold'>{title} · {row.id}</h2>
        <p className='text-sm text-neutral-muted'>{t(transport === 'live' && row.status === 'published' ? 'livePublished' : `${row.status}State`)}</p>
      </div>
      <details>
        <summary className='min-h-11 cursor-pointer py-3 text-sm font-semibold'>{t('privateDetails')}</summary>
        <dl className='space-y-2 text-sm'>
          {details.filter(([, value]) => value != null).map(([label, value]) => (
            <div key={label}>
              <dt className='font-semibold'>{label}</dt>
              <dd className='whitespace-pre-wrap'>{value}</dd>
            </div>
          ))}
        </dl>
      </details>
      {row.status === 'received' && (
        <div className='flex flex-wrap gap-2'>
          <button type='button' disabled={blocked} className='audit-control' onClick={() => apply({ action: 'accept' })}>{t('accept')}</button>
          <button type='button' disabled={blocked} className='audit-control' onClick={() => apply({ action: 'reject' })}>{t('reject')}</button>
        </div>
      )}
      {row.status === 'accepted' && (row.kind === 'reply' && row.findingId === null
        ? <p className='text-sm'>{t('replyNeedsFinding')}</p>
        : (
          <form method='post' className='space-y-3' onSubmit={event => {
            event.preventDefault();
            // Use only the separately authored publication fields.
            const data = new FormData(event.currentTarget);
            const summary = String(data.get('summary') ?? '').trim();
            const namedBody = String(data.get('namedBody') ?? '').trim();
            if (summary && (row.kind === 'error' || namedBody)) {
              apply({ action: 'publish', summary, namedBody: row.kind === 'reply' ? namedBody : null });
            }
          }}>
            <div className='space-y-1'>
              <label htmlFor={summaryId} className='block text-sm font-semibold'>{t('summary')}</label>
              <textarea id={summaryId} name='summary' required maxLength={3000} rows={4}
                aria-describedby={summaryId + '-hint'} className={styles.field} />
              <p id={summaryId + '-hint'} className='text-sm text-neutral-muted'>{t('reviewHint')}</p>
            </div>
            {row.kind === 'reply' && <div className='space-y-1'>
              <label htmlFor={bodyId} className='block text-sm font-semibold'>{t('namedBody')}</label>
              <input id={bodyId} name='namedBody' required maxLength={200} className={styles.field} />
            </div>}
            <button className={`audit-control ${styles.primary}`} type='submit' disabled={blocked}>{t(transport === 'fixture' ? 'publish' : 'livePublish')}</button>
          </form>
        )
      )}
    </article>
  );
}

function ModerationQueue({ transport }: { transport: CorrectionsTransport }) {
  const { lang } = useLang();
  const t = (key: CorrectionsMessage) => correctionsText(lang, key);
  const [rows, setRows] = useState<PrivateCorrection[] | null>();
  const [revision, setRevision] = useState(0);
  const [offset, setOffset] = useState(0);
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [changeFailed, setChangeFailed] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const result = useRef<HTMLParagraphElement>(null);
  const [outcome, setOutcome] = useState<CorrectionsMessage | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    readModerationQueue(transport, controller.signal, offset)
      .then(value => { if (!controller.signal.aborted) setRows(value); })
      .catch(() => { if (!controller.signal.aborted) setRows(null); });
    return () => { controller.abort(); operation.current?.abort(); };
  }, [transport, revision, offset]);

  useEffect(() => {
    if (outcome || changeFailed) result.current?.focus();
  }, [outcome, changeFailed]);

  function reload() {
    setRows(undefined);
    setChangeFailed(false);
    setOutcome(null);
    setRevision(current => current + 1);
  }

  async function apply(row: PrivateCorrection, decision: ModerationDecision) {
    if (operation.current || changeFailed) return;
    const controller = new AbortController();
    operation.current = controller;
    setSaving(true);
    setOutcome(null);
    try {
      const updated = await moderateCorrection(transport, row, decision, controller.signal);
      if (controller.signal.aborted) return;
      setRows(current => current?.map(item => item.id === updated.id ? updated : item));
      if (updated.status === 'published') void queryClient.invalidateQueries({ queryKey: ['corrections'] });
      setOutcome(transport === 'live' && updated.status === 'published' ? 'livePublished' : `${updated.status}State`);
    } catch {
      if (!controller.signal.aborted) setChangeFailed(true);
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  const status = rows === undefined ? 'queueLoading'
    : rows === null ? 'queueFailed' : rows.length === 0 ? 'queueEmpty' : null;

  return (
    <div className='space-y-4'>
      {status && <p role='status' className='text-sm'>{t(status)}</p>}
      <p role='status' ref={result} tabIndex={-1}
        className={changeFailed ? 'text-sm text-signal-alarm' : 'text-sm'}>
        {changeFailed ? t('saveFailed') : outcome && t(outcome)}
      </p>
      {(changeFailed || rows === null) &&
        <button type='button' className='audit-control' onClick={reload}>{t('reload')}</button>}
      {rows?.map(row => <PrivateSubmission key={row.id} row={row} transport={transport}
        apply={decision => void apply(row, decision)} blocked={saving || changeFailed} />)}
      {rows && !changeFailed && <div className='flex flex-wrap gap-2'>
        {offset > 0 && <button type='button' className='audit-control' disabled={saving} onClick={() => {
          setRows(undefined);
          setOffset(current => current - correctionsPageSize);
        }}>{t('previous')}</button>}
        {rows.length >= correctionsPageSize && <button type='button' className='audit-control' disabled={saving}
          onClick={() => {
            setRows(undefined);
            setOffset(current => current + correctionsPageSize);
          }}>{t('next')}</button>}
      </div>}
    </div>
  );
}

export default function ModerationPage({ transport }: { transport: CorrectionsTransport | null }) {
  const { lang } = useLang();
  const { user } = useAuth();
  const { isAdmin } = useAdmin();
  const t = (key: CorrectionsMessage) => correctionsText(lang, key);

  return (
    <AdminPageShell title={t('moderation')}>
      {transport && isAdmin && user ? <>
        {transport === 'fixture' && <p className='mb-4 text-sm font-semibold'>{t('fixture')}</p>}
        <ModerationQueue key={user.id} transport={transport} />
      </> : <p className='text-base'>{t('queueUnavailable')}</p>}
    </AdminPageShell>
  );
}
