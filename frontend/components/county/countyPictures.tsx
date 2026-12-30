'use client';

import type { CSSProperties } from 'react';
import { COUNTY_SHAPES } from '@/components/kit/countyShapes';
import { SmallNotes } from '@/components/kit';
import { HEAVY_BILLS } from '@/lib/counties/figures';
import styles from './countyPictures.module.css';

/** Findings as one bar: the serious ones are the red part. `most` is the longest bar beside it. */
export function FindingsBar({ serious, total, most, label }: { serious: number; total: number; most: number; label: string }) {
  const part = (value: number) => `${((value / Math.max(1, most)) * 100).toFixed(1)}%`;
  return (
    <div role='img' aria-label={label} className={styles.findings}>
      <i style={{ width: part(total) }} /><i data-serious='' style={{ width: part(serious) }} />
    </div>
  );
}

/** Unpaid bills as tally marks. One mark is 5% of a year's budget, and there is room for 200%. */
export function BillMarks({ percent, label }: { percent: number; label: string }) {
  const marks = Math.min(40, Math.max(1, Math.round(percent / 5)));
  const tone = percent > HEAVY_BILLS ? 'red' : percent >= 10 ? 'amber' : 'grey';
  return (
    <div role='img' aria-label={label} className={styles.marks} data-tone={tone}>
      {Array.from({ length: marks }, (_, i) => <i key={i} />)}
    </div>
  );
}

/** A county's budget for each person. One note is KES 1,000. */
export const PersonNotes = ({ kes, label, perRow = 20 }: { kes: number; label: string; perRow?: number }) =>
  <SmallNotes value={kes} each={1000} perRow={perRow} label={label} noteWidth={26} noteHeight={19} />;

/** The county's outline, as a small picture beside its name. */
export function CountyOutline({ id, size = 44 }: { id: string; size?: number }) {
  const county = COUNTY_SHAPES.find(shape => shape.id === id);
  if (!county) return null;
  const [left, top, right, bottom] = county.box;
  const room = Math.max(right - left, bottom - top) * 0.06;
  return (
    <svg className={styles.outline} style={{ '--size': `${size}px` } as CSSProperties} aria-hidden='true' focusable='false'
      viewBox={[left - room, top - room, right - left + 2 * room, bottom - top + 2 * room].map(value => value.toFixed(1)).join(' ')}>
      <path d={county.shape} fill='currentColor' />
    </svg>
  );
}
