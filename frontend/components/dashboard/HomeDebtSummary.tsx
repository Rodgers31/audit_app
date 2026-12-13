'use client';

import DebtHeadlineEvidence from '@/components/debt/DebtHeadlineEvidence';
import InfoSheet from '@/components/ui/InfoSheet';
import StatCard from '@/components/ui/StatCard';
import { formatAsAt } from '@/lib/counties/pendingBillsNotes';
import { dsaCitation, dsaIsAlarm, dsaSourceLabel } from '@/lib/debt/dsaRating';
import { evidenceUrl, qualificationMessageKey } from '@/lib/evidence/qualification';
import { useLang } from '@/lib/i18n/LangProvider';
import { HOME_DEBT_SUMMARY } from '@/lib/i18n/messages/homeDebtSummary';
import { useDebtHeadline, useDebtTimeline, useNationalDebtOverview } from '@/lib/react-query/useDebt';
import { pdfShareSource } from '@/lib/sharing/shareQualifiedFigure';
import { fmtBillionKES } from '@/lib/utils';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { homeDebtSummary } from './homeDebtFacts';

const WEO_SERIES = 'https://www.imf.org/external/datamapper/GGXWDG_NGDP@WEO/KEN';
const LINK = 'flex min-h-11 items-center underline underline-offset-4 [overflow-wrap:anywhere]';

function SummarySource({ label, title, publisher, children }: {
  label: string; title: string; publisher: string; children: ReactNode;
}) {
  const { t } = useLang();
  const source = t('foundation.source').replace('{publisher}', () => publisher);
  return (
    <div data-figure-evidence={label}>
      <InfoSheet title={title} trigger={props => (
        <button {...props} type='button' className='audit-receipt text-left'
          aria-label={`${source} · ${t('evidence.for').replace('{label}', () => title)}`}
          onClick={event => {
            event.currentTarget.focus({ preventScroll: true });
            props.onClick();
          }}>
          <span aria-hidden='true' className='size-2 shrink-0 bg-neutral-muted' />
          <span className='min-w-0 [overflow-wrap:anywhere]'>{source}</span>
        </button>
      )}>
        {children}
      </InfoSheet>
    </div>
  );
}

