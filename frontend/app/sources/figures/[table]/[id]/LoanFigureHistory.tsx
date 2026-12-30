import type { Lang } from '@/lib/i18n/messages';
import { evidenceUrl, type FigureQualification } from '@/lib/evidence/qualification';
import { loanHistoryCopy } from './messages';

export type LoanFigureReport = {
  observations: {
    amount_kes: string;
    reported_amount: string;
    reported_unit: 'million_KES' | 'billion_KES';
    precision_kes: string;
    coverage: 'kenya_national_domestic_treasury_bonds';
    document: string;
    acquired_at: string;
    qualification: FigureQualification;
  }[];
  selected_observation: number | null;
  selection_reason: 'matches_stored_balance_and_document' |
    'no_verified_observation_matches_stored_balance_and_document' |
    'multiple_verified_observations_match_stored_balance';
  comparison: {
    status: 'unavailable' | 'agreement' | 'difference';
    reason?: string;
    period: string | null;
    period_basis: 'selected_reporting_period' | 'latest_verified_reporting_period' | null;
    observation_indices: number[];
    precision_kes: string | null;
    difference_kes: string | null;
  };
};

type VerifiedObservation = {
  amount: string;
  reported: string;
  period: string;
  document: string;
  publisher: string;
  source: string;
  digest: string;
  page: number;
  table: string;
  cell: string;
  qualification: FigureQualification;
};

function decimal(value: unknown, lang: Lang, trimZeros = false): string | undefined {
  if (typeof value !== 'string' || !/^\d{1,25}(?:\.\d{1,9})?$/.test(value)) return undefined;
  const [whole, fraction] = value.split('.');
  const decimals = trimZeros ? fraction?.replace(/0+$/, '') : fraction;
  return new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE').format(BigInt(whole)) +
    (decimals ? `.${decimals}` : '');
}

function verifiedObservation(raw: LoanFigureReport['observations'][number], lang: Lang): VerifiedObservation | null {
  const proof = raw?.qualification;
  const identity = proof?.identity;
  const location = proof?.locator;
  const href = evidenceUrl(proof?.source_url);
  const amount = decimal(raw?.amount_kes, lang, true);
  const reported = decimal(raw?.reported_amount, lang);
  const period = identity?.period;
  if (
    raw?.coverage !== 'kenya_national_domestic_treasury_bonds' || !amount || !reported ||
    (raw.reported_unit !== 'billion_KES' && raw.reported_unit !== 'million_KES') ||
    !proof || proof.status !== 'verified' || proof.source_kind !== 'pdf' ||
    !proof.document_bytes_checked || !proof.value_checked || !href?.startsWith('https://') ||
    typeof proof.receipt_id !== 'number' || !Number.isInteger(proof.receipt_id) || proof.receipt_id < 1 ||
    typeof proof.source_document_id !== 'number' || !Number.isInteger(proof.source_document_id) || proof.source_document_id < 1 ||
    typeof proof.digest !== 'string' || !/^[0-9a-f]{64}$/.test(proof.digest) ||
    !identity || !period || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(period) ||
    identity.measure !== 'outstanding' || identity.unit !== 'KES' || identity.basis !== 'actual' ||
    identity.geography !== 'KEN' || identity.dimensions?.lender !== 'Domestic Treasury Bonds' ||
    identity.dimensions?.debt_category !== 'domestic_bonds' ||
    !location || typeof location.page !== 'number' || !Number.isInteger(location.page) || location.page < 1 ||
    typeof location.table !== 'string' || typeof location.cell !== 'string' ||
    typeof raw.document !== 'string' || !raw.document.trim() || typeof proof.publisher !== 'string' || !proof.publisher.trim()
  ) return null;
  const source = new URL(href);
  source.hash = `page=${location.page}`;
  const copy = loanHistoryCopy[lang];
  const periodLabel = new Intl.DateTimeFormat(lang === 'sw' ? 'sw-KE' : 'en-KE', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(`${period}-01T00:00:00Z`));
  return {
    amount: `KES ${amount}`,
    reported: `KES ${reported} ${raw.reported_unit === 'million_KES' ? copy.million : copy.billion}`,
    period: periodLabel, document: raw.document, publisher: proof.publisher, source: source.href,
    digest: proof.digest, page: location.page, table: location.table, cell: location.cell, qualification: proof,
  };
}

