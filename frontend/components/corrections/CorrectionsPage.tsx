'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import PageShell from '@/components/layout/PageShell';
import { correctionsPageSize, readCorrectionsLog, type CorrectionsTransport } from '@/lib/api/corrections';
import { type correctionPrefill, readPublicCorrections } from '@/lib/corrections/contracts';
import { useLang } from '@/lib/i18n/LangProvider';
import CorrectionsForm from './CorrectionsForm';
import PublishedCorrections from './PublishedCorrections';
import { correctionsText, type CorrectionsMessage } from './messages';
import styles from './corrections.module.css';

type LogState = ReturnType<typeof readPublicCorrections> | undefined;

function CorrectionsLog({ transport }: { transport: CorrectionsTransport | null }) {
  const { lang } = useLang();
  const t = (key: CorrectionsMessage) => correctionsText(lang, key);
  const [entries, setEntries] = useState<LogState>(undefined);
  const [revision, setRevision] = useState(0);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!transport) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadFailed(false);
    readCorrectionsLog(transport, controller.signal, offset)
      .then(result => {
        if (controller.signal.aborted) return;
        setEntries(previous => offset === 0 ? result
          : Array.from(new Map([...(previous ?? []), ...result].map(entry => [entry.id, entry])).values()));
        setHasMore(result.length >= correctionsPageSize);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        if (offset === 0) setEntries(null);
        setLoadFailed(true);
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [transport, revision, offset]);

  const status = !transport || entries === null ? 'logUnavailable'
    : entries === undefined ? 'logLoading' : entries.length === 0
      ? transport === 'fixture' ? 'logEmpty' : 'liveLogEmpty'
      : loading ? 'logLoading' : loadFailed ? 'logUnavailable' : null;
  return (
    <section aria-labelledby='corrections-log-title' className={`audit-panel p-4 sm:p-6 ${styles.panel}`}>
      <h2 id='corrections-log-title' ref={heading} tabIndex={-1} className='audit-figure text-audit-section'>{t('log')}</h2>
      {entries && <PublishedCorrections entries={entries} />}
      {status && <p role={transport ? 'status' : undefined} className='mt-3 text-base text-neutral-muted'>{t(status)}</p>}
      {transport && loadFailed && (
        <button type='button' className='audit-control mt-3' onClick={() => {
          heading.current?.focus();
          if (offset === 0) setEntries(undefined);
          setRevision(current => current + 1);
        }}>{t('retry')}</button>
      )}
      {transport && hasMore && !loadFailed && (
        <button type='button' className='audit-control mt-3' disabled={loading}
          onClick={() => setOffset(current => current + correctionsPageSize)}>{t('older')}</button>
      )}
    </section>
  );
}

export default function CorrectionsPage({ target, transport }: {
  target: ReturnType<typeof correctionPrefill>;
  transport: CorrectionsTransport | null;
}) {
  const { lang } = useLang();
  const t = (key: CorrectionsMessage) => correctionsText(lang, key);
  return (
    <PageShell title={t('title')} subtitle={t('subtitle')}>
      <div className='grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]'>
        <section aria-labelledby='corrections-form-title' className={`audit-panel space-y-4 p-4 sm:p-6 ${styles.panel}`}>
          <h2 id='corrections-form-title' className='audit-figure text-audit-section'>{t('report')}</h2>
          {transport ? (
            <>
              {transport === 'fixture' && <p className='text-sm font-semibold'>{t('fixture')}</p>}
              <p className='text-sm text-neutral-muted'>{t('privacy')}</p>
              <Link href='/privacy' className='audit-receipt'>{t('policy')}</Link>
              <CorrectionsForm target={target} transport={transport} />
            </>
          ) : (
            <>
              <p className='text-base'>{t('unavailable')}</p>
              <p className='text-sm text-neutral-muted'>{t('emailInstructions')}</p>
              {target.page && <Link href={target.page} prefetch={false} className='audit-receipt break-all'>
                {target.page}{target.finding !== null && <span className='break-normal'> · {t('finding')} #{target.finding}</span>}
              </Link>}
            </>
          )}
          <a href='mailto:auditgava@gmail.com' className='audit-receipt flex w-fit flex-wrap break-all'>
            {t('emailAction')} <span className='inline-block'>auditgava@gmail.com</span>
          </a>
        </section>
        <CorrectionsLog transport={transport} />
      </div>
    </PageShell>
  );
}
