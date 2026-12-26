/**
 * Amounts the way the approved pages write them: KES 1.76B, KES 672.5M.
 * A missing amount stays missing. It never becomes 0.
 */
/** Unit, letter, decimals, and the size from which the smaller unit would round up to 1,000. */
const UNITS = [
  [1e12, 'T', 2, 999.995e9],
  [1e9, 'B', 2, 999.95e6],
  [1e6, 'M', 1, 999_999.5],
] as const;

export function shortAmount(kes: number | null | undefined): string | null {
  if (typeof kes !== 'number' || !Number.isFinite(kes)) return null;
  const sign = kes < 0 ? '−' : '';
  const size = Math.abs(kes);
  for (const [unit, letter, digits, from] of UNITS) {
    if (size >= from) return `${sign}${(size / unit).toFixed(digits)}${letter}`;
  }
  return `${sign}${Math.round(size).toLocaleString('en-KE')}`;
}

export function kesAmount(kes: number | null | undefined): string | null {
  const short = shortAmount(kes);
  return short === null ? null : `KES ${short}`;
}

/** The report's address, opened at a page when we know it. */
export function reportHref(url: string | null | undefined, page?: number | null): string | null {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  const clean = url.split('#')[0];
  return typeof page === 'number' && Number.isInteger(page) && page > 0 ? `${clean}#page=${page}` : clean;
}
