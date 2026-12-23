import type { Lang, Translation } from '../messages';

/** The Learn page and the Constitution reader. Plain is the same words as English: they are already plain. */
export const say = (en: string, sw: string): Translation => ({ en, sw, plain: en });

const HOME = {
  title: say('Your rights and your money', 'Haki zako na pesa zako'),
  line: say('Start with the Constitution. Then see how public money works.', 'Anza na Katiba. Kisha uone jinsi pesa za umma zinavyofanya kazi.'),

  book: say('The Constitution of Kenya', 'Katiba ya Kenya'),
  bookLine: say('The official text of every article. Switch to plain words whenever you like.', 'Maandishi rasmi ya kila kifungu. Badili uone maneno rahisi wakati wowote.'),
  searchAll: say('Search all {count} articles', 'Tafuta katika vifungu vyote {count}'),
  search: say('Search', 'Tafuta'),
  clickChapter: say('Click a chapter to read it', 'Bofya sura ili uisome'),
  tapChapter: say('Tap a chapter to see its articles', 'Gusa sura ili uone vifungu vyake'),
  showChapters: say('Show all 18 chapters', 'Onyesha sura zote 18'),
  chapterButton: say('Chapter {chapter}, {title}, articles {first} to {last}', 'Sura ya {chapter}, {title}, kifungu cha {first} hadi {last}'),
  chapterName: say('Chapter {chapter}: {title}', 'Sura ya {chapter}: {title}'),
  chapterShort: say('Chapter {chapter}', 'Sura ya {chapter}'),

  auditorQuote: say('“An audit report shall confirm whether or not public money has been applied lawfully and in an effective way.”', '“An audit report shall confirm whether or not public money has been applied lawfully and in an effective way.”'),
  auditorWords: say('Every year, the Auditor-General checks the accounts of the national government, the counties and others. The report is due within six months. Leaders then have three months to debate it and act.', 'Kila mwaka, Mkaguzi Mkuu hukagua hesabu za serikali ya kitaifa, kaunti na nyinginezo. Ripoti inatakiwa ndani ya miezi sita. Kisha viongozi wana miezi mitatu ya kuijadili na kuchukua hatua.'),
  whyUs: say('Why AuditGava exists', 'Kwa nini AuditGava ipo'),
  whyUsWords: say('These reports are public, but they are long and hard to follow. We show what they found in plain words, and name the page so you can check.', 'Ripoti hizi ni za umma, lakini ni ndefu na ngumu kufuata. Tunaonyesha zilichopata kwa maneno rahisi, na kutaja ukurasa ili uweze kuhakiki.'),
  constitution: say('Constitution', 'Katiba'),
  article: say('Article {number}', 'Kifungu cha {number}'),
  readArticle: say('Read Article {number}', 'Soma Kifungu cha {number}'),
  seeAudits: say('See what the auditor found', 'Ona alichopata mkaguzi'),

  allChapters: say('Back to all 18 chapters', 'Rudi kwenye sura zote 18'),
  list: say('Chapters and articles', 'Sura na vifungu'),
  backTo: say('Back to Article {number}', 'Rudi kwenye Kifungu cha {number}'),
  pickArticle: say('Pick an article to read it.', 'Chagua kifungu ili ukisome.'),
  save: say('Save', 'Hifadhi'),
  saved: say('Saved', 'Kimehifadhiwa'),
  savedList: say('Your saved articles', 'Vifungu ulivyohifadhi'),
  saveFailed: say('This browser could not save the article.', 'Kivinjari hiki hakikuweza kuhifadhi kifungu.'),
  textSize: say('Text size', 'Ukubwa wa maandishi'),
  textSizeNow: say('Text size {step} of 3', 'Ukubwa wa maandishi {step} kati ya 3'),
  textVersion: say('Which words to show', 'Maneno ya kuonyesha'),
  official: say('Official text', 'Maandishi rasmi'),
  plainWords: say('In plain words', 'Kwa maneno rahisi'),
  whyItMatters: say('Why it matters', 'Kwa nini ni muhimu'),
  kiswahili: say('Read it in Kiswahili (PDF)', 'Kisome kwa Kiswahili (PDF)'),
  backArticle: say('Back, {number}: {title}', 'Nyuma, {number}: {title}'),
  nextArticle: say('Next, {number}: {title}', 'Mbele, {number}: {title}'),
  opened: say('Article {number}, {title}', 'Kifungu cha {number}, {title}'),

  resultsMany: say('{count} articles mention “{words}”', 'Vifungu {count} vinataja “{words}”'),
  resultsOne: say('1 article for “{words}”', 'Kifungu 1 cha “{words}”'),
  resultsNone: say('Nothing found for “{words}”', 'Hakuna kilichopatikana kwa “{words}”'),
  pickOne: say('Pick one to open it.', 'Chagua kimoja ukifungue.'),
  closest: say('The {count} closest are below.', 'Vifungu {count} vya karibu zaidi viko hapa chini.'),
  tryAnother: say('Try another word, like water, land or police.', 'Jaribu neno lingine la Kiingereza, kama water, land au police.'),

  linkBudget: say('See this year’s budget', 'Ona bajeti ya mwaka huu'),
  linkCounty: say('Find your county', 'Tafuta kaunti yako'),
  linkMoney: say('See where the money goes', 'Ona pesa zinakoenda'),
  linkTaxes: say('See which taxes bring in the most', 'Ona kodi zinazoleta pesa nyingi zaidi'),
  linkDebt: say('See what Kenya owes', 'Ona deni la Kenya'),
  linkUnaccounted: say('See money not accounted for', 'Ona pesa zisizojulikana zilikoenda'),
  linkSpent: say('See what has been spent', 'Ona kilichotumika'),

  guides: say('Three short guides', 'Miongozo mitatu mifupi'),
  start: say('Start', 'Anza'),
  steps: say('{count} short steps', 'Hatua {count} fupi'),
  budgetCard: say('Follow this year’s budget', 'Fuatilia bajeti ya mwaka huu'),
  budgetCardLine: say('Where the money comes from, where it goes, and what is borrowed to fill the hole.', 'Pesa zinatoka wapi, zinaenda wapi, na kinachokopwa kuziba pengo.'),
  countyCard: say('How your county gets its money', 'Jinsi kaunti yako inavyopata pesa'),
  countyCardLine: say('Its share of national taxes, plus what it raises itself.', 'Mgao wake wa kodi za kitaifa, pamoja na kile inachokusanya yenyewe.'),
  auditorCard: say('What the auditor does', 'Kazi ya mkaguzi'),
  auditorCardLine: say('Who checks the books, and what the verdicts mean.', 'Nani hukagua vitabu vya hesabu, na maamuzi yake yana maana gani.'),
  accountsOf: say('Accounts of', 'Hesabu za'),
  budgetPicture: say('Of every 100 shillings in this year’s budget, 60 come from taxes, 13 from ministry fees, 4 from other money, and 23 are still missing. 26 pay interest on debt, 48 go to salaries and running costs, 16 to development and 10 to counties.', 'Kati ya kila shilingi 100 za bajeti ya mwaka huu, 60 zinatokana na kodi, 13 ada za wizara, 4 pesa nyingine, na 23 bado zinakosekana. 26 hulipa riba ya deni, 48 mishahara na gharama za uendeshaji, 16 maendeleo na 10 kaunti.'),
  countyPicture: say('A note made of three pieces taped together: national taxes, extra money and what the county raises itself.', 'Noti yenye vipande vitatu vilivyounganishwa: kodi za kitaifa, pesa za ziada na kile kaunti inachokusanya yenyewe.'),

  more: say('More to learn', 'Mengine ya kujifunza'),
  whoseJob: say('Whose job is it?', 'Ni kazi ya nani?'),
  whoseJobLine: say('Dry taps, potholes or no medicine: find who must fix it.', 'Mifereji mikavu, mashimo barabarani au ukosefu wa dawa: jua nani anapaswa kurekebisha.'),
  findWho: say('Find out who', 'Jua ni nani'),
  words: say('Words made simple', 'Maneno yaliyorahisishwa'),
  wordsLine: say('What budget and audit reports mean, in everyday words.', 'Maana ya ripoti za bajeti na ukaguzi, kwa maneno ya kila siku.'),
  seeWords: say('See the words', 'Ona maneno'),
  quiz: say('Quiz', 'Maswali'),
  quizLine: say('Check what you know, one question at a time.', 'Pima unachojua, swali moja kwa wakati.'),
  startQuiz: say('Start the quiz', 'Anza maswali'),

  questions: say('Questions people ask', 'Maswali ambayo watu huuliza'),
  questionsLine: say('Tap a question to see the answer.', 'Gusa swali ili uone jibu.'),
} satisfies Record<string, Translation>;

export type LearnHomeWord = keyof typeof HOME;

export function learnHome(lang: Lang, word: LearnHomeWord, values: Record<string, string | number> = {}): string {
  return HOME[word][lang].replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole));
}
