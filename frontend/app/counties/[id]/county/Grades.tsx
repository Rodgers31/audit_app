'use client';

import { TillSlip } from '@/components/kit';
import { share } from '@/lib/counties/figures';
import type { AuditGrade, MoneyGrade, MoneyPart } from '@/lib/counties/records';
import { useCountySay, type CountyWord } from './shared';

const PART: Record<MoneyPart, CountyWord> = {
  budget_absorption: 'partSpending', own_source_revenue: 'partIncome', pending_bills: 'partBills', audit_opinion: 'partVerdict',
};

export function MoneySlip({ grade }: { grade: MoneyGrade }) {
  const say = useCountySay();
  return <TillSlip title={say('moneySlip')} total={{ label: say('score'), value: grade.score.toFixed(0) }}
    lines={grade.parts.map(part => {
      const points = (part.score * part.share) / 100;
      return { label: say(PART[part.name], { most: Number.isInteger(part.share) ? part.share : part.share.toFixed(1) }), value: points ? points.toFixed(1) : '0', wrong: points === 0 };
    })} />;
}

/** Our server names each deduction for the old page. These are the same ones in the page's words. */
const LOST: readonly [RegExp, CountyWord][] = [
  [/opinion/i, 'lostVerdict'], [/^(\d+) audit finding/i, 'lostFindings'], [/^(\d+) critical/i, 'lostSerious'],
  [/recurring/i, 'lostRepeated'], [/absorption/i, 'lostSpending'],
];

export function AuditSlip({ grade }: { grade: AuditGrade }) {
  const say = useCountySay();
  const named = (label: string) => {
    for (const [known, word] of LOST) {
      const match = known.exec(label);
      if (match) return say(word, { count: match[1] ?? '' });
    }
    return label;
  };
  return <TillSlip title={say('auditSlip')} total={{ label: say('score'), value: grade.score.toFixed(0) }}
    lines={[{ label: say('start'), value: '100' }, ...grade.lost.map(({ label, points }) => ({ label: named(label), value: `−${Math.abs(points)}`, wrong: true }))]} />;
}

/** The one thing worth saying about a money score, in the order a reader would want it. */
export function moneyReason(say: ReturnType<typeof useCountySay>, county: string, grade: MoneyGrade, billsShare: number | null): string | null {
  const bills = grade.parts.find(part => part.name === 'pending_bills');
  // Only a county whose report has no figure "gave no figure".
  if (!bills) return billsShare === null && grade.parts.length === 3 ? say('noBills', { county }) : null;
  if (bills.score === 0 && billsShare !== null) return say('zeroBills', { county, percent: share(billsShare) });
  return grade.parts.length === 4 ? say('howMoney') : null;
}