export default function HomeDebtSummary() {
  const { lang, t } = useLang();
  const { data: overview } = useNationalDebtOverview();
  const { data: headline } = useDebtHeadline();
  const observation = headline?.observation;
  const { data: timeline } = useDebtTimeline();
  const latest = timeline?.timeline?.at(-1);
  const { register, registerDate, registerMixedDates, rows, loanEvidence, ratioValue, imf,
    ratioObservation, ratioStock, ratioYear, ratioVintage, ratioRelease, dsa, dsaSource } = homeDebtSummary(overview, latest);
  const copy = (key: keyof typeof HOME_DEBT_SUMMARY, values: Record<string, string> = {}) =>
    HOME_DEBT_SUMMARY[key][lang].replace(/\{(\w+)\}/g, (token, name) => values[name] ?? token);
  const number = new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE');
  const money = (amount: number) => `KES ${amount >= 1e9 ? fmtBillionKES(amount / 1e9) : number.format(amount)}`;
  const exact = (amount: number) => copy('exactTotal', { amount: `KES ${number.format(amount)}` });
  const month = (stamp: string) => new Intl.DateTimeFormat(lang === 'sw' ? 'sw-KE' : 'en-GB', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date((stamp.length === 7 ? stamp + '-01' : stamp) + 'T00:00:00Z'));
  const when = (stamp: string) => stamp.length === 7 ? month(stamp) : formatAsAt(stamp, lang) ?? stamp;
  const registerComparison = copy(rows == null ? 'registerUncounted' : 'registerComparison', { rows: number.format(rows ?? 0) });
  const coverage = registerDate ? copy('registerDate', { period: when(registerDate) })
    : registerMixedDates ? t('debt.headline.register_mixed_dates') : copy('registerUndated');
  const ratio = ratioValue?.toFixed(1);
  const cbkMonth = ratioObservation?.period?.stock_as_of_month;
  const imfComparison = ratioRelease ? 'reviewedImfComparison' : 'imfComparison';
  const ratioComparison = ratio != null && ratioYear != null && (imf || cbkMonth)
    ? copy(imf ? imfComparison : 'cbkComparison', { rate: ratio, year: String(ratioYear), period: cbkMonth ? month(cbkMonth) : '' })
    : undefined;
  const ratioGdpLink = evidenceUrl(ratioObservation?.qualifications?.gdp?.source_url);
  const rating = dsa?.overall_risk_of_debt_distress.trim().toLowerCase();
  const alarm = dsaIsAlarm(dsa);
  const dsaValue = rating === 'high' ? copy('riskHigh') : rating === 'moderate' ? copy('riskModerate')
    : rating === 'low' ? copy('riskLow') : rating === 'in debt distress' ? copy('distressed')
      : dsa?.overall_risk_of_debt_distress ?? null;
  const stockShare = observation ? {
    visibility: 'public' as const,
    metric: `Kenya · ${copy('stock')}`,
    value: `KES ${number.format(observation.total_debt_kes)}`,
    source: {
      publisher: observation.source.publisher,
      period: observation.review_status === 'provisional'
        ? `${when(observation.as_of)} · ${t('debt.headline.provisional')}` : when(observation.as_of),
      ...pdfShareSource(observation.source.url, observation.source.page, lang),
    },
  } : null;

  return (
    <section aria-label={copy('heading')} data-home-debt-summary
      className='grid min-w-0 gap-3 md:grid-cols-3 [&_.audit-panel]:h-full'>
      <div data-summary-debt>
        <StatCard label={copy('stock')} value={observation ? money(observation.total_debt_kes) : null} shareFigure={stockShare}
          missingReason={copy('debtMissing')}
          comparison={observation ? [when(observation.as_of), observation.source.publisher,
            observation.review_status === 'provisional' ? t('debt.headline.provisional') : null].filter(Boolean).join(' · ') : null}
          source={observation && <SummarySource label='published public debt'
            title={copy('stock')} publisher={observation.source.publisher}>
            <p>{exact(observation.total_debt_kes)}</p>
            <DebtHeadlineEvidence observation={observation} />
            {register != null && (
              <p>{copy('register')}: {money(register)} · {registerComparison} · {coverage}.</p>
            )}
            {loanEvidence.length > 0 && (
              <details className='border-y border-neutral-border'>
                <summary className='min-h-11 cursor-pointer py-2 font-semibold'>{copy('registerEvidence')}</summary>
                <ul>
                  {loanEvidence.map(({ id, proof }) => (
                    <li key={id}>
                      <Link className={LINK} href={`/sources/figures/loans/${id}`}>
                        {copy('record', { id })} · {t(qualificationMessageKey(proof))}
                      </Link>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <Link className={LINK} href='/debt'>{copy('debtPage')}</Link>
          </SummarySource>} />
      </div>
      <div data-summary-ratio>
        <StatCard label={copy('ratio')} value={ratio == null ? null : `${ratio}%`} missingReason={copy('ratioMissing')}
          comparison={ratioComparison}
          source={ratio != null && <SummarySource label='debt-to-GDP observation' title={t('evidence.label.debt_to_gdp')}
            publisher={imf ? 'IMF World Economic Outlook' : 'Central Bank of Kenya / World Bank'}>
            <p>{ratioComparison}</p>
            {imf ? (
              <>
                <p>{t('foundation.qualified')}</p>
                {ratioVintage && <p>{copy('imfVintage', { date: when(ratioVintage) })}</p>}
                {ratioRelease ? (
                  <>
                    <p>{t('debt.gdp.history_period')}</p>
                    <p>{t('debt.gdp.history_coverage')}</p>
                    <a href={ratioRelease.url} target='_blank' rel='noopener noreferrer' className={LINK}>
                      {t('debt.gdp.history_workbook').replace('{edition}', month(ratioRelease.publishedAt.slice(0, 7)))}
                    </a>
                    <p>{t('debt.gdp.history_locator').replace('{sheet}', ratioRelease.worksheet).replace('{row}', String(ratioRelease.row))}</p>
                  </>
                ) : (
                  <>
                    <p>{copy('imfMethod')}</p>
                    <a href={WEO_SERIES} target='_blank' rel='noopener noreferrer' className={LINK}>{copy('imfLiveSeries')}</a>
                  </>
                )}
              </>
            ) : (
              <>
                {ratioStock && <a href={ratioStock.href} target='_blank' rel='noopener noreferrer' className={LINK}>{copy('stockLink')}</a>}
                {ratioGdpLink && <a href={ratioGdpLink} target='_blank' rel='noopener noreferrer' className={LINK}>{copy('gdpLink')}</a>}
              </>
            )}
          </SummarySource>} />
      </div>
      <div data-summary-dsa data-signal={alarm ? 'alarm' : 'context'}
        className={alarm ? '[&_.audit-figure]:text-signal-alarm' : undefined}>
        <StatCard label={copy('risk')} value={dsaValue} missingReason={t('home.hero.risk_unassessed_value')}
          shareFigure={dsa && dsaSource && dsaValue ? {
            visibility: 'public', metric: `Kenya · ${copy('risk')}`, value: dsaValue,
            source: { publisher: copy('dsaSources'), period: when(dsa.source.dsa_date), ...pdfShareSource(dsaSource, dsa.source.page, lang) },
          } : null}
          comparison={dsa ? copy(dsa.freshness?.status === 'recent_confirmation' ? 'dsaComparisonRecent' : 'dsaComparison', { date: when(dsa.source.dsa_date) }) : null}
          source={dsa && dsaSource && <SummarySource label='debt distress assessment' title={copy('risk')} publisher={copy('dsaSources')}>
            <p>{copy('dsaOfficial', { value: dsa.overall_risk_of_debt_distress })}</p>
            {dsa.source.published && <p>{copy('dsaPublished', { date: when(dsa.source.published) })}</p>}
            {dsa.latest_confirmed && <p>{copy('dsaConfirmed', { date: when(dsa.latest_confirmed.as_of) })}</p>}
            <a href={dsaSource} title={dsaCitation(dsa)} target='_blank' rel='noopener noreferrer' className={LINK}>{dsaSourceLabel(dsa)}</a>
          </SummarySource>} />
      </div>
    </section>
  );
}
