import type { Translation } from '@/lib/i18n/messages';
import { say } from '@/lib/i18n/messages/learnHome';

/** What the official column says when it isn't another name. */
export type Official = string | 'ours' | 'same';

export interface SimpleWord {
  /** The address of this word: /learn/glossary#term-<id> */
  id: string;
  /** Older addresses that now land here */
  also?: readonly string[];
  word: Translation;
  meaning: Translation;
  official: Official;
}

export interface WordGroup { id: string; title: Translation; words: readonly SimpleWord[] }

export const WORD_GROUPS: readonly WordGroup[] = [
  {
    id: 'audits', title: say('On the audit pages', 'Kwenye kurasa za ukaguzi'), words: [
      { id: 'amount-in-question', word: say('Amount in question', 'Kiasi kinachohojiwa'), meaning: say('Money the auditor could not confirm was spent properly. It is not proof of theft.', 'Pesa ambazo mkaguzi hakuweza kuthibitisha zilitumika ipasavyo. Si ushahidi wa wizi.'), official: 'ours' },
      { id: 'audit-clean', word: say('Clean', 'Safi'), meaning: say('The accounts match the records. Money may still have been used badly.', 'Hesabu zinalingana na rekodi. Bado pesa zinaweza kuwa zilitumika vibaya.'), official: 'unmodified or unqualified opinion' },
      { id: 'audit-qualified', word: say('Problems in parts', 'Matatizo katika baadhi ya sehemu'), meaning: say('Most of the accounts hold up, but some parts are wrong or can’t be checked.', 'Sehemu kubwa ya hesabu ni sahihi, lakini baadhi si sahihi au haziwezi kukaguliwa.'), official: 'qualified opinion' },
      { id: 'audit-wrong', word: say('Accounts are wrong', 'Hesabu si sahihi'), meaning: say('Big errors all through the accounts, so they can’t be relied on.', 'Makosa makubwa katika hesabu zote, kwa hivyo haziwezi kutegemewa.'), official: 'adverse opinion' },
      { id: 'audit-unjudged', word: say('Could not be judged', 'Haikuweza kuamuliwa'), meaning: say('The auditor did not get enough proof to say either way.', 'Mkaguzi hakupata ushahidi wa kutosha kusema lolote.'), official: 'disclaimer of opinion' },
    ],
  },
  {
    id: 'counties', title: say('On the county pages', 'Kwenye kurasa za kaunti'), words: [
      { id: 'equitable-share', word: say('Share of national taxes', 'Mgao wa kodi za kitaifa'), meaning: say('What every county gets from money raised nationally.', 'Kile ambacho kila kaunti hupata kutoka pesa zinazokusanywa kitaifa.'), official: 'equitable share' },
      { id: 'extra-money', word: say('Extra money', 'Pesa za ziada'), meaning: say('Money on top of that share. Some of it can only be used for one thing.', 'Pesa juu ya mgao huo. Baadhi zinaweza kutumiwa kwa jambo moja tu.'), official: 'additional allocations' },
      { id: 'own-money', word: say('The county’s own money', 'Pesa za kaunti yenyewe'), meaning: say('Rates, parking, permits and other charges it collects.', 'Kodi za ardhi, maegesho, vibali na ada nyingine inazokusanya.'), official: 'own-source revenue' },
      { id: 'budget-execution', word: say('Spent of every 100', 'Zilizotumika kati ya kila 100'), meaning: say('How much of the year’s budget was used.', 'Kiasi cha bajeti ya mwaka kilichotumika.'), official: 'absorption rate' },
      { id: 'pending-bills', word: say('Unpaid bills', 'Bili ambazo hazijalipwa'), meaning: say('Money owed to people who already did the work.', 'Pesa wanazodai watu ambao tayari walifanya kazi.'), official: 'pending bills' },
      { id: 'financial-health', word: say('County grade', 'Daraja la kaunti'), meaning: say('Our own grade, made from four official figures. It is not a government rating.', 'Daraja letu wenyewe, linalotokana na takwimu nne rasmi. Si ukadiriaji wa serikali.'), official: 'ours' },
    ],
  },
  {
    id: 'budget', title: say('On the budget page', 'Kwenye ukurasa wa bajeti'), words: [
      { id: 'budget', word: say('Budget', 'Bajeti'), meaning: say('The plan for what the government will collect and spend in a year.', 'Mpango wa kile serikali itakusanya na kutumia kwa mwaka.'), official: 'same' },
      { id: 'taxation', also: ['revenue'], word: say('Taxes', 'Kodi'), meaning: say('What people and firms must pay the government.', 'Kile watu na kampuni lazima wailipe serikali.'), official: 'tax revenue' },
      { id: 'appropriations-in-aid', word: say('Ministry fees', 'Ada za wizara'), meaning: say('Money ministries charge and keep.', 'Pesa ambazo wizara hutoza na kubaki nazo.'), official: 'appropriations in aid, or A-i-A' },
      { id: 'recurrent-spending', also: ['expenditure'], word: say('Running costs', 'Gharama za uendeshaji'), meaning: say('Salaries, fuel, rent and other everyday costs.', 'Mishahara, mafuta, kodi ya nyumba na gharama nyingine za kila siku.'), official: 'recurrent spending' },
      { id: 'development-spending', word: say('Development', 'Maendeleo'), meaning: say('Things meant to last, like roads, clinics and water.', 'Vitu vya kudumu, kama barabara, kliniki na maji.'), official: 'development spending' },
      { id: 'deficit', word: say('New borrowing', 'Mikopo mipya'), meaning: say('What is borrowed because spending is bigger than income.', 'Kinachokopwa kwa sababu matumizi ni makubwa kuliko mapato.'), official: 'budget deficit, or net financing' },
      { id: 'consolidated-fund', also: ['consolidated-fund-services'], word: say('Main government account', 'Akaunti kuu ya serikali'), meaning: say('Where most national money is paid in before it is spent.', 'Mahali ambapo pesa nyingi za kitaifa huwekwa kabla ya kutumika.'), official: 'Consolidated Fund' },
      { id: 'procurement', word: say('Buying', 'Ununuzi'), meaning: say('The rules for how government buys goods and services.', 'Kanuni za jinsi serikali hununua bidhaa na huduma.'), official: 'public procurement' },
    ],
  },
  {
    id: 'debt', title: say('On the debt page', 'Kwenye ukurasa wa deni'), words: [
      { id: 'domestic-debt', word: say('Owed at home', 'Deni la ndani'), meaning: say('Money borrowed inside Kenya, mostly from banks, insurers and pension funds.', 'Pesa zilizokopwa ndani ya Kenya, hasa kutoka benki, kampuni za bima na mifuko ya pensheni.'), official: 'domestic debt' },
      { id: 'external-debt', word: say('Owed abroad', 'Deni la nje'), meaning: say('Money borrowed from other countries, the World Bank and foreign investors.', 'Pesa zilizokopwa kutoka nchi nyingine, Benki ya Dunia na wawekezaji wa kigeni.'), official: 'external debt' },
      { id: 'interest', word: say('Interest', 'Riba'), meaning: say('What a loan costs, on top of paying it back.', 'Gharama ya mkopo, juu ya kuulipa.'), official: 'same' },
      { id: 'debt-service', word: say('Debt payments', 'Malipo ya deni'), meaning: say('Interest plus the loans paid back in a year.', 'Riba pamoja na mikopo iliyolipwa kwa mwaka.'), official: 'debt service' },
      { id: 'gdp', also: ['debt-to-gdp'], word: say('The economy', 'Uchumi'), meaning: say('Everything Kenya produces in a year.', 'Kila kitu ambacho Kenya huzalisha kwa mwaka.'), official: 'gross domestic product, or GDP' },
      { id: 'outstanding', also: ['debt'], word: say('Still owed', 'Bado linadaiwa'), meaning: say('What is left to pay on a loan.', 'Kinachobaki kulipwa kwa mkopo.'), official: 'outstanding balance' },
      { id: 'eurobond', word: say('Bond sold abroad', 'Hati fungani inayouzwa nje'), meaning: say('A loan from investors in other countries.', 'Mkopo kutoka kwa wawekezaji wa nchi nyingine.'), official: 'Eurobond' },
      { id: 'bilateral', word: say('Other governments', 'Serikali nyingine'), meaning: say('Countries that lend to Kenya, such as China.', 'Nchi zinazoikopesha Kenya, kama China.'), official: 'bilateral lenders' },
      { id: 'multilateral', word: say('World Bank and others', 'Benki ya Dunia na nyinginezo'), meaning: say('Banks owned by many countries together.', 'Benki zinazomilikiwa na nchi nyingi kwa pamoja.'), official: 'multilateral lenders' },
      { id: 'commercial', word: say('Foreign banks and investors', 'Benki na wawekezaji wa kigeni'), meaning: say('They lend to make a profit.', 'Hukopesha ili kupata faida.'), official: 'commercial lenders' },
    ],
  },
  {
    id: 'watchers', title: say('People who watch the money', 'Watu wanaolinda pesa'), words: [
      { id: 'audit', word: say('Auditor-General', 'Mkaguzi Mkuu'), meaning: say('Checks how public money was used, after it is spent.', 'Hukagua jinsi fedha za umma zilivyotumika, baada ya kutumika.'), official: 'same' },
      { id: 'controller-of-budget', word: say('Controller of Budget', 'Mdhibiti wa Bajeti'), meaning: say('Must approve money before it leaves a public account, and reports on spending.', 'Lazima aidhinishe pesa kabla ya kutoka kwenye akaunti ya umma, na hutoa ripoti kuhusu matumizi.'), official: 'same' },
      { id: 'treasury', word: say('National Treasury', 'Hazina ya Taifa'), meaning: say('Plans the national budget and does the borrowing.', 'Hupanga bajeti ya kitaifa na hukopa.'), official: 'same' },
    ],
  },
];
