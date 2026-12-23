import type { Lang, Translation } from '../messages';

const LEARN_MESSAGES = {
  search: { en: 'Search', sw: 'Tafuta', plain: 'Search' },
  share: { en: 'Share', sw: 'Shiriki', plain: 'Share' },
  shareArticle: { en: 'Share this article', sw: 'Shiriki kifungu hiki', plain: 'Share this article' },
  articleLink: { en: 'Article link', sw: 'Kiungo cha kifungu', plain: 'Article link' },
  articleCopy: { en: 'Copy link', sw: 'Nakili kiungo', plain: 'Copy link' },
  copied: { en: 'Link copied', sw: 'Kiungo kimenakiliwa', plain: 'Link copied' },
  articleCopyManually: { en: 'Copy the selected link using your device.', sw: 'Nakili kiungo kilichochaguliwa kwa kutumia kifaa chako.', plain: 'Use your device to copy the selected link.' },
  textVersion: { en: 'Text version', sw: 'Aina ya maandishi', plain: 'Text version' },
  source: { en: 'Authoritative text from Kenya Law (National Council for Law Reporting)', sw: 'Maandishi rasmi kutoka Kenya Law (Baraza la Kitaifa la Kuripoti Sheria)', plain: 'Authoritative text from Kenya Law (National Council for Law Reporting)' },
  article: { en: 'Art. {number}', sw: 'Kif. {number}', plain: 'Art. {number}' },
  constitutionArticle: { en: 'Article {number}', sw: 'Ibara ya {number}', plain: 'Article {number}' },
  lawBehindThis: { en: 'The law behind this', sw: 'Sheria inayohusika', plain: 'What the Constitution says' },
  backTo: { en: 'Back to Article {number}', sw: 'Rudi kwenye Kifungu cha {number}', plain: 'Back to Article {number}' },
  loading: { en: 'Loading chapter…', sw: 'Inapakia sura…', plain: 'Loading chapter…' },
  budget: { en: 'Budget', sw: 'Bajeti', plain: 'Budget' },
  debt: { en: 'National debt', sw: 'Deni la taifa', plain: 'National debt' },
  audits: { en: 'Audit findings', sw: 'Matokeo ya ukaguzi', plain: 'Audit findings' },
  quizDebtQuestion: { en: 'Of every KES 100 in government revenue, about how much goes to debt repayments?', sw: 'Kati ya kila KES 100 za mapato ya serikali, takriban kiasi gani huenda kulipa deni?', plain: 'Out of every KES 100 the government collects, about how much goes to repaying debt?' },
  quizDebtExplanation: { en: 'FY {year} debt repayments (principal and interest) are KES {service} against KES {revenue} in tax and non-tax revenue.', sw: 'Katika mwaka wa fedha {year}, malipo ya deni (deni la msingi na riba) ni KES {service} dhidi ya KES {revenue} za mapato ya kodi na yasiyo ya kodi.', plain: 'For FY {year}, the government pays back KES {service} in debt and interest out of KES {revenue} in taxes and other ordinary revenue.' },
  quizDebtActual: { en: 'FY {year} actual figures', sw: 'Takwimu halisi za mwaka wa fedha {year}', plain: 'FY {year} actual figures' },
  quizDebtPreliminary: { en: 'FY {year} preliminary figures', sw: 'Takwimu za awali za mwaka wa fedha {year}', plain: 'FY {year} early figures' },
  quizDebtApproved: { en: 'FY {year} approved budget', sw: 'Bajeti iliyoidhinishwa ya mwaka wa fedha {year}', plain: 'FY {year} approved budget' },
  quizDebtSupplementary: { en: 'FY {year} first supplementary budget', sw: 'Bajeti ya kwanza ya nyongeza ya mwaka wa fedha {year}', plain: 'FY {year} first revised budget' },
  quizDebtSeePage: { en: 'See it on the debt page', sw: 'Tazama kwenye ukurasa wa deni', plain: 'See it on the debt page' },
  quizDebtSource: { en: 'Source document', sw: 'Hati chanzo', plain: 'Source document' },
  glossarySource: { en: 'Definition source', sw: 'Chanzo cha ufafanuzi', plain: 'Definition source' },
} satisfies Record<string, Translation>;

export function learnCopy(
  lang: Lang,
  key: keyof typeof LEARN_MESSAGES,
  values: Record<string, string | number> = {},
): string {
  return LEARN_MESSAGES[key][lang].replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    String(values[name] ?? placeholder)
  );
}
