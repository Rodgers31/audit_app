import type { Translation } from '@/lib/i18n/messages';

export const accessibilityMessages = {
  title: { en: 'Accessibility statement', sw: 'Taarifa ya ufikivu', plain: 'Accessibility statement' },
  intro: {
    en: 'How to read public figures and report an accessibility problem.',
    sw: 'Jinsi ya kusoma takwimu za umma na kutuarifu kuhusu tatizo la ufikivu.',
    plain: 'How to read the figures and tell us if something is hard to use.',
  },
  draft: { en: 'Draft for review', sw: 'Rasimu ya kukaguliwa', plain: 'Draft for review' },
  charts: { en: 'Reading charts and reports', sw: 'Kusoma chati na ripoti', plain: 'Read charts and reports' },
  alternative: {
    en: 'Where a chart offers “{table}”, open it to read the figures in a table. Some linked government reports are scans and can be difficult to read with a screen reader.',
    sw: 'Chati ikiwa na chaguo la “{table}”, lifungue ili kusoma takwimu kwenye jedwali. Baadhi ya ripoti za serikali kwenye viungo ni nakala zilizochanganuliwa ambazo zinaweza kuwa ngumu kusoma kwa kisomaji skrini.',
    plain: 'If a chart has a “{table}” option, use it to see the numbers in a table. Some government reports are scanned pages that a screen reader may struggle to read.',
  },
  checks: { en: 'What we check', sw: 'Mambo tunayokagua', plain: 'What we check' },
  testing: {
    en: 'Our target is WCAG 2.1 Level AA. We run automated checks on selected public pages. We’re still testing keyboard and screen-reader access across the site.',
    sw: 'Lengo letu ni kufikia kiwango cha AA cha WCAG 2.1. Tunatumia zana za kiotomatiki kukagua baadhi ya kurasa za umma. Bado tunajaribu matumizi ya kibodi na visomaji skrini kote kwenye tovuti.',
    plain: 'We aim to meet WCAG 2.1 Level AA. We use tools to check some public pages. We are still checking how the site works with a keyboard and a screen reader.',
  },
  report: { en: 'Report an accessibility problem', sw: 'Ripoti tatizo la ufikivu', plain: 'Tell us about an accessibility problem' },
  details: {
    en: 'Tell us which page or report you were using and what you were trying to do. If you know, include the browser, device or assistive technology you used.',
    sw: 'Tuambie ukurasa au ripoti uliyokuwa ukitumia na ulichokuwa ukijaribu kufanya. Ukiweza, taja kivinjari, kifaa au teknolojia saidizi uliyotumia.',
    plain: 'Tell us which page or report you were using and what you wanted to do. If you know, tell us which browser, device or accessibility tool you used.',
  },
} as const satisfies Record<string, Translation>;
