import type { Lang, Translation } from '../messages';

const LEARN_MESSAGES = {
  search: { en: 'Search', sw: 'Tafuta', plain: 'Search' },
  share: { en: 'Share', sw: 'Shiriki', plain: 'Share' },
  shareArticle: { en: 'Share this article', sw: 'Shiriki ibara hii', plain: 'Share this article' },
  articleLink: { en: 'Article link', sw: 'Kiungo cha ibara', plain: 'Article link' },
  articleCopy: { en: 'Copy link', sw: 'Nakili kiungo', plain: 'Copy link' },
  copied: { en: 'Link copied', sw: 'Kiungo kimenakiliwa', plain: 'Link copied' },
  articleCopyManually: { en: 'Use your device to copy the selected link.', sw: 'Nakili kiungo kilichochaguliwa kwa kutumia kifaa chako.', plain: 'Use your device to copy the selected link.' },
  textVersion: { en: 'Text version', sw: 'Aina ya maandishi', plain: 'Text version' },
  source: { en: 'Authoritative text from Kenya Law (National Council for Law Reporting)', sw: 'Maandishi rasmi kutoka Kenya Law (Baraza la Kitaifa la Kuripoti Sheria)', plain: 'Authoritative text from Kenya Law (National Council for Law Reporting)' },
  article: { en: 'Art. {number}', sw: 'Ibara {number}', plain: 'Art. {number}' },
  constitutionArticle: { en: 'Article {number}', sw: 'Ibara ya {number}', plain: 'Article {number}' },
  lawBehindThis: { en: 'What the Constitution says', sw: 'Katiba inasema nini', plain: 'What the Constitution says' },
  backTo: { en: 'Back to Article {number}', sw: 'Rudi kwenye Ibara ya {number}', plain: 'Back to Article {number}' },
  loading: { en: 'Loading chapter…', sw: 'Inapakia sura…', plain: 'Loading chapter…' },
  budget: { en: 'Budget', sw: 'Bajeti', plain: 'Budget' },
  debt: { en: 'National debt', sw: 'Deni la taifa', plain: 'National debt' },
  audits: { en: 'Audit findings', sw: 'Hoja za ukaguzi', plain: 'Audit findings' },
  quizDebtQuestion: { en: 'Out of every KES 100 the government collects, about how much goes to repaying debt?', sw: 'Kati ya kila KES 100 za mapato ya serikali, takriban kiasi gani huenda kulipa deni?', plain: 'Out of every KES 100 the government collects, about how much goes to repaying debt?' },
  quizDebtExplanation: { en: 'In {year}, KES {service} goes to repaying debt and interest, out of KES {revenue} in taxes and other income.', sw: 'Mwaka wa {year}, KES {service} zinalipa deni na riba, kati ya KES {revenue} za kodi na mapato mengine.', plain: 'In {year}, KES {service} goes to repaying debt and interest, out of KES {revenue} in taxes and other income.' },
  quizDebtActual: { en: '{year}, actual figures', sw: '{year}, takwimu halisi', plain: '{year}, actual figures' },
  quizDebtPreliminary: { en: '{year}, early figures', sw: '{year}, takwimu za awali', plain: '{year}, early figures' },
  quizDebtApproved: { en: '{year}, approved budget', sw: '{year}, bajeti iliyoidhinishwa', plain: '{year}, approved budget' },
  quizDebtSupplementary: { en: '{year}, first change to the budget', sw: '{year}, badiliko la kwanza la bajeti', plain: '{year}, first change to the budget' },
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
