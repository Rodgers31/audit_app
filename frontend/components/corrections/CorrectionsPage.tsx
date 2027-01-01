'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Box, Button, ButtonLink, Page, PageHeader } from '@/components/kit/parts';
import { CHANGED_FIGURES, type ChangedFigure } from '@/data/corrections';
import { correctionsPageSize, readCorrectionsLog, type OpenForm } from '@/lib/api/corrections';
import type { readPublicCorrections } from '@/lib/corrections/contracts';
import { useLang } from '@/lib/i18n/LangProvider';
import CorrectionsForm from './CorrectionsForm';
import PublishedCorrections from './PublishedCorrections';
import { correctionsText, type CorrectionsMessage } from './messages';
import styles from './corrections.module.css';

type LogState = ReturnType<typeof readPublicCorrections> | undefined;

function CorrectionsLog() {
  const { lang } = useLang();
  const t = (key: CorrectionsMessage) => correctionsText(lang, key);
  const [entries, setEntries] = useState<LogState>(undefined);
  const [revision, setRevision] = useState(0);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadFailed(false);
    readCorrectionsLog(controller.signal, offset)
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
  }, [revision, offset]);

  const status = entries === null ? 'logUnavailable'
    : entries === undefined ? 'logLoading' : entries.length === 0 ? 'logEmpty'
      : loading ? 'logLoading' : loadFailed ? 'logUnavailable' : null;
  return (
    <Box id='corrections-log' title={t('log')}>
      {entries && entries.length > 0 && <PublishedCorrections entries={entries} />}
      {status && <p role='status'>{t(status)}</p>}
      {loadFailed && <div><Button onClick={() => {
        document.getElementById('corrections-log-title')?.focus();
        if (offset === 0) setEntries(undefined);
        setRevision(current => current + 1);
      }}>{t('retry')}</Button></div>}
      {hasMore && !loadFailed && <div><Button disabled={loading} onClick={() => setOffset(current => current + correctionsPageSize)}>{t('older')}</Button></div>}
    </Box>
  );
}

/** The figures we changed, and the way to report one. Always public. The form and the log join it while the form is open. */
export default function CorrectionsPage({ page, form, changed = CHANGED_FIGURES }: {
  /** The page a report is about, when the reader came from one */
  page: string;
  /** `null` while "Report a mistake" is off */
  form: OpenForm | null;
  changed?: readonly ChangedFigure[];
}) {
  const { lang } = useLang();
  const t = (key: CorrectionsMessage) => correctionsText(lang, key);
  const live = changed.filter(entry => entry.live);
  return (
    <Page header={<PageHeader title={t(form ? 'title' : 'pageTitle')} line={form ? t('subtitle') : undefined} />}>
      {/* While the form is on, the record beside it says what was corrected. */}
      {(live.length > 0 || !form) && <Box title={t('changed')} foot={<ButtonLink href={form ? '#corrections-form-title' : 'mailto:auditgava@gmail.com'}>{t('reportFigure')}</ButtonLink>}>
        {live.length > 0 ? (
          <ul className={styles.changed}>
            {live.map(entry => <li key={entry.what.en}><b>{entry.what[lang]}</b><p>{entry.change[lang]}</p></li>)}
          </ul>
        ) : <p>{t('noneYet')}</p>}
      </Box>}
      {form && <div className={styles.columns}>
        <Box id='corrections-form' title={t('report')} line={t('privacy').replace('{days}', String(form.keptDays))}>
          <CorrectionsForm page={page} />
          <p className={styles.other}>
            <Link href='/privacy' className='audit-receipt'>{t('policy')}</Link>
            <a href='mailto:auditgava@gmail.com' className='audit-receipt'>{t('emailAction')}</a>
          </p>
        </Box>
        <CorrectionsLog />
      </div>}
    </Page>
  );
}
