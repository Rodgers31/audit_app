import type { ReactNode } from 'react';
import { Swatch, type NotePiece } from '@/components/kit';
import styles from './MoneyParts.module.css';

/** One part of a note. With no tone it is money that never came, so it is drawn as a gap. */
export interface MoneyPart { label: string; kes: number; tone?: NotePiece['tone'] }

export const InAndOutGrid = ({ children }: { children: ReactNode }) => <div className={styles.inAndOut}>{children}</div>;

/** A torn or taped note with each of its parts written out under it. */
export const MoneyParts = ({ title, picture, parts, figure, value }: {
  title: string; picture: ReactNode; parts: readonly MoneyPart[];
  /** The short figure, as it is on the note */
  figure: (kes: number) => string;
  /** The amount in full. "KES" is written before it where there is room. */
  value: (kes: number) => string;
}) => (
  <div className={styles.parts}>
    <h3>{title}</h3>
    {picture}
    {parts.length > 0 && <ul>{parts.map(({ label, kes, tone }) => (
      <li key={label}><Swatch tone={tone} dashed={!tone} /><b>{figure(kes)}</b><span>{label}</span><strong><i>KES </i>{value(kes)}</strong></li>
    ))}</ul>}
  </div>
);
