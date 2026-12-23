import type { Lang } from '@/lib/i18n/messages';

/**
 * Short names for the ten ministry groups and the offices and funds the
 * Auditor-General reports on. The full official name is always printed beside
 * the findings. The Kiswahili is a draft until a fluent reader has checked it.
 */
type Named = { en: string; sw: string };

export const MINISTRY_GROUPS = [
  { slug: 'education', name: { en: 'Education', sw: 'Elimu' },
    about: { en: 'Schools, teachers, universities and colleges.', sw: 'Shule, walimu, vyuo vikuu na vyuo vya ufundi.' } },
  { slug: 'energy-roads-ict', name: { en: 'Energy, roads and ICT', sw: 'Nishati, barabara na TEHAMA' },
    about: { en: 'Roads, housing, transport, electricity and ICT.', sw: 'Barabara, makazi, uchukuzi, umeme na TEHAMA.' } },
  { slug: 'public-administration', name: { en: 'Public administration', sw: 'Utawala wa umma' },
    about: { en: 'The Treasury, pensions, Parliament, foreign affairs and economic planning.', sw: 'Hazina, pensheni, Bunge, mambo ya nje na mipango ya uchumi.' } },
  { slug: 'justice-law-order', name: { en: 'Justice, law and order', sw: 'Haki, sheria na utulivu' },
    about: { en: 'Police, prisons, courts, elections and internal security.', sw: 'Polisi, magereza, mahakama, uchaguzi na usalama wa ndani.' } },
  { slug: 'national-security', name: { en: 'National security', sw: 'Usalama wa taifa' },
    about: { en: 'Defence and the intelligence service.', sw: 'Ulinzi na huduma ya ujasusi.' } },
  { slug: 'health', name: { en: 'Health', sw: 'Afya' },
    about: { en: 'Hospitals, medicines, vaccines and public health.', sw: 'Hospitali, dawa, chanjo na afya ya umma.' } },
  { slug: 'agriculture', name: { en: 'Agriculture', sw: 'Kilimo' },
    about: { en: 'Farming, land, livestock and fisheries.', sw: 'Kilimo, ardhi, mifugo na uvuvi.' } },
  { slug: 'environment-water', name: { en: 'Environment and water', sw: 'Mazingira na maji' },
    about: { en: 'Water, forests, wildlife, irrigation and mining.', sw: 'Maji, misitu, wanyamapori, umwagiliaji na madini.' } },
  { slug: 'social-protection', name: { en: 'Social protection', sw: 'Ulinzi wa jamii' },
    about: { en: 'Cash for older people, children, sports, youth and labour.', sw: 'Pesa za wazee, watoto, michezo, vijana na kazi.' } },
  { slug: 'trade-economy', name: { en: 'Trade and economy', sw: 'Biashara na uchumi' },
    about: { en: 'Tourism, small business, industry and cooperatives.', sw: 'Utalii, biashara ndogo, viwanda na vyama vya ushirika.' } },
] as const satisfies readonly { slug: string; name: Named; about: Named }[];

export type MinistryGroupSlug = typeof MINISTRY_GROUPS[number]['slug'];

export const ministryGroup = (slug: string) => MINISTRY_GROUPS.find(group => group.slug === slug);
export const isMinistryGroup = (slug: string): slug is MinistryGroupSlug => ministryGroup(slug) !== undefined;

interface OfficeName {
  /** On the group's page */
  name: string;
  /** In the middle of an English sentence, when it isn't the name in small letters */
  within?: string;
  /** On the page of every ministry, when it differs */
  listed?: string;
  sw: string;
}

