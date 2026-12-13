'use client';

import { skipToken, useQuery } from '@tanstack/react-query';
import CorrectionEntry from '@/components/corrections/CorrectionEntry';
import PageShell from '@/components/layout/PageShell';
import FigureEvidence from '@/components/evidence/FigureEvidence';
import FigureShareCard from '@/components/sharing/FigureShareCard';
import { useLang } from '@/lib/i18n/LangProvider';
import { FIGURE_SHARE_MESSAGES } from '@/lib/i18n/messages/figureShare';
import { figureReceipt, type VerificationResponse } from './figureReceipt';
import { figureReceiptCopy } from './messages';
import { figureTable, getFigureVerification } from './verification';
import styles from './FigureEvidencePage.module.css';
import LoanFigureHistory from './LoanFigureHistory';

export default function FigureEvidencePage({ table, id, initialReport }: {
  table: string;
  id: string;
  initialReport?: VerificationResponse;
}) {
  const { t, lang } = useLang();
  const copy = figureReceiptCopy[lang];
  const tableName = figureTable(table, id);
  const valid = tableName !== undefined;
  const query = useQuery({
    queryKey: ['figure-evidence', table, id],
    queryFn: tableName ? ({ signal }) => getFigureVerification(tableName, id, signal) : skipToken,
    initialData: initialReport,
    staleTime: 0,
    retry: false,
  });
  const report = valid && !query.isError ? query.data : undefined;
  const receipt = tableName && report ? figureReceipt(tableName, report, lang) : undefined;
  const title = receipt?.title ?? copy.title;
  const loanEvidence = tableName === 'loans' ? report?.loan_evidence : undefined;

  return (
    <div className={styles.entityLayout}>
      <PageShell title={title} back={{ href: '/sources', label: t('evidence.page.all_sources') }}>
        <title>{`${title} | AuditGava`}</title>
        <div className='max-w-3xl space-y-4 text-sm text-neutral-text'>
          {!valid ? (
            <p role='alert'>{t('evidence.page.invalid')}</p>
          ) : query.isError ? (
            <div>
              <p role='alert'>{t('evidence.page.error')}</p>
              <button type='button' className='audit-control mt-2' disabled={query.isFetching} onClick={() => { void query.refetch({ cancelRefetch: false }); }}>
                {t('evidence.page.retry')}
              </button>
            </div>
          ) : receipt && report ? (
            <>
              {!receipt.hasValue && !loanEvidence && <p className='text-neutral-muted'>{t('evidence.page.not_published')}</p>}
              {(!loanEvidence || receipt.hasValue) && <dl aria-label={copy.receipt} className={`${styles.receipt} divide-y divide-neutral-border border-y border-neutral-border`}>
                <div className={`${styles.row} items-center py-2`}>
                  <dt className='text-neutral-muted'>{copy.publishedIn}</dt>
                  <dd className='font-semibold'>
                    {receipt.sourceUrl ? (
                      <a href={receipt.sourceUrl} className='audit-receipt break-words'>
                        <span className='min-w-0'>{receipt.source}</span>
                        <span aria-hidden='true'>›</span>
                      </a>
                    ) : receipt.source}
                  </dd>
                </div>
                <div className={`${styles.row} py-2`}>
                  <dt className='text-neutral-muted'>{copy.describes}</dt>
                  <dd className='font-semibold'>{receipt.period}</dd>
                </div>
                <div className={`${styles.row} py-2`}>
                  <dt className='text-neutral-muted'>{copy.sourceRetrieved}</dt>
                  <dd className='font-semibold'>{receipt.retrieved}</dd>
                </div>
              </dl>}
              {loanEvidence ? <LoanFigureHistory report={loanEvidence} lang={lang} /> : receipt.comparisonUnavailable ? (
                <section aria-labelledby='figure-comparison-unavailable' className='audit-panel space-y-1 p-3'>
                  <h2 id='figure-comparison-unavailable' className='font-semibold'>{copy.comparisonUnavailable}</h2>
                  {receipt.recordedDates.length > 0 && (
                    <p>{copy.recordedDates.replace('{dates}', receipt.recordedDates.join(' · '))}</p>
                  )}
                  <p className='text-neutral-muted'>{receipt.comparisonUnavailable}</p>
                </section>
              ) : receipt.sourceNote && (
                <p className='text-neutral-muted'>{receipt.sourceNote}</p>
              )}
              <FigureEvidence
                label='this observation'
                labelKey='evidence.label.this_observation'
                qualifications={report.qualifications}
                technicalNote={receipt.technicalNote}
              />
              <CorrectionEntry path={`/sources/figures/${table}/${id}`} />
              {receipt.shareFigure && (
                <details className='border-y border-neutral-border'>
                  <summary className='min-h-11 cursor-pointer py-3 font-semibold'>
                    {FIGURE_SHARE_MESSAGES.open[lang]}
                  </summary>
                  <FigureShareCard figure={receipt.shareFigure} />
                </details>
              )}
            </>
          ) : (
            <p role='status'>{t('evidence.page.loading')}</p>
          )}
        </div>
      </PageShell>
    </div>
  );
}
