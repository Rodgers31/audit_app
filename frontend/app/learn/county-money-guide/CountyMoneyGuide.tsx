'use client';

import EnactedEquitableShare from '@/components/evidence/EnactedEquitableShare';
import PageShell from '@/components/layout/PageShell';
import { enactedEquitableShare, treasuryEquitableShare } from '@/lib/api/civic';
import { useLang } from '@/lib/i18n/LangProvider';
import { COUNTY_MONEY_GUIDE_MESSAGES, COUNTY_MONEY_GUIDE_STEP_COPY } from '@/lib/i18n/messages/countyMoneyGuide';
import { useCountyComprehensive } from '@/lib/react-query/useCounties';
import { useCivicFigures } from '@/lib/react-query/useCivicFigures';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import {
  COUNTY_MONEY_GUIDE_COUNTY, COUNTY_MONEY_GUIDE_ENTRY, COUNTY_MONEY_GUIDE_STEPS,
  countyMoneyGuideHref, countyReceipts, type CountyMoneyGuideStep,
} from './countyMoneyGuideData';

const focusClass = 'rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-signal-good';
const linkClass = `audit-receipt min-w-11 ${focusClass}`;
const actionClass = `audit-control min-w-11 ${focusClass}`;

function formatAmount(amount: number, lang: ReturnType<typeof useLang>['lang']) {
  const [unit, divisor] = amount >= 1e9 ? ['billions', 1e9] as const
    : amount >= 1e6 ? ['millions', 1e6] as const : ['shillings', 1] as const;
  const text = (amount / divisor).toLocaleString(lang === 'sw' ? 'sw-KE' : 'en-KE', { maximumFractionDigits: 2 });
  return COUNTY_MONEY_GUIDE_MESSAGES[unit][lang].replace('{amount}', text);
}

export default function CountyMoneyGuide({ step, linkedStep }: { step: CountyMoneyGuideStep; linkedStep: boolean }) {
  const { lang } = useLang();
  const copy = (key: keyof typeof COUNTY_MONEY_GUIDE_MESSAGES) => COUNTY_MONEY_GUIDE_MESSAGES[key][lang];
  const text = COUNTY_MONEY_GUIDE_STEP_COPY[step.key];
  const isNational = step.key === 'national-share';
  const civic = useCivicFigures(isNational);
  const county = useCountyComprehensive(COUNTY_MONEY_GUIDE_COUNTY, undefined, { enabled: !isNational });
  const query = isNational ? civic : county;
  const treasuryShare = treasuryEquitableShare(civic.data?.figures.equitable_share);
  const enactedShare = isNational ? enactedEquitableShare(civic.data?.figures.enacted_equitable_share) : null;
  const approvedShare = treasuryShare?.column === 'Approved' ? treasuryShare : null;
  const figure = isNational ? approvedShare : countyReceipts(county.data?.revenue, step);
  const position = COUNTY_MONEY_GUIDE_STEPS.findIndex(item => item.key === step.key);
  const previous = COUNTY_MONEY_GUIDE_STEPS[position - 1];
  const next = COUNTY_MONEY_GUIDE_STEPS[position + 1];
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef<CountyMoneyGuideStep['key'] | null>(null);

  useEffect(() => {
    if (previousStep.current === step.key) return;
    const moveFocus = previousStep.current !== null || linkedStep;
    previousStep.current = step.key;
    if (moveFocus) heading.current?.focus();
  }, [linkedStep, step.key]);

  return (
    <PageShell title={copy('title')} back={{ href: COUNTY_MONEY_GUIDE_ENTRY, label: copy('back') }}>
      <div className='mx-auto min-w-0 max-w-2xl'>
        <article aria-labelledby='county-money-guide-step-heading' className='audit-panel space-y-3 p-4'>
          <p id='county-money-guide-progress' className='text-sm font-semibold text-neutral-muted'>
            {copy('progress').replace('{step}', String(position + 1)).replace('{total}', String(COUNTY_MONEY_GUIDE_STEPS.length))}
          </p>
          <h2 ref={heading} id='county-money-guide-step-heading' tabIndex={-1} aria-describedby='county-money-guide-progress'
            className={`scroll-mt-28 break-words font-display text-audit-stat font-semibold text-neutral-text ${focusClass}`}>
            {text.title[lang]}
          </h2>
          <p className='max-w-[62ch] text-sm leading-relaxed text-neutral-text'>{text.description[lang]}</p>

          {query.isLoading ? <p role='status' className='text-sm text-neutral-muted'>{copy('loading')}</p>
            : query.isError ? (
              <div role='alert' className='space-y-2 text-sm text-neutral-text'>
                <p>{copy('loadError')}</p>
                <button type='button' className={actionClass} disabled={query.isFetching} onClick={() => void query.refetch()}>
                  {copy('retry')}
                </button>
              </div>
            ) : figure ? (
              <div className='space-y-2 border-y border-neutral-border py-3'>
                <p className='text-sm text-neutral-muted'>{copy(isNational ? 'approved' : 'receipts').replace('{year}', figure.period)}</p>
                <dl className='min-w-0'>
                  <dt className='text-sm font-semibold text-neutral-text'>{text.measure[lang]}</dt>
                  <dd className='audit-figure mt-1 break-words text-audit-stat text-neutral-text'>{formatAmount(figure.amountKes, lang)}</dd>
                </dl>
                <a href={figure.sourceHref} className={linkClass}>
                  <span className='min-w-0 break-words'>{figure.sourceLabel}</span>
                  <ChevronRight size={16} aria-hidden='true' className='shrink-0' />
                </a>
              </div>
            ) : !enactedShare && <p role='status' className='text-sm text-neutral-muted'>{copy('unavailable')}</p>}
          {!query.isLoading && !query.isError && enactedShare && (
            <div className='border-b border-neutral-border pb-3'>
              <EnactedEquitableShare share={enactedShare} />
            </div>
          )}

          <div className='flex flex-wrap items-start gap-x-5'>
            <Link href={`/learn?article=${step.article}`} className={linkClass}>
              {copy('article').replace('{article}', String(step.article))}
              <ChevronRight size={16} aria-hidden='true' className='shrink-0' />
            </Link>
            <Link href={step.destination} className={linkClass}>
              {text.destination[lang]} <ChevronRight size={16} aria-hidden='true' className='shrink-0' />
            </Link>
          </div>
          <div className='flex flex-wrap items-center gap-2 border-t border-neutral-border pt-3'>
            {previous && <Link href={countyMoneyGuideHref(previous)} scroll={false} className={actionClass}>{copy('previous')}</Link>}
            <Link href={next ? countyMoneyGuideHref(next) : COUNTY_MONEY_GUIDE_ENTRY} scroll={!next} className={actionClass}>
              {copy(next ? 'next' : 'back')} <ChevronRight size={16} aria-hidden='true' className='shrink-0' />
            </Link>
          </div>
        </article>
      </div>
    </PageShell>
  );
}