/** By the vote number the auditor files each office under. */
export const OFFICE_NAMES: Record<string, OfficeName> = {
  '1066': { name: 'Schools', listed: 'Basic Education', sw: 'Shule' },
  '2091': { name: 'Teachers', listed: 'Teachers (TSC)', sw: 'Walimu' },
  '1065': { name: 'Universities', listed: 'Higher Education', sw: 'Vyuo vikuu' },
  '1064': { name: 'Colleges', listed: 'Technical Training', sw: 'Vyuo vya ufundi' },

  '1091': { name: 'Roads', sw: 'Barabara' },
  '1092': { name: 'Transport', sw: 'Uchukuzi' },
  '1093': { name: 'Shipping', sw: 'Usafiri wa majini' },
  '1094': { name: 'Housing', sw: 'Makazi' },
  '1095': { name: 'Public works', listed: 'Public Works', sw: 'Ujenzi wa umma' },
  '1122': { name: 'ICT', within: 'ICT', sw: 'TEHAMA' },
  '1123': { name: 'Broadcasting', sw: 'Utangazaji' },
  '1152': { name: 'Energy', sw: 'Nishati' },
  '1193': { name: 'Petroleum', sw: 'Petroli' },

  '1071': { name: 'The National Treasury', within: 'the National Treasury', sw: 'Hazina ya Taifa' },
  '1072': { name: 'Economic planning', listed: 'Economic Planning', sw: 'Mipango ya uchumi' },
  '1011': { name: 'The President’s office', within: 'the President’s office', sw: 'Ofisi ya Rais' },
  '1012': { name: 'The Deputy President’s office', within: 'the Deputy President’s office', sw: 'Ofisi ya Naibu Rais' },
  '1013': { name: 'Prime Cabinet Secretary', within: 'the Prime Cabinet Secretary’s office', sw: 'Mkuu wa Mawaziri' },
  '1014': { name: 'Parliamentary affairs', listed: 'Parliamentary Affairs', sw: 'Masuala ya Bunge' },
  '1015': { name: 'Performance and delivery', listed: 'Performance and Delivery', sw: 'Utendaji na utekelezaji' },
  '1016': { name: 'Cabinet affairs', within: 'Cabinet affairs', listed: 'Cabinet Affairs', sw: 'Masuala ya Baraza la Mawaziri' },
  '1017': { name: 'State House', within: 'State House', sw: 'Ikulu' },
  '1032': { name: 'Devolution', sw: 'Ugatuzi' },
  '1053': { name: 'Foreign affairs', listed: 'Foreign Affairs', sw: 'Mambo ya nje' },
  '1054': { name: 'Kenyans abroad', within: 'the department for Kenyans abroad', listed: 'Diaspora Affairs', sw: 'Wakenya walio nje' },
  '1213': { name: 'Public service', listed: 'Public Service', sw: 'Utumishi wa umma' },
  '2041': { name: 'Parliamentary Service Commission', within: 'the Parliamentary Service Commission', sw: 'Tume ya Huduma za Bunge' },
  '2042': { name: 'The National Assembly', within: 'the National Assembly', sw: 'Bunge la Taifa' },
  '2043': { name: 'Parliamentary Joint Services', within: 'the Parliamentary Joint Services', sw: 'Huduma za Pamoja za Bunge' },
  '2044': { name: 'The Senate', within: 'the Senate', sw: 'Seneti' },
  '2061': { name: 'Revenue commission (CRA)', within: 'the revenue commission (CRA)', sw: 'Tume ya ugavi wa mapato (CRA)' },
  '2071': { name: 'Public Service Commission', within: 'the Public Service Commission', sw: 'Tume ya Utumishi wa Umma' },
  '2081': { name: 'Salaries commission (SRC)', within: 'the salaries commission (SRC)', sw: 'Tume ya mishahara (SRC)' },
  '2121': { name: 'Controller of Budget', within: 'the Controller of Budget’s office', sw: 'Msimamizi wa Bajeti' },
  '2131': { name: 'Ombudsman', within: 'the Ombudsman’s office', sw: 'Tume ya Haki za Kiutawala' },

  '1023': { name: 'Prisons', sw: 'Magereza' },
  '1024': { name: 'Immigration', sw: 'Uhamiaji' },
  '1025': { name: 'National Police Service', within: 'the National Police Service', sw: 'Huduma ya Taifa ya Polisi' },
  '1026': { name: 'Internal security', listed: 'Internal Security', sw: 'Usalama wa ndani' },
  '1252': { name: 'State Law Office', within: 'the State Law Office', sw: 'Ofisi ya Mwanasheria Mkuu' },
  '1261': { name: 'The Judiciary', within: 'the Judiciary', sw: 'Mahakama' },
  '1271': { name: 'Anti-corruption commission (EACC)', within: 'the anti-corruption commission (EACC)', sw: 'Tume ya kupambana na ufisadi (EACC)' },
  '1291': { name: 'Public prosecutions', within: 'the public prosecutor’s office', listed: 'Public Prosecutions', sw: 'Mashtaka ya umma' },
  '1311': { name: 'Registrar of Political Parties', within: 'the office of the Registrar of Political Parties', sw: 'Msajili wa Vyama vya Siasa' },
  '1321': { name: 'Witness protection', listed: 'Witness Protection', sw: 'Ulinzi wa mashahidi' },
  '2011': { name: 'Human rights commission', within: 'the human rights commission', sw: 'Tume ya haki za binadamu' },
  '2031': { name: 'Electoral commission (IEBC)', within: 'the electoral commission (IEBC)', sw: 'Tume ya uchaguzi (IEBC)' },
  '2051': { name: 'Judicial Service Commission', within: 'the Judicial Service Commission', sw: 'Tume ya Huduma za Mahakama' },
  '2101': { name: 'Police Service Commission', within: 'the National Police Service Commission', sw: 'Tume ya Huduma ya Polisi' },
  '2141': { name: 'Gender and equality commission', within: 'the gender and equality commission', sw: 'Tume ya jinsia na usawa' },
  '2151': { name: 'Police oversight (IPOA)', within: 'the police oversight authority (IPOA)', sw: 'Uangalizi wa polisi (IPOA)' },

  '1041': { name: 'Defence', sw: 'Ulinzi' },
  '1281': { name: 'Intelligence service (NIS)', within: 'the intelligence service (NIS)', sw: 'Huduma ya ujasusi (NIS)' },

  '1082': { name: 'Medical services', listed: 'Medical Services', sw: 'Huduma za matibabu' },
  '1083': { name: 'Public health', listed: 'Public Health', sw: 'Afya ya umma' },

  '1112': { name: 'Lands', sw: 'Ardhi' },
  '1162': { name: 'Livestock', sw: 'Mifugo' },
  '1166': { name: 'Fisheries', sw: 'Uvuvi' },
  '1169': { name: 'Agriculture', sw: 'Kilimo' },
  '2021': { name: 'National Land Commission', within: 'the National Land Commission', sw: 'Tume ya Taifa ya Ardhi' },

  '1104': { name: 'Irrigation', sw: 'Umwagiliaji' },
  '1109': { name: 'Water', sw: 'Maji' },
  '1192': { name: 'Mining', sw: 'Madini' },
  '1203': { name: 'Wildlife', sw: 'Wanyamapori' },
  '1331': { name: 'Environment', sw: 'Mazingira' },
  '1332': { name: 'Forestry', sw: 'Misitu' },

  '1132': { name: 'Sports', sw: 'Michezo' },
  '1134': { name: 'Culture and arts', listed: 'Culture and Arts', sw: 'Utamaduni na sanaa' },
  '1135': { name: 'Youth', within: 'youth affairs', sw: 'Vijana' },
  '1184': { name: 'Labour', sw: 'Kazi' },
  '1185': { name: 'Social protection', listed: 'Social Protection', sw: 'Ulinzi wa jamii' },
  '1212': { name: 'Gender', within: 'gender affairs', sw: 'Jinsia' },

  '1036': { name: 'Arid lands', listed: 'Arid Lands', sw: 'Maeneo kame' },
  '1173': { name: 'Cooperatives', sw: 'Vyama vya ushirika' },
  '1174': { name: 'Trade', sw: 'Biashara' },
  '1175': { name: 'Industry', sw: 'Viwanda' },
  '1176': { name: 'Small business', sw: 'Biashara ndogo' },
  '1177': { name: 'Investment', sw: 'Uwekezaji' },
  '1202': { name: 'Tourism', sw: 'Utalii' },
  '1221': { name: 'East African Community', within: 'East African Community affairs', sw: 'Jumuiya ya Afrika Mashariki' },

  // Funds, revenue accounts and staff loan schemes: "The rest of its accounts"
  '1071-2': { name: 'The government’s main bank account', within: 'the government’s main bank account', sw: 'Akaunti kuu ya benki ya serikali' },
  '1071-3': { name: 'Paying public debt', within: 'the account for paying public debt', sw: 'Malipo ya deni la umma' },
  '1071-4': { name: 'Taxes collected', within: 'the taxes collected', sw: 'Kodi zilizokusanywa' },
  '1071-5': { name: 'Foreign loans and grants received', within: 'the foreign loans and grants received', sw: 'Mikopo na misaada iliyopokelewa kutoka nje' },
  '1071-6': { name: 'Money from state companies', within: 'the money from state companies', sw: 'Pesa kutoka mashirika ya serikali' },
  '1071-7': { name: 'East Africa tourist visa fees', within: 'the East Africa tourist visa fees', sw: 'Ada za visa ya utalii ya Afrika Mashariki' },
  '1071-8': { name: 'eCitizen money', within: 'the eCitizen money', sw: 'Pesa za eCitizen' },
  '1071-9': { name: 'Loans the government has guaranteed', within: 'the list of loans the government has guaranteed', sw: 'Mikopo iliyodhaminiwa na serikali' },
  '1071-10': { name: 'Salaries and other fixed payments', within: 'salaries and other fixed payments', sw: 'Mishahara na malipo mengine ya lazima' },
  '1071-11': { name: 'Paying pensions', within: 'the account for paying pensions', sw: 'Malipo ya pensheni' },
  '1071-12': { name: 'Money collected by the pensions department', within: 'the money collected by the pensions department', sw: 'Pesa zilizokusanywa na idara ya pensheni' },
  '2041-2': { name: 'Parliament’s home loan fund', within: 'Parliament’s home loan fund', sw: 'Hazina ya mikopo ya nyumba ya Bunge' },
  '2041-3': { name: 'Parliament’s car loan fund', within: 'Parliament’s car loan fund', sw: 'Hazina ya mikopo ya magari ya Bunge' },
  '2061-2': { name: 'Revenue commission’s staff home loans', within: 'the revenue commission’s staff home loans', sw: 'Mikopo ya nyumba ya wafanyakazi wa tume ya mapato' },
  '2061-3': { name: 'Revenue commission’s staff car loans', within: 'the revenue commission’s staff car loans', sw: 'Mikopo ya magari ya wafanyakazi wa tume ya mapato' },
  '2071-2': { name: 'Public Service Commission’s staff home loans', within: 'the Public Service Commission’s staff home loans', sw: 'Mikopo ya nyumba ya wafanyakazi wa Tume ya Utumishi wa Umma' },
  '2071-3': { name: 'Public Service Commission’s staff car loans', within: 'the Public Service Commission’s staff car loans', sw: 'Mikopo ya magari ya wafanyakazi wa Tume ya Utumishi wa Umma' },
  '2081-2': { name: 'Salaries commission’s staff loans', within: 'the salaries commission’s staff loans', sw: 'Mikopo ya wafanyakazi wa tume ya mishahara' },
  '2121-2': { name: 'Controller of Budget’s staff loans', within: 'the Controller of Budget’s staff loans', sw: 'Mikopo ya wafanyakazi wa Msimamizi wa Bajeti' },
  '1024-2': { name: 'Money collected by immigration', within: 'the money collected by immigration', sw: 'Pesa zilizokusanywa na uhamiaji' },
  '1025-2': { name: 'Money collected by the police', within: 'the money collected by the police', sw: 'Pesa zilizokusanywa na polisi' },
  '1026-2': { name: 'Money collected by internal security', within: 'the money collected by internal security', sw: 'Pesa zilizokusanywa na usalama wa ndani' },
  '1252-2': { name: 'Money collected by the State Law Office', within: 'the money collected by the State Law Office', sw: 'Pesa zilizokusanywa na Ofisi ya Mwanasheria Mkuu' },
  '1252-4': { name: 'Money collected by the business registry', within: 'the money collected by the business registry', sw: 'Pesa zilizokusanywa na msajili wa biashara' },
  '1252-5': { name: 'Public Trustee, who looks after dead people’s property', within: 'the Public Trustee’s accounts', sw: 'Mdhamini wa Umma, anayesimamia mali za marehemu' },
  '1261-2': { name: 'Money collected by the courts', within: 'the money collected by the courts', sw: 'Pesa zilizokusanywa na mahakama' },
  '1261-3': { name: 'Deposits held by the courts', within: 'the deposits held by the courts', sw: 'Amana zilizowekwa mahakamani' },
  '1261-4': { name: 'Judiciary’s staff loans', within: 'the Judiciary’s staff loans', sw: 'Mikopo ya wafanyakazi wa Mahakama' },
  '1271-2': { name: 'Anti-corruption commission’s staff loans', within: 'the anti-corruption commission’s staff loans', sw: 'Mikopo ya wafanyakazi wa tume ya kupambana na ufisadi' },
  '1291-2': { name: 'Public prosecutor’s staff loans', within: 'the public prosecutor’s staff loans', sw: 'Mikopo ya wafanyakazi wa kiongozi wa mashtaka' },
  '1311-2': { name: 'Political parties registrar’s staff loans', within: 'the political parties registrar’s staff loans', sw: 'Mikopo ya wafanyakazi wa msajili wa vyama vya siasa' },
  '1321-2': { name: 'Witness protection agency’s staff home loans', within: 'the witness protection agency’s staff home loans', sw: 'Mikopo ya nyumba ya wafanyakazi wa ulinzi wa mashahidi' },
  '1321-3': { name: 'Witness protection agency’s staff car loans', within: 'the witness protection agency’s staff car loans', sw: 'Mikopo ya magari ya wafanyakazi wa ulinzi wa mashahidi' },
  '2011-3': { name: 'Human rights commission’s staff loans', within: 'the human rights commission’s staff loans', sw: 'Mikopo ya wafanyakazi wa tume ya haki za binadamu' },
  '2031-2': { name: 'Elections commission’s staff loans', within: 'the elections commission’s staff loans', sw: 'Mikopo ya wafanyakazi wa tume ya uchaguzi' },
  '2101-2': { name: 'Police Service Commission’s staff home loans', within: 'the Police Service Commission’s staff home loans', sw: 'Mikopo ya nyumba ya wafanyakazi wa Tume ya Huduma ya Polisi' },
  '2151-2': { name: 'Police oversight authority’s staff loans', within: 'the police oversight authority’s staff loans', sw: 'Mikopo ya wafanyakazi wa uangalizi wa polisi' },
  '1041-2': { name: 'Money collected by Defence', within: 'the money collected by Defence', sw: 'Pesa zilizokusanywa na Ulinzi' },
  '1112-2': { name: 'Money collected by Lands', within: 'the money collected by Lands', sw: 'Pesa zilizokusanywa na Ardhi' },
  '2021-3': { name: 'National Land Commission’s staff housing fund', within: 'the National Land Commission’s staff housing fund', sw: 'Hazina ya nyumba za wafanyakazi wa Tume ya Ardhi' },
  '2021-4': { name: 'National Land Commission’s staff car loans', within: 'the National Land Commission’s staff car loans', sw: 'Mikopo ya magari ya wafanyakazi wa Tume ya Ardhi' },
  '1192-2': { name: 'Money collected from mining', within: 'the money collected from mining', sw: 'Pesa zilizokusanywa kutoka madini' },
};

