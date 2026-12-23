import { say } from './learnHome';

/** "What the auditor does" */
export const AUDITOR_GUIDE = {
  title: say('What the auditor does', 'Kazi ya mkaguzi'),
  line: say('Four short steps on who checks public money, and what happens next.', 'Hatua nne fupi kuhusu anayekagua fedha za umma, na kinachofuata.'),
  metadata: 'Four short steps on who checks Kenya’s public money, when the report is due, what the four verdicts mean and who must act on them.',

  officeTitle: say('One person is put in charge of checking', 'Mtu mmoja hupewa jukumu la kukagua'),
  officePicture: say('Eight years in the job, and no second term', 'Miaka minane kazini, na hakuna muhula wa pili'),
  officeFigure: say('8 years, once', 'Miaka 8, mara moja'),
  officeCaption: say('and never a second term', 'na kamwe hakuna muhula wa pili'),
  officeText: say('The President picks the Auditor-General, and the National Assembly must agree. With no second term to win, there is less reason to please anyone.', 'Rais humteua Mkaguzi Mkuu, na Bunge la Kitaifa lazima likubali. Kwa kuwa hakuna muhula wa pili wa kutafuta, kuna sababu ndogo ya kumfurahisha mtu yeyote.'),
  officeLink: say('Read Article 229', 'Soma Kifungu cha 229'),

  reportTitle: say('The report is due in six months', 'Ripoti inatakiwa ndani ya miezi sita'),
  reportPicture: say('July to December: six months to check and report', 'Julai hadi Desemba: miezi sita ya kukagua na kutoa ripoti'),
  reportFigure: say('By 31 December', 'Kufikia 31 Desemba'),
  reportCaption: say('for a year that ended on 30 June', 'kwa mwaka ulioisha 30 Juni'),
  reportText: say('The auditor checks ministries, counties, courts, Parliament and the national debt, every year.', 'Mkaguzi hukagua wizara, kaunti, mahakama, Bunge na deni la taifa, kila mwaka.'),
  reportLink: say('See the newest reports', 'Ona ripoti za karibuni zaidi'),

  verdictTitle: say('Each set of accounts gets one of four verdicts', 'Kila hesabu hupata uamuzi mmoja kati ya minne'),
  verdictOne: say('1 county', 'Kaunti 1'),
  verdictMany: say('{count} counties', 'Kaunti {count}'),
  verdictNone: say('None in 2024/25', 'Hakuna mwaka wa 2024/25'),
  noCounty: say('No county', 'Hakuna kaunti'),
  verdictFigure: say('Only 1 of 47', 'Moja tu kati ya 47'),
  verdictCaption: say('counties got a clean verdict for 2024/25', 'kaunti ilipata uamuzi safi kwa 2024/25'),
  verdictText: say('Clean does not mean nothing went wrong. It means the accounts match the records.', 'Safi haimaanishi hakuna kilichoharibika. Inamaanisha hesabu zinalingana na rekodi.'),
  verdictLink: say('See your county’s verdict', 'Ona uamuzi wa kaunti yako'),

  actTitle: say('Then leaders have three months to act', 'Kisha viongozi wana miezi mitatu ya kuchukua hatua'),
  actPicture: say('January to March: three months to debate the report and act', 'Januari hadi Machi: miezi mitatu ya kujadili ripoti na kuchukua hatua'),
  actFigure: say('3 months', 'Miezi 3'),
  actCaption: say('to debate the report and do something about it', 'ya kujadili ripoti na kufanya jambo kuihusu'),
  actText: say('National reports go to Parliament. County reports go to the county assembly. If they stay quiet, you can ask why.', 'Ripoti za kitaifa huenda Bungeni. Ripoti za kaunti huenda kwa bunge la kaunti. Wakikaa kimya, unaweza kuuliza kwa nini.'),
  actLink: say('See who to ask', 'Ona wa kuuliza'),

  finished: say('You’ve finished the guides', 'Umemaliza miongozo'),
  quiz: say('Test what you know', 'Pima unachojua'),
} as const;
