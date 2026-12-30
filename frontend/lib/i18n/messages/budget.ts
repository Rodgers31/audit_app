import type { Translation } from '../messages';

export const budgetMessages = {
  'budget.history.actual': { en: 'Actual', sw: 'Halisi', plain: 'Actual' },
  'budget.history.preliminary': { en: 'Preliminary', sw: 'Awali', plain: 'Early figure' },
  'budget.history.supplementary': { en: 'Supplementary I', sw: 'Nyongeza ya kwanza', plain: 'First revised budget' },
  'budget.history.unconfirmed': { en: 'Basis unconfirmed', sw: 'Aina ya takwimu haijathibitishwa', plain: 'Type of figure not confirmed' },
  'budget.enacted_equitable_share': {
    en: 'The enacted equitable share for all counties in {period} is {amount}.',
    sw: 'Mgao wa haki uliowekwa na sheria kwa kaunti zote katika {period} ni {amount}.',
    plain: 'The law sets aside {amount} for all counties’ equitable share in {period}.',
  },
  'budget.enacted_equitable_share_page': { en: 'PDF p. {page}', sw: 'Ukurasa wa PDF {page}', plain: 'PDF page {page}' },
} as const satisfies Record<string, Translation>;
