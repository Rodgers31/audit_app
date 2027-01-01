import type { Lang } from '@/lib/i18n/messages';

const messages = {
  pageTitle: { en: 'Corrections', sw: 'Masahihisho', plain: 'Corrections' },
  changed: { en: 'Figures we have changed', sw: 'Takwimu tulizobadilisha', plain: 'Figures we have changed' },
  noneYet: { en: 'No corrections yet. Tell us if a figure is wrong.', sw: 'Bado hakuna masahihisho. Tuambie ikiwa takwimu si sahihi.', plain: 'No corrections yet. Tell us if a figure is wrong.' },
  reportFigure: { en: 'Report a wrong figure', sw: 'Ripoti takwimu isiyo sahihi', plain: 'Report a wrong figure' },
  title: { en: 'Corrections and replies', sw: 'Masahihisho na haki ya kujibu', plain: 'Corrections and replies' },
  subtitle: { en: 'Tell us about a mistake, or reply for an office named on a page.', sw: 'Tuambie kuhusu kosa, au ujibu kwa niaba ya ofisi iliyotajwa kwenye ukurasa.', plain: 'Tell us about a mistake, or reply for an office named on a page.' },
  report: { en: 'Report a mistake or reply', sw: 'Ripoti kosa au toa jibu', plain: 'Report a mistake or reply' },
  reportMistake: { en: 'Report a mistake', sw: 'Ripoti kosa', plain: 'Report a mistake' },
  emailAction: { en: 'Email AuditGava', sw: 'Tuma barua pepe kwa AuditGava', plain: 'Email AuditGava' },
  privacy: { en: 'What you send is private, and we delete it after {days} days. If we correct something, we say so here in our own words.', sw: 'Unachotuma ni cha faragha, na tunakifuta baada ya siku {days}. Tukisahihisha jambo, tunalisema hapa kwa maneno yetu wenyewe.', plain: 'What you send is private, and we delete it after {days} days. If we correct something, we say so here in our own words.' },
  policy: { en: 'Privacy policy', sw: 'Sera ya faragha', plain: 'Privacy policy' },
  email: { en: 'Your email', sw: 'Barua pepe yako', plain: 'Your email' },
  emailHint: { en: 'We use it only to answer you.', sw: 'Tunaitumia kukujibu tu.', plain: 'We use it only to answer you.' },
  organisation: { en: 'Which office?', sw: 'Ofisi gani?', plain: 'Which office?' },
  page: { en: 'Page link', sw: 'Anwani ya ukurasa', plain: 'Page link' },
  pageHint: { en: 'Paste the link to the public AuditGava page.', sw: 'Tumia kiungo cha ukurasa wa umma wa AuditGava.', plain: 'Paste the link to the public AuditGava page.' },
  message: { en: 'What is wrong?', sw: 'Ni nini kilicho na kosa?', plain: 'What is wrong?' },
  yourReply: { en: 'Your reply', sw: 'Jibu lako', plain: 'Your reply' },
  evidence: { en: 'Link to the report, if you have it', sw: 'Kiungo cha ripoti, ikiwa unacho', plain: 'Link to the report, if you have it' },
  reply: { en: 'I am replying for an office named on the page', sw: 'Ninajibu kwa niaba ya ofisi iliyotajwa kwenye ukurasa', plain: 'I am replying for an office named on the page' },
  answer: { en: 'I want an answer by email', sw: 'Ninataka jibu kwa barua pepe', plain: 'I want an answer by email' },
  send: { en: 'Send', sw: 'Wasilisha', plain: 'Send' },
  sending: { en: 'Sending…', sw: 'Inatumwa…', plain: 'Sending…' },
  received: { en: 'Thank you. We have it, and we will check it against the report.', sw: 'Asante. Tumeipokea, na tutailinganisha na ripoti.', plain: 'Thank you. We have it, and we will check it against the report.' },
  duplicate: { en: 'We already have this one. Thank you.', sw: 'Tayari tunayo hii. Asante.', plain: 'We already have this one. Thank you.' },
  rejectedSubmission: { en: 'Check the page link and your details, then try again.', sw: 'Wasilisho halikuweza kukubaliwa. Hakiki kiungo cha ukurasa na taarifa zako.', plain: 'Check the page link and your details, then try again.' },
  rateLimited: { en: 'Wait before trying again, or use email.', sw: 'Mawasilisho ni mengi sana. Subiri ujaribu tena, au tumia barua pepe.', plain: 'Wait before trying again, or use email.' },
  sendFailed: { en: 'We could not confirm receipt. You can retry with the same details.', sw: 'Haikuwezekana kuthibitisha kupokelewa. Unaweza kujaribu tena bila kuandika taarifa zako upya.', plain: 'We could not confirm receipt. You can retry with the same details.' },
  log: { en: 'Public record of corrections', sw: 'Kumbukumbu ya umma ya masahihisho', plain: 'Public record of corrections' },
  logUnavailable: { en: 'The corrections log is unavailable.', sw: 'Kumbukumbu ya masahihisho ya mtandaoni haipatikani.', plain: 'The corrections log is unavailable.' },
  logEmpty: { en: 'There are no published corrections or replies yet.', sw: 'Bado hakuna masahihisho au majibu yaliyochapishwa.', plain: 'There are no published corrections or replies yet.' },
  logLoading: { en: 'Loading the corrections log…', sw: 'Kumbukumbu ya masahihisho inapakiwa…', plain: 'Loading the corrections log…' },
  correction: { en: 'Correction', sw: 'Sahihisho', plain: 'Correction' },
  replyFrom: { en: 'Reply from {body}', sw: 'Jibu kutoka kwa {body}', plain: 'Reply from {body}' },
  pageLink: { en: 'Open the related page', sw: 'Fungua ukurasa unaohusika', plain: 'Open the related page' },
  emailError: { en: 'Enter a valid email address.', sw: 'Weka anwani halali ya barua pepe.', plain: 'Enter a valid email address.' },
  organisationError: { en: 'Say which office you are replying for.', sw: 'Taja ofisi unayojibu kwa niaba yake.', plain: 'Say which office you are replying for.' },
  pageError: { en: 'Enter a public page link from AuditGava.', sw: 'Weka kiungo cha ukurasa wa umma wa AuditGava.', plain: 'Enter a public page link from AuditGava.' },
  messageError: { en: 'Tell us what is wrong, in up to 5,000 characters.', sw: 'Tuambie kosa ni lipi, kwa herufi zisizozidi 5,000.', plain: 'Tell us what is wrong, in up to 5,000 characters.' },
  evidenceError: { en: 'Use a full link starting with https:// or http://.', sw: 'Weka kiungo kamili kinachoanza na https:// au http://.', plain: 'Use a full link starting with https:// or http://.' },
  retry: { en: 'Try again', sw: 'Jaribu tena', plain: 'Try again' },
  more: { en: 'Send another', sw: 'Tuma wasilisho jingine', plain: 'Send another' },
  older: { en: 'Show older entries', sw: 'Pakia mawasilisho ya awali', plain: 'Show older entries' },
} as const satisfies Record<string, Record<Lang, string>>;

export type CorrectionsMessage = keyof typeof messages;

export function correctionsText(lang: Lang, key: CorrectionsMessage) {
  return messages[key][lang];
}
