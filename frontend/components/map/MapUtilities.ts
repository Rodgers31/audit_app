/**
 * MapUtilities – colour helpers, name matching, legend data
 * Uses the gov-* design-token palette for visual consistency.
 */

import { countyBudget, countyDebt } from '@/lib/countyFigures';
import { County } from '@/types';

/* ────────────────── name matching ────────────────── */

export const getCountyByName = (geoCountyName: string, counties: County[]): County | undefined => {
  if (!counties || counties.length === 0) return undefined;

  const normalize = (s: string) =>
    s
      .toLowerCase()
      .replace(/county/g, '')
      .replace(/[^a-z]/g, '')
      .trim();

  const aliases: Record<string, string> = {
    elgeyomarakwet: 'elgeyomarakwet',
    thika: 'kiambu',
    eldoret: 'uasingishu',
    mombasa: 'mombasa',
    nairobi: 'nairobi',
  };

  const normalizedGeoName = aliases[normalize(geoCountyName)] || normalize(geoCountyName);

  return counties.find((c) => {
    const n = normalize(c.name);
    return (
      n === normalizedGeoName || normalizedGeoName.includes(n) || n.includes(normalizedGeoName)
    );
  });
};

/* ────────────────── audit colour palette (gov tokens) ────────────────── */

const AUDIT_PALETTE = {
  clean: { base: '#4A7C5C', hover: '#3d6a4e', active: '#1B3A2A', muted: '#b5d4bf' },
  qualified: { base: '#D9A441', hover: '#c49338', active: '#a87a24', muted: '#edd5a2' },
  adverse: { base: '#C94A4A', hover: '#b03d3d', active: '#8f2e2e', muted: '#e8b3b3' },
  disclaimer: { base: '#7c5cbf', hover: '#6a4aad', active: '#573d94', muted: '#c4b5e0' },
  pending: { base: '#c3cdd5', hover: '#a9b6c0', active: '#7f909d', muted: '#dfe5ea' },
};

export const mapOpinion = (county?: County): keyof typeof AUDIT_PALETTE =>
  county?.publishedAuditOpinion ?? 'pending';

/* ────────────────── county fill colour ────────────────── */

const paletteFor = (county?: County) => AUDIT_PALETTE[mapOpinion(county)];

/** Visual state a county can be in, resolved by the caller. */
export interface CountyFillState {
  isSelected: boolean;
  /** Auto-rotate target while nothing is selected or hovered. */
  isAutoActive: boolean;
  isHovered: boolean;
  visualMode: 'focus' | 'overview';
}

/**
 * Fill colour for an already-resolved county. Takes the County object
 * (not the geo name) so callers can resolve name→county once per data
 * change instead of re-running the regex-normalising linear scan in
 * getCountyByName for all 47 geographies on every render.
 */
export const getCountyFill = (county: County | undefined, state: CountyFillState): string => {
  if (!county) return AUDIT_PALETTE.pending.base;
  const pal = paletteFor(county);

  // Selected or auto-rotating county — deepest shade. Hover anywhere
  // suppresses the auto-rotate shade (caller clears isAutoActive) so we
  // never have two counties reading as "active" at once.
  if (state.isSelected || state.isAutoActive) return pal.active;

  // Hovered county — mid shade
  if (state.isHovered) return pal.hover;

  // Focus mode — muted tint for non-active
  if (state.visualMode === 'focus') return pal.muted;

  // Overview mode — base audit colour
  return pal.base;
};

/** Hover fill for an already-resolved county (used in Geography hover style) */
export const getCountyHoverFill = (county: County | undefined): string =>
  paletteFor(county).hover;

/* ────────────────── helpers ────────────────── */

/**
 * Debt as a percentage of budget, or `null` when either figure is absent.
 *
 * Withholding is the point. `(county.debt || 0) / county.budget` reported a
 * confident "0.0%" for a county whose debt the API never published, which
 * reads as "this county owes nothing" — a claim the source never made. A
 * caller that cannot render "—" should not call this at all.
 *
 * A genuine 0 debt against a published budget still returns 0: that is a
 * figure, not an absence.
 */
export const countyDebtRatio = (county: County): number | null => {
  const debt = countyDebt(county);
  const budget = countyBudget(county);
  if (debt == null || budget == null || budget <= 0) return null;
  return (debt / budget) * 100;
};

/**
 * Budget minus what the county received, or `null` when either is absent.
 *
 * The tooltip renders a "Funding gap" alert whenever this is positive, so an
 * absent `moneyReceived` treated as 0 accused every such county of having
 * received none of its entire budget. The subtraction is only meaningful when
 * both sides were actually published.
 */
export const countyFundingGap = (county: County): number | null => {
  const budget = countyBudget(county);
  const received = county.moneyReceived;
  if (budget == null || received == null) return null;
  return budget - received;
};

export const getFinancialTrend = (
  county: County
): 'excellent' | 'good' | 'fair' | 'poor' | 'unknown' => {
  const utilization = county.budgetUtilization;
  const debtRatio = countyDebtRatio(county);

  // A trend is a judgement about a county, so it needs both inputs to have
  // been published. Grading on figures nobody reported put counties in a
  // bucket they had not earned in either direction: an absent execution rate
  // read as 0% and sank the county to "poor", while an absent debt figure
  // read as debt-free and lifted it to "excellent".
  if (utilization == null || debtRatio == null) return 'unknown';

  if (utilization > 90 && debtRatio < 30) return 'excellent';
  if (utilization > 80 && debtRatio < 50) return 'good';
  if (utilization > 70) return 'fair';
  return 'poor';
};

/* ────────────────── legend items (for header bar) ────────────────── */

/** Keep the legend and the map bound to the same report status colors. */
export const LEGEND_ITEMS = (['clean', 'qualified', 'adverse', 'disclaimer', 'pending'] as const)
  .map(opinion => ({ labelKey: `home.map.legend.${opinion}` as const, color: AUDIT_PALETTE[opinion].base }));
