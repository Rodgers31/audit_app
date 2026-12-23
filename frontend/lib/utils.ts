import { type ClassValue, clsx } from 'clsx';
import numeral from 'numeral';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(value: number): string {
  if (value >= 1e12) {
    return `KES ${numeral(value / 1e12).format('0.0')}T`;
  }
  if (value >= 1e9) {
    return `KES ${numeral(value / 1e9).format('0.0')}B`;
  }
  if (value >= 1e6) {
    return `KES ${numeral(value / 1e6).format('0.0')}M`;
  }
  return `KES ${numeral(value).format('0,0')}`;
}

/**
 * Format a raw KES amount into a short human-readable string.
 * Input: raw KES (e.g. 5_441_872_939) → "KES 5.4B"
 */
export function fmtKES(val: number): string {
  if (!val || val === 0) return 'KES 0';
  const abs = Math.abs(val);
  if (abs >= 1e12) return `KES ${(val / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `KES ${(val / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `KES ${(val / 1e6).toFixed(1)}M`;
  return `KES ${val.toLocaleString()}`;
}

/**
 * Normalise a money value from /debt/timeline or /fiscal/summary to raw KES.
 *
 * Since the stage1 3a migration those endpoints store and serve raw KES and
 * DECLARE it with a per-row `unit: "KES"` field. A pre-migration backend
 * serves bare billions with no unit field — the one legacy case this
 * converts. The decision is made on the declared unit, never by guessing a
 * value's magnitude (F5.5: undeclared units are how the homepage was once
 * wrong by 10⁹).
 */
export function toRawKES(
  value: number | null | undefined,
  unit?: string | null
): number | null {
  if (value == null || Number.isNaN(value)) return null;
  return unit === 'KES' ? value : value * 1e9;
}

/**
 * Format a **billion KES** value into a short human-readable string.
 * Input: billions (e.g. 3310 meaning KES 3.31 trillion) → "3.31T"
 *
 * ⚠ Do NOT pass raw KES to this function — use fmtKES() instead.
 */
export function fmtBillionKES(val: number): string {
  if (!val) return '—';
  if (val >= 1000) return `${(val / 1000).toFixed(2)}T`;
  return `${val.toFixed(0)}B`;
}

/**
 * Format raw KES into glossary-prose words WITHOUT the "KES" prefix:
 *   16_224_478_000_000 → "16.22 trillion"
 *   405_000_000_000    → "405 billion"
 * Callers that want "KES …" supply the prefix in their own copy.
 */
export function formatKesWords(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e12) return `${(value / 1e12).toFixed(2)} trillion`;
  if (abs >= 1e9) return `${Math.round(value / 1e9)} billion`;
  if (abs >= 1e6) return `${Math.round(value / 1e6)} million`;
  return value.toLocaleString();
}

export function formatPercentage(value: number): string {
  return `${numeral(value).format('0.0')}%`;
}

export function formatNumber(value: number): string {
  return numeral(value).format('0,0');
}
