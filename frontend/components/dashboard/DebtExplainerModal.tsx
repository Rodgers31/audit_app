'use client';

import FigureEvidence from '@/components/evidence/FigureEvidence';
import { registerDateLabel } from '@/lib/debt/registerScope';
import { useLang } from '@/lib/i18n/LangProvider';
import { HOME_DEBT_EXPLANATION } from '@/lib/i18n/messages/homeDebtExplanation';
import { HOME_DEBT_SUMMARY } from '@/lib/i18n/messages/homeDebtSummary';
import { useDebtTimeline, useNationalDebtOverview } from '@/lib/react-query/useDebt';
import { fmtKES } from '@/lib/utils';
import { Info, X } from 'lucide-react';
import Link from 'next/link';
import { useId, useRef } from 'react';
import { homeDebtSummary } from './homeDebtFacts';

interface Props {
  /** Which context the button appears in — adjusts the accent sentence. */
  context: 'hero' | 'loans';
  className?: string;
}

export default function DebtExplainerModal({ context, className = '' }: Props) {
  const dialogId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  const { lang, t } = useLang();
  const copy = (key: keyof typeof HOME_DEBT_EXPLANATION) => HOME_DEBT_EXPLANATION[key][lang];
  const number = new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE');
  const { data: overview } = useNationalDebtOverview();
  const { data: timeline } = useDebtTimeline();
  const latest = timeline?.timeline?.at(-1);
  const { register, registerDate, rows, stock } = homeDebtSummary(overview, latest);
  const difference = register != null && stock ? Math.abs(register - stock.value) : null;
  const registerBasis = rows == null ? HOME_DEBT_SUMMARY.registerUncounted[lang]
    : HOME_DEBT_SUMMARY.registerComparison[lang].replace('{rows}', number.format(rows));

  return (
    <>
      {/* Trigger — small "i" icon */}
      <button
        type='button'
        ref={opener}
        aria-haspopup='dialog'
        aria-controls={dialogId}
        onClick={() => {
          opener.current?.focus({ preventScroll: true });
          dialog.current?.showModal();
        }}
        aria-label={copy('title')}
        className={`inline-grid size-11 shrink-0 place-items-center rounded-full transition-colors ${className}`}>
        <span aria-hidden='true' className={`inline-grid size-6 place-items-center rounded-full ${context === 'hero'
          ? 'bg-gov-dark/10 text-gov-dark dark:text-white'
          : 'bg-gov-copper/10 text-gov-copper'}`}>
          <Info className='size-4' />
        </span>
      </button>

      <dialog
        ref={dialog}
        id={dialogId}
        aria-labelledby={`${dialogId}-title`}
        onClose={event => {
          if (!event.currentTarget.open) opener.current?.focus({ preventScroll: true });
        }}
        onClick={event => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right ||
              event.clientY < bounds.top || event.clientY > bounds.bottom) event.currentTarget.close();
        }}
        className='fixed inset-0 m-auto h-fit w-[calc(100%-2rem)] max-w-lg overflow-hidden rounded-2xl bg-surface-base p-0 text-neutral-text shadow-2xl ring-1 ring-neutral-border backdrop:bg-black/40 backdrop:backdrop-blur-sm'>
        <div className='flex max-h-[calc(100dvh-2rem)] flex-col'>
          {/* Header */}
          <div className='flex shrink-0 items-center justify-between border-b border-neutral-border/20 px-6 pb-3 pt-5'>
            <h2 id={`${dialogId}-title`} className='font-display text-base font-semibold'>
              {copy('title')}
            </h2>
            <form method='dialog'>
              <button type='submit' aria-label={t('foundation.close')} autoFocus className='audit-control size-11 rounded-full p-0'>
                <X aria-hidden='true' className='size-4' />
              </button>
            </form>
          </div>

          <div className='min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5 text-sm leading-relaxed'>
            <p>{copy('intro')}</p>

            <section aria-labelledby={`${dialogId}-register`} className='space-y-1 rounded-xl border border-neutral-border bg-surface-sunken px-4 py-3'>
              <h3 id={`${dialogId}-register`} className='font-semibold'>{copy('register')}</h3>
              <p className='font-semibold tabular-nums'>{register == null ? copy('amountMissing') : fmtKES(register)}</p>
              {register != null && <p>{registerBasis}.</p>}
              <p>{registerDate ? copy('reportingDate').replace('{date}', registerDateLabel(registerDate, lang)) : copy('dateMissing')}</p>
              <FigureEvidence label='debt register operands' labelKey='evidence.label.debt_register'
                rows={(overview?.data ?? overview)?.figure_qualifications?.loans} table='loans' />
            </section>

            <section aria-labelledby={`${dialogId}-history`} className='space-y-1 rounded-xl border border-neutral-border bg-surface-sunken px-4 py-3'>
              <h3 id={`${dialogId}-history`} className='font-semibold'>{copy('history')}</h3>
              {stock ? (
                <>
                  <p className='font-semibold tabular-nums'>{fmtKES(stock.value)}</p>
                  <p>{copy('publication').replace('{period}', registerDateLabel(stock.month, lang))}</p>
                  <a href={stock.href} target='_blank' rel='noopener noreferrer' className='audit-receipt'>
                    {HOME_DEBT_SUMMARY.stockLink[lang]}{stock.table ? ` · ${stock.table}` : ''}
                  </a>
                </>
              ) : <p>{copy('publicationMissing')}</p>}
              <FigureEvidence label='latest debt timeline' labelKey='evidence.label.latest_debt_timeline'
                qualifications={latest?.qualifications} />
            </section>

            <p>
              {difference != null && <><strong>{copy('difference').replace('{amount}', fmtKES(difference))}</strong>{' '}</>}
              {copy('reconciliation')}
            </p>
            <Link href='/debt' className='audit-receipt'>{copy('debt')}</Link>
          </div>

          {/* Footer */}
          <div className='flex shrink-0 justify-end border-t border-neutral-border/20 bg-neutral-border/5 px-6 py-3'>
            <form method='dialog'>
              <button type='submit' className='min-h-11 rounded-lg bg-gov-dark px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-gov-dark/90'>
                {copy('dismiss')}
              </button>
            </form>
          </div>
        </div>
      </dialog>
    </>
  );
}
