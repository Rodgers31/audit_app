import type { Lang } from '../messages';
import { say } from './learnHome';

const WHO = {
  title: say('Who does what', 'Nani hufanya nini'),
  line: say('Which part of government is responsible, and who checks it.', 'Sehemu gani ya serikali inawajibika, na nani huikagua.'),

  whose: say('Whose job is it?', 'Ni kazi ya nani?'),
  whoseLine: say('Pick a problem to see who must fix it, and who to ask next.', 'Chagua tatizo uone nani lazima alitatue, na umuulize nani baadaye.'),
  county: say('This is your county’s job', 'Hii ni kazi ya kaunti yako'),
  national: say('This is the national government’s job', 'Hii ni kazi ya serikali ya kitaifa'),
  countyStamp: say('COUNTY', 'KAUNTI'),
  nationalStamp: say('NATIONAL', 'KITAIFA'),
  to: say('To', 'Kwa'),
  envelope: say('An envelope addressed to {name}', 'Bahasha iliyoandikiwa {name}'),
  countyListed: say('The Constitution lists “{words}” as a county job.', 'Katiba inataja “{words}” kuwa kazi ya kaunti.'),
  nationalListed: say('The Constitution lists “{words}” as a national job.', 'Katiba inataja “{words}” kuwa kazi ya kitaifa.'),
  countyNext: say('If nothing happens, ask your ward representative, the MCA. The county assembly can hold the county to account.', 'Ikiwa hakuna kinachofanyika, muulize mwakilishi wa wadi yako, MCA. Bunge la kaunti linaweza kuiwajibisha kaunti.'),
  nationalNext: say('If nothing happens, ask your MP. The National Assembly checks how national money is spent.', 'Ikiwa hakuna kinachofanyika, muulize mbunge wako. Bunge la Kitaifa hukagua jinsi pesa za kitaifa zinavyotumika.'),
  countySpends: say('See how your county spends', 'Ona jinsi kaunti yako inavyotumia pesa'),
  ministriesSpend: say('See how ministries spend', 'Ona jinsi wizara zinavyotumia pesa'),
  more: say('Show {count} more', 'Onyesha {count} zaidi'),
  names: say('Counties name their departments differently.', 'Kaunti huziita idara zao kwa majina tofauti.'),

  path: say('How 100 shillings get from plan to spending', 'Jinsi shilingi 100 zinavyotoka kwenye mpango hadi matumizi'),
  pathLine: say('National money. Counties follow the same steps with their own assembly.', 'Pesa za kitaifa. Kaunti hufuata hatua hizo hizo na bunge lao wenyewe.'),
  approved: say('APPROVED', 'IMEIDHINISHWA'),
  checked: say('CHECKED', 'IMEKAGULIWA'),
  eachMinistry: say('See each ministry', 'Ona kila wizara'),

  countyDoes: say('What your county does', 'Kaunti yako hufanya nini'),
  nationalDoes: say('What the national government does', 'Serikali ya kitaifa hufanya nini'),
  fourth: say('Fourth Schedule', 'Jedwali la Nne'),
  part: say('Part {part}, {item}', 'Sehemu ya {part}, {item}'),
  branches: say('Three parts of government keep each other in check', 'Sehemu tatu za serikali huchungana'),
  youCan: say('What you can do', 'Unachoweza kufanya'),
};

export type WhoWord = keyof typeof WHO;

export function whoWord(lang: Lang, key: WhoWord, values: Record<string, string | number> = {}): string {
  return Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), WHO[key][lang]);
}