/** The orders that were drawn. Other groups start with the worst verdict, then the biggest amount. */
export const OFFICE_ORDER: Partial<Record<MinistryGroupSlug, readonly string[]>> = {
  education: ['1066', '2091', '1065', '1064'],
  health: ['1082', '1083'],
};

/** The office an account belongs to: `1066` for its project `1066-3`. */
export const officeOf = (account: string) => account.split('-')[0];

/** "The Office of the Controller of Budget" and "State Department for Mining" without the words before the name. */
const bare = (name: string) => name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim()
  .replace(/^(?:the )?(?:state department (?:for|of) |ministry of |office of )?(?:the )?/, '');

/** Does the auditor's name for an account name this office? Only the first three words count, as the report varies the rest. */
export const namesOffice = (account: string, office: string) => {
  const name = bare(office).split(' ').slice(0, 3).join(' ');
  return name.length > 0 && ` ${account.toLowerCase().replace(/&/g, 'and').replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ')} `.includes(` ${name} `);
};

const NUMBERED = String.raw`(?:N[oO]s?\b|Numbers?\b|ID\b|\d)`;
/** Where the loan or grant number begins inside one part of a name. */
const FROM_NUMBER = new RegExp(String.raw`[,\s]*\b(?:(?:Project|Grant|Credit|Loan|IDA|IBRD|IFAD|ADB|SIDA|CR|Cr|FED|KEN-[A-Z]-TNT|Reference)[\s./:-]*)+${NUMBERED}.*$|\s+(?:Reference:|No\.\s?\S*\d.*|KEN-\S+.*|P-[A-Z0-9]{2}-.*|ID NO.*|IDA Loan|IDA Cr .*|EU)$`);
/** A part that is only a code, such as "7447-KE" or "CKE 1035.01.G". */
const ONLY_CODE = /^(?:No\.?\s?\d+|KE|KE and|CKE [\d.A-Z]+|KDEAP|AFDB|JICA|Kenya|[\dA-Z-]*\d[\dA-Z-]*(?:-KE)?)$/;

