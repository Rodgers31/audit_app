import type { Translation } from '@/lib/i18n/messages';
import { same } from '@/lib/i18n/words';

/** The day the statement was last changed. */
export const STATEMENT_DATE = '2026-12-23';

export const accessibilityMessages = {
  title: same('Accessibility statement', 'Taarifa ya ufikivu'),
  intro: same('How to read the figures, and how to tell us if something is hard to use.', 'Jinsi ya kusoma takwimu, na jinsi ya kutuambia ikiwa kitu ni kigumu kutumia.'),
  updated: same('Last updated {date}', 'Ilisasishwa mwisho {date}'),
  charts: same('Reading charts and reports', 'Kusoma chati na ripoti'),
  alternative: same(
    'If a chart has a “{table}” button, use it to see the numbers in a table. Some government reports are scanned pages that a screen reader may struggle to read.',
    'Chati ikiwa na kitufe cha “{table}”, kitumie kuona nambari kwenye jedwali. Baadhi ya ripoti za serikali ni kurasa zilizochanganuliwa ambazo kisoma skrini kinaweza kushindwa kuzisoma vizuri.',
  ),
  checks: same('What we check', 'Mambo tunayokagua'),
  testing: same(
    'We aim to meet WCAG 2.1 Level AA. We use tools to check some public pages. We are still checking how the whole site works with a keyboard and a screen reader.',
    'Lengo letu ni kufikia kiwango cha AA cha WCAG 2.1. Tunatumia zana kukagua baadhi ya kurasa za umma. Bado tunakagua jinsi tovuti yote inavyofanya kazi kwa kibodi na kisoma skrini.',
  ),
  report: same('Report an accessibility problem', 'Ripoti tatizo la ufikivu'),
  details: same(
    'Tell us which page or report you were using and what you wanted to do. If you know, tell us which browser, device or accessibility tool you used.',
    'Tuambie ukurasa au ripoti uliyokuwa ukitumia na ulichotaka kufanya. Ukijua, tuambie kivinjari, kifaa au zana ya ufikivu uliyotumia.',
  ),
} as const satisfies Record<string, Translation>;