export function selectedLoanObservation(report: LoanFigureReport | null | undefined, lang: Lang) {
  if (!report || !Array.isArray(report.observations) || report.selection_reason !== 'matches_stored_balance_and_document' ||
      typeof report.selected_observation !== 'number' || !Number.isInteger(report.selected_observation) ||
      report.selected_observation < 0) return null;
  return verifiedObservation(report.observations[report.selected_observation], lang);
}

function ObservationCard({ observation, lang }: { observation: VerifiedObservation; lang: Lang }) {
  const copy = loanHistoryCopy[lang];
  return (
    <article className='audit-panel min-w-0 space-y-1 p-3'>
      <h3 className='font-semibold'>{observation.publisher} · {observation.period}</h3>
      <p className='break-words text-lg font-semibold tabular-nums'>{observation.reported}</p>
      <p className='text-neutral-muted'>{observation.table} · {copy.page.replace('{page}', String(observation.page))}</p>
      <p className='text-neutral-muted'>{observation.cell}</p>
      <a href={observation.source} className='audit-receipt break-words'>{observation.document}</a>
    </article>
  );
}

export default function LoanFigureHistory({ report, lang }: { report: LoanFigureReport; lang: Lang }) {
  const copy = loanHistoryCopy[lang];
  const observations = Array.isArray(report.observations) ? report.observations.map(value => verifiedObservation(value, lang)) : [];
  const claim = report.comparison;
  const indices = Array.isArray(claim?.observation_indices) ? claim.observation_indices : [];
  const [left, right] = indices.map(index => observations[index]);
  const precision = decimal(claim?.precision_kes, lang, true);
  const difference = decimal(claim?.difference_kes, lang, true);
  const comparison =
    left && right && indices.length === 2 && left.digest !== right.digest && left.source !== right.source &&
    left.qualification.identity.period === claim.period && right.qualification.identity.period === claim.period &&
    left.qualification.identity.entity_id === right.qualification.identity.entity_id &&
    precision && precision !== '0' &&
    (claim.period_basis === 'selected_reporting_period' || claim.period_basis === 'latest_verified_reporting_period') &&
    (claim.status === 'agreement' && claim.difference_kes == null ||
      claim.status === 'difference' && difference && difference !== '0');
  const history = observations.filter((observation, index): observation is VerifiedObservation =>
    !!observation && (!comparison || !indices.includes(index)));
  const selected = selectedLoanObservation(report, lang);
  return (
    <div className='space-y-4'>
      <p className='text-neutral-muted'>{selected ? copy.selected
        : report.selection_reason === 'multiple_verified_observations_match_stored_balance' ? copy.multipleMatches : copy.unmatched}</p>
      {comparison ? (
        <section aria-labelledby='loan-source-comparison-title' className='space-y-2'>
          <h2 id='loan-source-comparison-title' className='font-semibold'>{copy.comparison}</h2>
          <p>{copy.coverage}</p>
          <div className='grid gap-3 sm:grid-cols-2'>
            <ObservationCard observation={left} lang={lang} />
            <ObservationCard observation={right} lang={lang} />
          </div>
          <p>{claim.status === 'agreement' ? copy.agree : copy.difference.replace('{amount}', `KES ${difference}`)}
            {' '}{copy.precision.replace('{amount}', `KES ${precision}`)}</p>
          <p className='text-neutral-muted'>{claim.period_basis === 'selected_reporting_period'
            ? copy.compareSelectedPeriod : copy.compareLatestPeriod}</p>
        </section>
      ) : (
        <section aria-labelledby='loan-source-comparison-title' className='audit-panel space-y-1 p-3'>
          <h2 id='loan-source-comparison-title' className='font-semibold'>{copy.unavailable}</h2>
          <p className='text-neutral-muted'>{claim?.reason === 'ambiguous_same_period_sources' ? copy.ambiguousPair : copy.noPair}</p>
        </section>
      )}
      {history.length > 0 && (
        <section aria-labelledby='loan-reference-history-title' className='space-y-2'>
          <h2 id='loan-reference-history-title' className='font-semibold'>{copy.history}</h2>
          {!comparison && <p>{copy.coverage}</p>}
          <div className='grid gap-3 sm:grid-cols-2'>
            {history.map(observation => <ObservationCard
              key={`${observation.qualification.receipt_id}:${observation.period}:${observation.cell}`}
              observation={observation} lang={lang} />)}
          </div>
        </section>
      )}
    </div>
  );
}
