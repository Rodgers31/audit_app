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
 * so this page never says "Now 2033" while the site still says 2028.
 */
export const CHANGED_FIGURES: readonly ChangedFigure[] = [
  {
    what: same('National audit verdicts', 'Maamuzi ya ukaguzi wa kitaifa'),
    change: same('Was 9 accounts with problems. Now 61 of 362.', 'Zilikuwa hesabu 9 zenye matatizo. Sasa ni 61 kati ya 362.'),
    live: null,
  },
  {
    what: same('Bonds falling due', 'Hati fungani zinazoiva'),
    change: same('Was 2028 as the peak. Now 2033.', 'Kilele kilikuwa 2028. Sasa ni 2033.'),
    live: null,
  },
  {
    what: same('County health budgets', 'Bajeti za afya za kaunti'),
    change: same('Removed. They were estimates, not published figures.', 'Zimeondolewa. Zilikuwa makadirio, si takwimu zilizochapishwa.'),
    live: null,
  },
];
