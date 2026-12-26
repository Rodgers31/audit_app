'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Box, ButtonLink, Page, PageHeader } from '@/components/kit/parts';
import { CHANGED_FIGURES, type ChangedFigure } from '@/data/corrections';
import { correctionsPageSize, readCorrectionsLog, type CorrectionsTransport } from '@/lib/api/corrections';
import { type correctionPrefill, readPublicCorrections } from '@/lib/corrections/contracts';
import { useLang } from '@/lib/i18n/LangProvider';
import CorrectionsForm from './CorrectionsForm';
import PublishedCorrections from './PublishedCorrections';
import { correctionsText, type CorrectionsMessage } from './messages';
import styles from './corrections.module.css';

type LogState = ReturnType<typeof readPublicCorrections> | undefined;

function CorrectionsLog({ transport }: { transport: CorrectionsTransport }) {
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

  const status = entries === null ? 'logUnavailable'
    : entries === undefined ? 'logLoading' : entries.length === 0
      ? transport === 'fixture' ? 'logEmpty' : 'liveLogEmpty'
      : loading ? 'logLoading' : loadFailed ? 'logUnavailable' : null;
  return (
    <section aria-labelledby='corrections-log-title' className={`audit-panel p-4 sm:p-6 ${styles.panel}`}>
      <h2 id='corrections-log-title' ref={heading} tabIndex={-1} className='audit-figure text-audit-section'>{t('log')}</h2>
      {entries && <PublishedCorrections entries={entries} />}
      {status && <p role='status' className='mt-3 text-base text-neutral-muted'>{t(status)}</p>}
      {loadFailed && (
        <button type='button' className='audit-control mt-3' onClick={() => {
          heading.current?.focus();
          if (offset === 0) setEntries(undefined);
          setRevision(current => current + 1);
        }}>{t('retry')}</button>
      )}
      {hasMore && !loadFailed && (
        <button type='button' className='audit-control mt-3' disabled={loading}
          onClick={() => setOffset(current => current + correctionsPageSize)}>{t('older')}</button>
      )}
    </section>
  );
}

/** The figures we changed, and the way to report one. Always public. The form and the log join it when that service is on. */
export default function CorrectionsPage({ target, transport, changed = CHANGED_FIGURES }: {
  target: ReturnType<typeof correctionPrefill>;
  transport: CorrectionsTransport | null;
  changed?: readonly ChangedFigure[];
}) {
  const { lang } = useLang();
  const t = (key: CorrectionsMessage) => correctionsText(lang, key);
  const live = changed.filter(entry => entry.live);
  return (
    <Page header={<PageHeader title={t(transport ? 'title' : 'pageTitle')} line={transport ? t('subtitle') : undefined} />}>
      <Box title={t('changed')} foot={<ButtonLink href={transport ? '#corrections-form-title' : 'mailto:auditgava@gmail.com'}>{t('reportFigure')}</ButtonLink>}>
        {live.length > 0 ? (
          <ul className={styles.changed}>
            {live.map(entry => <li key={entry.what.en}><b>{entry.what[lang]}</b><p>{entry.change[lang]}</p></li>)}
          </ul>
        ) : <p>{t('noneYet')}</p>}
      </Box>
      {transport && <div className='grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]'>
        <section aria-labelledby='corrections-form-title' className={`audit-panel space-y-4 p-4 sm:p-6 ${styles.panel}`}>
          <h2 id='corrections-form-title' className={`audit-figure text-audit-section ${styles.panel}`}>{t('report')}</h2>
          {transport === 'fixture' && <p className='text-sm font-semibold'>{t('fixture')}</p>}
          <p className='text-sm text-neutral-muted'>{t('privacy')}</p>
          <Link href='/privacy' className='audit-receipt'>{t('policy')}</Link>
          <CorrectionsForm target={target} transport={transport} />
          <a href='mailto:auditgava@gmail.com' className='audit-receipt flex w-fit flex-wrap break-all'>
            {t('emailAction')} <span className='inline-block'>auditgava@gmail.com</span>
          </a>
        </section>
        <CorrectionsLog transport={transport} />
      </div>}
    </Page>
  );
}
