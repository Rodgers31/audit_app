import type { Lang } from '@/lib/i18n/messages';

export interface ChangedFigure {
  what: Record<Lang, string>;
  change: Record<Lang, string>;
  /** The day the right figure went live, such as 2026-12-22. Null keeps the entry off the page. */
  live: string | null;
}

const same = (en: string, sw: string) => ({ en, sw, plain: en });

/**
 * Figures AuditGava showed and then changed, newest first. An entry shows only
 * once `live` has a date. Add the date in the release that changes the figure,
 * so this page never says "Now 61" while the site still says 9.
 */
export const CHANGED_FIGURES: readonly ChangedFigure[] = [
  {
    what: same('Government bonds to be paid back in 2028', 'Hati fungani za serikali za kulipwa mwaka wa 2028'),
    change: same('Was KES 275 billion, from a list with bonds missing. Now KES 520 billion.', 'Ilikuwa KES bilioni 275, kutoka orodha iliyokosa baadhi ya hati. Sasa ni KES bilioni 520.'),
    live: null,
  },
  {
    what: same('National audit verdicts', 'Maamuzi ya ukaguzi wa kitaifa'),
    change: same('Was 9 accounts with problems. Now 61 of 362.', 'Zilikuwa hesabu 9 zenye matatizo. Sasa ni 61 kati ya 362.'),
    live: null,
  },
  {
    what: same('County health budgets', 'Bajeti za afya za kaunti'),
    change: same('Removed. They were estimates, not published figures.', 'Zimeondolewa. Zilikuwa makadirio, si takwimu zilizochapishwa.'),
    live: null,
  },
];
