import { say } from './learnHome';

/** "How your county gets its money". Every figure is in data/learnFigures.ts with its report and page. */
export const COUNTY_GUIDE = {
  title: say('How your county gets its money', 'Jinsi kaunti yako inavyopata pesa'),
  line: say('Four short steps, using Nairobi as the example.', 'Hatua nne fupi, kwa kutumia mfano wa Nairobi.'),
  metadata: 'Four short steps, using Nairobi as the example: how counties share national taxes, what they raise themselves and what they spend.',

  controller: say('Controller of Budget', 'Mdhibiti wa Bajeti'),

  shareTitle: say('Parliament sets one amount for all counties', 'Bunge huweka kiasi kimoja kwa kaunti zote'),
  sharePicture: say('One note: KES 420 billion for all counties', 'Noti moja: KES bilioni 420 kwa kaunti zote'),
  shareFigure: say('KES 420 billion', 'KES bilioni 420'),
  shareCaption: say('for all 47 counties in 2026/27', 'kwa kaunti zote 47 mwaka wa 2026/27'),
  shareText: say('By law it can’t be less than 15 of every 100 shillings the national government collects, going by older accounts that have been audited.', 'Kwa sheria, haziwezi kuwa chini ya shilingi 15 kati ya kila 100 ambazo serikali ya kitaifa hukusanya, kwa kufuata hesabu za zamani zilizokaguliwa.'),
  shareLink: say('See the national budget', 'Ona bajeti ya kitaifa'),

  splitTitle: say('It is split between the 47 counties', 'Zinagawanywa kati ya kaunti 47'),
  splitFigure: say('KES 21.4 billion', 'KES bilioni 21.4'),
  splitCaption: say('went to Nairobi, the biggest share, in 2025/26', 'zilienda Nairobi, mgao mkubwa zaidi, mwaka wa 2025/26'),
  splitText: say('Each box is one county. A bigger box is a bigger share. Parliament agrees how to split it.', 'Kila kisanduku ni kaunti moja. Kisanduku kikubwa ni mgao mkubwa. Bunge hukubaliana jinsi ya kuzigawa.'),
  splitLink: say('Find your county', 'Tafuta kaunti yako'),
  splitPicture: say('What each county got in 2025/26, in billions of shillings', 'Kiasi ambacho kila kaunti ilipata mwaka wa 2025/26, kwa mabilioni ya shilingi'),
  billions: say('{amount}B', 'B {amount}'),

  raiseTitle: say('The county raises the rest itself', 'Kaunti hukusanya zinazobaki yenyewe'),
  fromTaxes: say('From national taxes', 'Kutoka kodi za kitaifa'),
  extra: say('Extra money', 'Pesa za ziada'),
  raised: say('Raised in Nairobi', 'Zilizokusanywa Nairobi'),
  leftOver: say('Left from last year', 'Zilizobaki mwaka uliopita'),
  raiseFigure: say('KES 15.5 billion', 'KES bilioni 15.5'),
  raiseCaption: say('raised in Nairobi in 2025/26', 'zilikusanywa Nairobi mwaka wa 2025/26'),
  raiseText: say('Land rates, parking, permits and hospital fees. This is Nairobi’s whole note: KES 37.9 billion. The two thin strips are extra money for set projects, and what was left from the year before.', 'Kodi za ardhi, maegesho, vibali na ada za hospitali. Hii ndiyo noti nzima ya Nairobi: KES bilioni 37.9. Vipande viwili vyembamba ni pesa za ziada za miradi maalum, na zilizobaki mwaka uliotangulia.'),
  raiseLink: say('See what Nairobi raised', 'Ona Nairobi ilikusanya nini'),

  spendTitle: say('Then it has to spend it well', 'Kisha inapaswa kuzitumia vizuri'),
  spent: say('Spent', 'Zilizotumika'),
  notSpent: say('Not spent', 'Hazikutumika'),
  spendFigure: say('KES 33.1 billion', 'KES bilioni 33.1'),
  spendCaption: say('spent, of the 37.9 billion Nairobi got', 'zilitumika, kati ya bilioni 37.9 ambazo Nairobi ilipata'),
  spendText: say('Money left over can mean clinics, roads and salaries that were promised but not paid for.', 'Pesa zinazobaki zinaweza kumaanisha kliniki, barabara na mishahara iliyoahidiwa lakini haikulipwa.'),
  spendLink: say('See where it went', 'Ona zilikoenda'),
} as const;