/**
 * An account's name without its loan and grant numbers, for a list. The full
 * name is printed with its findings.
 */
export function accountName(full: string): string {
  let name = full.replace(/\s+/g, ' ').trim()
    // The report's own text breaks some first letters off: "A DB", "E U", "G OK".
    .replace(/^([A-Z]) ([A-Z]+)(?=[\s/-])/, '$1$2');
  for (let before = ''; before !== name;) {
    before = name;
    name = name.replace(/\s*\(([^()]*)\)/g, (whole, inside: string) =>
      /\d{3}|\b(?:No|Nos|Number|Credit|Loan|Grant)\b/i.test(inside) ? '' : whole);
  }
  const [first, ...rest] = name.replace(/\s*\([^()]*$/, '').split(/\s*[-–]\s+|\s+[-–]\s*/).filter(Boolean);
  const parts = [first, ...rest].map(part => part.replace(FROM_NUMBER, '').replace(/[,\s]+$/, '').trim())
    .map(part => part.endsWith(')') && !part.includes('(') ? part.slice(0, -1) : part)
    .filter((part, i) => part && (i === 0 || (!ONLY_CODE.test(part) && !/^(?:The )?Nation(?:al)? Treasury$|^State Department\b/i.test(part))));
  // "Global Fund" alone would not tell one grant from another.
  return parts.join(' – ') || full;
}

/** The name on a card or in a list. */
export function officeName(account: { id: string; name: string }, lang: Lang, listed = false): string {
  const known = OFFICE_NAMES[account.id];
  if (!known) return accountName(account.name).replace(/^State Department for (?:the )?/i, '');
  return lang === 'sw' ? known.sw : (listed && known.listed) || known.name;
}

/** The same name in the middle of a sentence. */
export function officeWithin(account: { id: string; name: string }, lang: Lang): string {
  const known = OFFICE_NAMES[account.id];
  if (!known) return accountName(account.name);
  if (lang === 'sw') return known.sw;
  return known.within ?? known.name.toLowerCase();
}
