/** What each chapter is about, in everyday words. The official titles are in index.ts. */
import type { Translation } from '@/lib/i18n/messages';
import { say } from '@/lib/i18n/messages/learnHome';


export const CHAPTER_NAMES: Record<number, Translation> = {
  1: say('The people and this Constitution', 'Wananchi na Katiba hii'),
  2: say('The Republic', 'Jamhuri'),
  3: say('Citizenship', 'Uraia'),
  4: say('The Bill of Rights', 'Sheria ya Haki'),
  5: say('Land and environment', 'Ardhi na mazingira'),
  6: say('Leadership and integrity', 'Uongozi na uadilifu'),
  7: say('Representing the people', 'Uwakilishi wa wananchi'),
  8: say('Parliament', 'Bunge'),
  9: say('The President and ministries', 'Rais na wizara'),
  10: say('Courts', 'Mahakama'),
  11: say('County government', 'Serikali ya kaunti'),
  12: say('Public money', 'Fedha za umma'),
  13: say('The public service', 'Utumishi wa umma'),
  14: say('National security', 'Usalama wa taifa'),
  15: say('Commissions and independent offices', 'Tume na ofisi huru'),
  16: say('Changing this Constitution', 'Kubadilisha Katiba hii'),
  17: say('General rules', 'Kanuni za jumla'),
  18: say('Moving to the new Constitution', 'Kuhamia Katiba mpya'),
};
