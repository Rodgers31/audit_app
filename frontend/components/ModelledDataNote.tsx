'use client';

import { useLang } from '@/lib/i18n/LangProvider';
import type { TranslationKey } from '@/lib/i18n/messages';
import type { BudgetSource } from '@/types';
import InfoSheet from '@/components/ui/InfoSheet';

/**
 * Provenance note for county FINANCIAL figures — budget, sector splits, debt,
 * pending bills, audit findings.
 *
 * The budget clause is chosen from what the API says it summed, because both
 * kinds of period live in the database at once: CBIRR-reported periods
 * carrying the Controller of Budget's Total/Development/Recurrent aggregates,
 * and CRA equitable-share PROJECTION periods carrying a modelled sector split
 * (see backend/tests/test_county_period_agreement.py).
 *
 * It used to open, for every county and every period, "County budget
 * allocations are a modelled estimate — not official Controller of Budget
 * figures". That became false once counties_budget started parsing the CBIRR:
 * all 47 counties now reconcile to the report's printed 633,303.87m total, and
 * Baringo's page printed KES 9.54B straight off that parse while this banner
 * called it a CRA model.
 *
 * Pass the provenance of whatever the page is showing — one county's, or the
 * whole list's. Absent (`undefined`/`null`, or an empty list) means no budget
 * figure was published, and the note then makes no claim about a budget source
 * rather than defaulting to one.
 */
export default function ModelledDataNote({
  className = '',
  budgetSource,
}: {
  className?: string;
  /** `budget.source` from /comprehensive, or the rows' `budgetSource` from a list. */
  budgetSource?: BudgetSource | Array<BudgetSource | undefined> | null;
}) {
  const { t } = useLang();

  const clauseKey = budgetProvenanceKey(budgetSource);
  const projection = clauseKey === 'counties.provenance.budget_cra' || clauseKey === 'counties.provenance.budget_mixed';
  const brief = clauseKey === 'counties.provenance.budget_cra' ? 'counties.provenance.projection'
    : clauseKey === 'counties.provenance.budget_mixed' ? 'counties.provenance.mixed_projection'
    : 'counties.provenance.missing';
  const title = t('counties.provenance.explanation');

  return (
    <div role='note' className={`flex flex-wrap items-baseline gap-x-2 text-audit-label ${className}`}>
      <span className={projection ? 'font-semibold text-signal-caution' : 'text-neutral-muted'}>{t(brief)}</span>
      <InfoSheet inline title={title} trigger={props => (
        <button {...props} type='button' className='inline-flex min-h-11 items-center gap-1 text-left font-semibold text-signal-good underline underline-offset-4'>
          {title} <span aria-hidden='true'>›</span>
        </button>
      )}>
        {clauseKey && <p>{t(clauseKey)}</p>}
        <p>{t('counties.provenance.rest')}</p>
      </InfoSheet>
    </div>
  );
}

/**
 * Which budget clause the note should carry, or null for "say nothing".
 *
 * Counties whose budget the API withheld contribute no provenance — they show
 * a dash, not a figure — so they neither pick a clause nor force the mixed
 * one. A page genuinely showing both kinds says so; asserting either single
 * source there would be wrong about the other half of the rows.
 *
 * Exported so the rule can be exercised directly — the mixed case is
 * otherwise only reachable through a partially-ingested CBIRR.
 */
export function budgetProvenanceKey(
  budgetSource: BudgetSource | Array<BudgetSource | undefined> | null | undefined
): TranslationKey | null {
  const present = (Array.isArray(budgetSource) ? budgetSource : [budgetSource]).filter(
    (s): s is 'cob_cbirr' | 'cra_model' | 'mixed' =>
      s === 'cob_cbirr' || s === 'cra_model' || s === 'mixed'
  );
  if (present.length === 0) return null;

  // A single `mixed` is an aggregate the API already resolved as spanning both
  // — the national money-flow figure over a partly-ingested CBIRR. It counts
  // as both, not as a third thing.
  const hasCbirr = present.includes('cob_cbirr') || present.includes('mixed');
  const hasModel = present.includes('cra_model') || present.includes('mixed');
  if (hasCbirr && hasModel) return 'counties.provenance.budget_mixed';
  return hasCbirr ? 'counties.provenance.budget_cbirr' : 'counties.provenance.budget_cra';
}
