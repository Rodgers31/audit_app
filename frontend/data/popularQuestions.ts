import type { Translation } from '@/lib/i18n/messages';
import { say } from '@/lib/i18n/messages/learnHome';

/** Questions people ask, on the Learn page. Each answer starts with the short answer. */
export interface PopularQuestion {
  id: string;
  question: Translation;
  short: Translation;
  more: Translation;
  /** The article that says so, and its page in Parliament's PDF */
  law?: { article: number; page: number; to?: number };
  link?: { href: string; label: Translation };
}

export const POPULAR_QUESTIONS: readonly PopularQuestion[] = [
  {
    id: 'records',
    question: say('Can I ask to see public records?', 'Je, ninaweza kuomba kuona rekodi za umma?'),
    short: say('Yes. Every citizen can.', 'Ndiyo. Kila raia anaweza.'),
    more: say('You can ask for any information the government holds. You can ask a private body too, if you need it to protect a right.', 'Unaweza kuomba taarifa yoyote ambayo serikali inayo. Unaweza pia kuomba shirika la kibinafsi, ikiwa unaihitaji kulinda haki.'),
    law: { article: 35, page: 26 },
  },
  {
    id: 'arrested',
    question: say('What are my rights if I am arrested?', 'Nina haki gani nikikamatwa?'),
    short: say('You must be told why, and taken to court within 24 hours.', 'Lazima uambiwe sababu, na ufikishwe mahakamani ndani ya saa 24.'),
    more: say('If the court is closed by then, it must be by the end of the next court day. You can stay silent, and you can call a lawyer.', 'Ikiwa mahakama imefungwa wakati huo, lazima iwe kufikia mwisho wa siku inayofuata ya mahakama. Unaweza kunyamaza, na unaweza kumpigia wakili.'),
    law: { article: 49, page: 32 },
  },
  {
    id: 'protest',
    question: say('Can I join a protest?', 'Je, ninaweza kujiunga na maandamano?'),
    short: say('Yes, if you are peaceful and carry no weapon.', 'Ndiyo, ikiwa una amani na hubebi silaha.'),
    more: say('You can also stand outside an office to protest, and hand leaders a petition.', 'Unaweza pia kusimama nje ya ofisi kupinga jambo, na kuwapa viongozi ombi la maandishi.'),
    law: { article: 37, page: 27 },
  },
  {
    id: 'health',
    question: say('Do I have a right to health care?', 'Je, nina haki ya huduma za afya?'),
    short: say('Yes. And to food, clean water, housing and education.', 'Ndiyo. Na ya chakula, maji safi, makazi na elimu.'),
    more: say('Nobody may be refused emergency treatment.', 'Hakuna mtu anayeweza kunyimwa matibabu ya dharura.'),
    law: { article: 43, page: 30 },
  },
  {
    id: 'recall',
    question: say('Can voters remove an MP early?', 'Je, wapiga kura wanaweza kumwondoa mbunge mapema?'),
    short: say('Yes, before the term ends.', 'Ndiyo, kabla ya muhula kuisha.'),
    more: say('Another law sets the reasons and the steps.', 'Sheria nyingine huweka sababu na hatua.'),
    law: { article: 104, page: 63 },
  },
  {
    id: 'public-money',
    question: say('How must public money be used?', 'Fedha za umma zinapaswa kutumiwaje?'),
    short: say('Openly, fairly and with care.', 'Kwa uwazi, kwa haki na kwa uangalifu.'),
    more: say('People must have a say in it. The cost of borrowing must be shared fairly between people today and people later.', 'Wananchi lazima washirikishwe. Gharama ya kukopa lazima igawanywe kwa haki kati ya watu wa leo na wa baadaye.'),
    law: { article: 201, page: 120, to: 121 },
  },
  {
    id: 'borrowing',
    question: say('Can Kenya borrow without Parliament knowing?', 'Je, Kenya inaweza kukopa bila Bunge kujua?'),
    short: say('Parliament sets the rules for borrowing.', 'Bunge huweka kanuni za kukopa.'),
    more: say('If either House asks about a loan, the minister has seven days to say what is owed, what the money is for and how it will be paid back.', 'Bunge lolote likiuliza kuhusu mkopo, waziri ana siku saba kueleza kiasi kinachodaiwa, pesa ni za nini na zitalipwaje.'),
    law: { article: 211, page: 125, to: 126 },
  },
  {
    id: 'meeting',
    question: say('Can I go to a budget meeting?', 'Je, ninaweza kuhudhuria mkutano wa bajeti?'),
    short: say('Yes. County assemblies must meet in public.', 'Ndiyo. Mabunge ya kaunti lazima yakutane hadharani.'),
    more: say('They must also let people take part. Parliament has the same rule. A Speaker can close a meeting only in exceptional cases.', 'Lazima pia yaruhusu watu kushiriki. Bunge lina kanuni hiyo hiyo. Spika anaweza kufunga mkutano kwa sababu za kipekee tu.'),
    law: { article: 196, page: 119 },
  },
  {
    id: 'counties',
    question: say('How much money must counties get?', 'Kaunti lazima zipate pesa ngapi?'),
    short: say('At least 15 of every 100 shillings.', 'Angalau shilingi 15 kati ya kila 100.'),
    more: say('The sum uses older accounts, because they must be audited and approved first.', 'Hesabu hutumia hesabu za zamani, kwa sababu lazima zikaguliwe na kuidhinishwa kwanza.'),
    law: { article: 203, page: 122 },
  },
  {
    id: 'who-checks',
    question: say('Who checks how money was spent?', 'Nani hukagua jinsi pesa zilivyotumika?'),
    short: say('The Auditor-General, every year.', 'Mkaguzi Mkuu, kila mwaka.'),
    more: say('The report is due within six months of the year ending. Leaders then have three months to debate it and act.', 'Ripoti inatakiwa ndani ya miezi sita baada ya mwaka kuisha. Kisha viongozi wana miezi mitatu ya kuijadili na kuchukua hatua.'),
    law: { article: 229, page: 135, to: 136 },
  },
  {
    id: 'stolen',
    question: say('Does an amount in question mean it was stolen?', 'Je, kiasi chenye maswali kinamaanisha kiliibwa?'),
    short: say('No.', 'Hapana.'),
    more: say('It means the auditor could not confirm the money was spent properly. Papers may be missing, or a rule may have been broken. Only a court can say it was stolen.', 'Inamaanisha mkaguzi hakuweza kuthibitisha kwamba pesa zilitumika ipasavyo. Huenda stakabadhi hazipo, au kanuni ilivunjwa. Mahakama pekee ndiyo inaweza kusema ziliibwa.'),
  },
  {
    id: 'newest-audit',
    question: say('Why is the newest audit about an old budget?', 'Kwa nini ukaguzi wa karibuni unahusu bajeti ya zamani?'),
    short: say('The auditor checks a year after it ends, and has six months to report.', 'Mkaguzi hukagua mwaka baada ya kuisha, na ana miezi sita ya kutoa ripoti.'),
    more: say('The year to June {year} is due by 31 December {year}.', 'Ripoti ya mwaka ulioisha Juni {year} inatakiwa kufikia 31 Desemba {year}.'),
    law: { article: 229, page: 135 },
  },
  {
    id: 'grade',
    question: say('How does AuditGava grade a county?', 'AuditGava huipaje kaunti alama?'),
    short: say('We add up four official figures: how much was spent, how much the county raised, unpaid bills, and what the auditor found.', 'Tunajumlisha takwimu nne rasmi: kiasi kilichotumika, kiasi ambacho kaunti ilikusanya, bili ambazo hazijalipwa, na alichopata mkaguzi.'),
    more: say('It is our own grade, not the government’s.', 'Ni alama yetu wenyewe, si ya serikali.'),
    link: { href: '/counties/nairobi?tab=accountability', label: say('See how Nairobi’s adds up', 'Ona jinsi ya Nairobi inavyojumlishwa') },
  },
];
