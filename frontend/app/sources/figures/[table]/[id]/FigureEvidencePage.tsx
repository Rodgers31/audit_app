'use client';

import { skipToken, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import CorrectionEntry from '@/components/corrections/CorrectionEntry';
import { Box, Button, ButtonLink, Page, PageHeader, TextLink } from '@/components/kit/parts';
import { DidNotLoad, Loading } from '@/components/kit/states';
import FigureEvidence from '@/components/evidence/FigureEvidence';
import FigureShareCard from '@/components/sharing/FigureShareCard';
import { findCountyLinks } from '@/lib/counties/lookup';
import { useLang } from '@/lib/i18n/LangProvider';
import { FIGURE_SHARE_MESSAGES } from '@/lib/i18n/messages/figureShare';
import { figureReceipt, type VerificationResponse } from './figureReceipt';
import { figureReceiptCopy } from './messages';
import { figureTable, getFigureVerification } from './verification';
import styles from './FigureEvidencePage.module.css';
import LoanFigureHistory from './LoanFigureHistory';

function CopyCitation({ text, label, done }: { text: string; label: string; done: string }) {
  const [copied, setCopied] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => { setReady(typeof navigator.clipboard?.writeText === 'function'); }, []);
  if (!ready) return null;
  return (
    <Button onClick={() => { void navigator.clipboard.writeText(`${text} ${window.location.href}`).then(() => setCopied(true), () => setCopied(false)); }}>
      <span aria-live='polite'>{copied ? done : label}</span>
    </Button>
  );
}

export default function FigureEvidencePage({ table, id, initialReport }: {
  table: string;
  id: string;
  initialReport?: VerificationResponse;
}) {
  const [sharing, setSharing] = useState(false);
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
  const loanEvidence = tableName === 'loans' ? report?.loan_evidence : undefined;
  const heading = receipt?.label ?? copy.title;
  const title = receipt?.title ?? copy.title;
  const place = receipt?.geography?.replace(/ (?:city )?county$/i, '').toLowerCase();
  const county = place ? findCountyLinks(place).find(({ name }) => name.toLowerCase() === place) : undefined;
  const rows = receipt ? [
    [copy.publishedBy, receipt.publisher],
    [copy.report, receipt.document],
    [copy.pageRow, receipt.place],
    [copy.describes, receipt.knownPeriod],
    [copy.sourceRetrieved, receipt.knownRetrieval],
    [copy.checked, receipt.checked ? copy.yes : undefined],
  ].filter((row): row is [string, string] => !!row[1]) : [];

  return (
    <Page header={<PageHeader title={heading} crumbs={[{ href: '/sources', label: t('shell.sources') }]} />}>
      <title>{`${title} | AuditGava`}</title>
      {!valid ? (
        <Box caption={heading} foot={<TextLink href='/sources'>{t('evidence.page.all_sources')}</TextLink>}><p role='alert'>{t('evidence.page.invalid')}</p></Box>
      ) : query.isError ? (
        <Box caption={heading}><DidNotLoad explain={t('evidence.page.error')} retrying={query.isFetching} onRetry={() => { void query.refetch({ cancelRefetch: false }); }} /></Box>
      ) : receipt && report ? (
        <>
          <div className={styles.card}><Box caption={heading} sideWidth={440} side={(rows.length > 0 || receipt.sourceUrl) && (
            <div className={styles.from}>
              <h3 id='figure-source'>{copy.comesFrom}</h3>
              {rows.length > 0 && <dl aria-label={copy.receipt} className={styles.receipt}>
                {rows.map(([name, value]) => <div key={name} className={styles.row}><dt>{name}</dt><dd>{value}</dd></div>)}
              </dl>}
              {receipt.sourceUrl && <ButtonLink href={receipt.sourceUrl} wide>
                {receipt.page ? copy.openAtPage.replace('{number}', String(receipt.page)) : copy.openReport}
              </ButtonLink>}
            </div>
          )} foot={(receipt.amount || county) && <>
            {receipt.shareFigure && <Button kind='main' aria-expanded={sharing} aria-controls={sharing ? 'figure-share' : undefined} onClick={() => setSharing(open => !open)}>
              {FIGURE_SHARE_MESSAGES.open[lang]}
            </Button>}
            {receipt.amount && <CopyCitation label={copy.cite} done={copy.cited}
              text={[title, receipt.publisher, receipt.document, receipt.place && `${copy.pageRow} ${receipt.place}`].filter(Boolean).join(', ') + '.'} />}
            {county && <span className={styles.end}><TextLink href={county.href}>{copy.seePlace.replace('{place}', county.name)}</TextLink></span>}
          </>}>
            {receipt.amount ? <div><p className={styles.figure} data-testid='figure-value'>{receipt.figure}</p>{receipt.about && <p>{receipt.about}</p>}</div>
              : !loanEvidence && <p>{t('evidence.page.not_published')}</p>}
            {receipt.comparisonUnavailable ? (
              <section aria-labelledby='figure-comparison-unavailable'>
                <h3 id='figure-comparison-unavailable' className='font-semibold'>{copy.comparisonUnavailable}</h3>
                {receipt.recordedDates.length > 0 && <p>{copy.recordedDates.replace('{dates}', receipt.recordedDates.join(' · '))}</p>}
                <p>{receipt.comparisonUnavailable}</p>
              </section>
            ) : receipt.sourceNote && <p>{receipt.sourceNote}</p>}
            <FigureEvidence label='this observation' labelKey='evidence.label.this_observation'
              qualifications={report.qualifications} technicalNote={receipt.technicalNote} />
            <CorrectionEntry path={`/sources/figures/${table}/${id}`} />
          </Box></div>
          {loanEvidence && <LoanFigureHistory report={loanEvidence} lang={lang} />}
          {receipt.shareFigure && sharing && <div id='figure-share'><FigureShareCard figure={receipt.shareFigure} /></div>}
        </>
      ) : <Box caption={heading}><Loading label={t('evidence.page.loading')} /></Box>}
    </Page>
  );
}
