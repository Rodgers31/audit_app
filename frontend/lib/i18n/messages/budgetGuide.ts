import { say } from './learnHome';

/** "Follow this year's budget". Every figure is in data/learnFigures.ts with its report and page. */
export const BUDGET_GUIDE = {
  title: say('Follow this year’s budget', 'Fuatilia bajeti ya mwaka huu'),
  line: say('Five short steps, with the real figures for 2026/27.', 'Hatua tano fupi, zenye takwimu halisi za 2026/27.'),
  metadata: 'Five short steps through Kenya’s budget for 2026/27: what the government plans to spend, what taxes cover, what it borrows, what counties get and who checks.',

  treasury: say('Treasury budget summary', 'Muhtasari wa bajeti wa Hazina'),
  bulletin: say('Treasury debt bulletin', 'Taarifa ya deni ya Hazina'),
  bulletinDate: say('September 2026', 'Septemba 2026'),
  auditor: say('Auditor-General', 'Mkaguzi Mkuu'),

  interest: say('Interest on debt', 'Riba ya deni'),
  running: say('Salaries and running costs', 'Mishahara na gharama za uendeshaji'),
  development: say('Development', 'Maendeleo'),
  counties: say('Counties', 'Kaunti'),
  taxes: say('Taxes', 'Kodi'),
  fees: say('Ministry fees', 'Ada za wizara'),
  other: say('Other', 'Nyingine'),
  missing: say('Still missing', 'Bado zinakosekana'),
  borrowing: say('New borrowing', 'Mikopo mipya'),
  stays: say('Stays with the national government', 'Zinabaki na serikali ya kitaifa'),
  toCounties: say('Goes to counties', 'Zinaenda kwa kaunti'),

  spendTitle: say('The government plans what to spend', 'Serikali hupanga itakachotumia'),
  spendFigure: say('KES 4.79 trillion', 'KES trilioni 4.79'),
  spendCaption: say('planned for 2026/27', 'zimepangwa kwa 2026/27'),
  spendText: say('Think of it as one 100-shilling note, torn into four. The first piece, 26 shillings, pays interest on old loans before anything else.', 'Fikiria ni noti moja ya shilingi 100, iliyoraruliwa vipande vinne. Kipande cha kwanza, shilingi 26, hulipa riba ya mikopo ya zamani kabla ya kitu kingine chochote.'),
  spendLink: say('See the whole budget', 'Ona bajeti yote'),

  taxTitle: say('Taxes and fees don’t cover it', 'Kodi na ada hazitoshi'),
  taxFigure: say('77 of every 100', '77 kati ya kila 100'),
  taxCaption: say('come from taxes, fees and other income', 'hutokana na kodi, ada na mapato mengine'),
  taxText: say('You pay part of this when you earn, when you shop and when you buy fuel or airtime. It still leaves a hole of 23 shillings.', 'Wewe hulipa sehemu ya pesa hizi unapopata mapato, unaponunua bidhaa na unaponunua mafuta au muda wa maongezi. Bado kunabaki pengo la shilingi 23.'),
  taxLink: say('See which taxes bring in the most', 'Ona kodi zinazoleta pesa nyingi zaidi'),

  borrowTitle: say('The government borrows to fill the hole', 'Serikali hukopa ili kuziba pengo'),
  borrowFigure: say('KES 1.11 trillion', 'KES trilioni 1.11'),
  borrowCaption: say('of new borrowing this year', 'za mikopo mipya mwaka huu'),
  borrowText: say('It is added to the KES 13.53 trillion Kenya already owes. More debt means more interest to pay next year.', 'Zinaongezwa kwa KES trilioni 13.53 ambazo Kenya tayari inadaiwa. Deni zaidi linamaanisha riba zaidi ya kulipa mwaka ujao.'),
  borrowLink: say('See who Kenya owes', 'Ona Kenya inadaiwa na nani'),

  countyTitle: say('Some of it goes to your county', 'Sehemu yake huenda kwa kaunti yako'),
  countyFigure: say('KES 496 billion', 'KES bilioni 496'),
  countyCaption: say('shared by 47 counties', 'zinagawanywa kati ya kaunti 47'),
  countyText: say('Each county then makes its own budget, and adds the money it raises itself.', 'Kila kaunti kisha hutengeneza bajeti yake, na kuongeza pesa inazokusanya yenyewe.'),
  countyLink: say('Find your county', 'Tafuta kaunti yako'),

  auditTitle: say('Then the auditor checks what happened', 'Kisha mkaguzi hukagua kilichotokea'),
  auditText: say('When the year is over, the Auditor-General checks whether the money was used properly, and gives each set of accounts a verdict.', 'Mwaka ukiisha, Mkaguzi Mkuu hukagua kama pesa zilitumika ipasavyo, na kutoa uamuzi kuhusu kila hesabu.'),
  auditWait: say('That takes time. The newest verdicts are for 2024/25.', 'Hilo huchukua muda. Maamuzi ya karibuni zaidi ni ya 2024/25.'),
  auditLink: say('See what the auditor found', 'Ona alichopata mkaguzi'),

  next: say('Next guide', 'Mwongozo unaofuata'),
} as const;
