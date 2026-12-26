import { same } from '../../counties/sameWords';

/** Two or three counties side by side. */
export const COUNTY_COMPARE_WORDS = {
  counties: same('Counties', 'Kaunti'),
  title: same('{first} and {second}, side by side', '{first} na {second}, bega kwa bega'),
  titleThree: same('{first}, {second} and {third}, side by side', '{first}, {second} na {third}, bega kwa bega'),
  loading: same('Loading the counties’ figures', 'Inapakia takwimu za kaunti'),

  // The difference in words
  timesAsMuch: same('{more} spent more of its budget, but owes suppliers {times} times as much.', '{more} ilitumia sehemu kubwa zaidi ya bajeti yake, lakini inadaiwa na wasambazaji mara {times} zaidi.'),
  owesMore: same('{more} spent more of its budget, but owes suppliers more.', '{more} ilitumia sehemu kubwa zaidi ya bajeti yake, lakini inadaiwa zaidi na wasambazaji.'),
  owesLess: same('{more} spent more of its budget and owes suppliers less.', '{more} ilitumia sehemu kubwa zaidi ya bajeti yake, na deni lake kwa wasambazaji ni dogo zaidi.'),
  otherTimes: same('{more} spent more of its budget, and {other} owes suppliers {times} times as much.', '{more} ilitumia sehemu kubwa zaidi ya bajeti yake, na {other} inadaiwa na wasambazaji mara {times} zaidi.'),
  spentSame: same('Both spent {percent} of every 100 shillings, but {other} owes suppliers more.', 'Zote zilitumia {percent} kati ya kila shilingi 100, lakini {other} inadaiwa zaidi na wasambazaji.'),
  noBills: same('{more} spent more of its budget. {other} gave no figure for its unpaid bills.', '{more} ilitumia sehemu kubwa zaidi ya bajeti yake. {other} haikutoa takwimu za bili ambazo haijalipa.'),
  noBillsOwn: same('{more} spent more of its budget, but gave no figure for its unpaid bills.', '{more} ilitumia sehemu kubwa zaidi ya bajeti yake, lakini haikutoa takwimu za bili ambazo haijalipa.'),
  most: same('{more} spent the most of its budget, and {other} owes suppliers the most.', '{more} ilitumia sehemu kubwa zaidi ya bajeti yake, na {other} inadaiwa zaidi na wasambazaji.'),
  mostBoth: same('{more} spent the most of its budget, and owes suppliers the most.', '{more} ilitumia sehemu kubwa zaidi ya bajeti yake, na inadaiwa zaidi na wasambazaji.'),
  over: same('over {number}', 'zaidi ya {number}'),

  // Picking counties
  firstCounty: same('First county', 'Kaunti ya kwanza'),
  secondCounty: same('Second county', 'Kaunti ya pili'),
  thirdCounty: same('Third county', 'Kaunti ya tatu'),
  and: same('and', 'na'),
  addThird: same('Add a third', 'Ongeza ya tatu'),
  pick: same('Pick a county', 'Chagua kaunti'),
  remove: same('Remove the third', 'Ondoa ya tatu'),

  // The table
  spent: same('Budget spent', 'Bajeti iliyotumika'),
  spentLine: same('Shillings of every 100 they were given', 'Shilingi kati ya kila 100 walizopewa'),
  building: same('Building money spent', 'Pesa za ujenzi zilizotumika'),
  buildingLine: same('Roads, clinics and other building', 'Barabara, kliniki na ujenzi mwingine'),
  ofHundred: same('{percent} of 100', '{percent} kati ya 100'),
  blocks: same('{percent} of 100 blocks built', 'Matofali {percent} kati ya 100 yamejengwa'),
  bills: same('Unpaid bills', 'Bili ambazo hazijalipwa'),
  billsShare: same('{percent} of a year’s budget in {county}', '{percent} ya bajeti ya mwaka katika {county}'),
  billsNext: same('{percent} in {county}', '{percent} katika {county}'),
  noFigure: same('No figure', 'Hakuna takwimu'),
  cob: same('Controller of Budget', 'Mdhibiti wa Bajeti'),
  pagesAnd: same('{first} and {last}', '{first} na {last}'),

  // What the auditor says
  unaccounted: same('The auditor names these two for the most spending not accounted for', 'Mkaguzi anazitaja hizi mbili kwa matumizi mengi zaidi yasiyoelezwa'),
  auditor: same('What the auditor says about each', 'Kile mkaguzi anasema kuhusu kila moja'),
  notAccounted: same('{amount} not accounted for', '{amount} hazijaelezwa'),
  mostOf47: same('The most of 47 counties', 'Kiasi kikubwa zaidi kati ya kaunti 47'),
  secondOf47: same('Second most of 47', 'Ya pili kati ya 47'),
  pickLine: same('Findings since {first}. Pick a line to read them.', 'Hoja tangu {first}. Chagua mstari uzisome.'),
  since: same('Findings since {first}', 'Hoja tangu {first}'),
  popular: same('Auditor-General, popular report', 'Mkaguzi Mkuu, ripoti ya wananchi'),

  // The same subject on each side
  wroteBoth: same('What the auditor wrote about both', 'Kile mkaguzi aliandika kuhusu zote mbili'),
  wroteThree: same('What the auditor wrote about all three', 'Kile mkaguzi aliandika kuhusu zote tatu'),
  sameSubject: same('The same subject on both sides.', 'Mada ileile pande zote mbili.'),
  sameSubjectThree: same('The same subject for all three.', 'Mada ileile kwa zote tatu.'),
  pause: same('Pause', 'Simamisha'),
  play: same('Play', 'Endelea'),
  previous: same('Previous subject', 'Mada iliyotangulia'),
  next: same('Next subject', 'Mada inayofuata'),
  changes: same('Changes to the next subject on its own. A finding is a question, not proof.', 'Hubadilika kwenda mada inayofuata yenyewe. Hoja ni swali, si uthibitisho.'),
  question: same('A finding is a question, not proof.', 'Hoja ni swali, si uthibitisho.'),
  executive: same('County Executive', 'Serikali ya Kaunti'),
  assembly: same('County Assembly', 'Bunge la Kaunti'),

  unpaidBills: same('Unpaid bills', 'Bili ambazo hazijalipwa'),
  lawyers: same('Lawyers and court cases', 'Mawakili na kesi za mahakamani'),
  dump: same('Dump site machines', 'Mashine za jaa la taka'),
  pay: same('Staff pay', 'Malipo ya wafanyakazi'),
  cancelled: same('Cancelled payments', 'Malipo yaliyofutwa'),
  owns: same('What the county owns', 'Mali ya kaunti'),
  projects: same('Building projects', 'Miradi ya ujenzi'),
  travel: same('Travel', 'Safari'),
} as const;
