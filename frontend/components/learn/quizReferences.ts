type QuizReference =
  | { article: number; clause?: string }
  | { href: string; label: string };

const constitutionPdf = 'https://parliament.go.ke/sites/default/files/2025-04/The_Constitution_of_Kenya_2010.pdf';

export const quizReferences = new Map<string, readonly QuizReference[]>([
  ['const-1', [{ href: `${constitutionPdf}#page=192`, label: 'Constitution of Kenya · Promulgation' }]],
  ['const-2', [{ href: `${constitutionPdf}#page=10`, label: 'Constitution of Kenya · Contents' }]],
  ['const-3', [{ article: 255, clause: '(2)' }]],
  ['const-4', [{ article: 19 }]],
  ['const-5', [{ article: 2, clause: '(1)' }]],
  ['const-6', [{ article: 1, clause: '(1)' }]],
  ['gov-1', [{ article: 1, clause: '(3)' }]],
  ['gov-2', [{ article: 97, clause: '(1)' }]],
  ['gov-3', [{ article: 98, clause: '(1)' }]],
  ['gov-4', [{ article: 161, clause: '(2)(a)' }, { article: 163, clause: '(1)(a)' }]],
  ['gov-5', [{ article: 152, clause: '(1)(d)' }]],
  ['gov-6', [{ article: 145, clause: '(7)' }]],
  ['dev-1', [{ article: 6, clause: '(1)' }, { href: `${constitutionPdf}#page=164`, label: 'Constitution of Kenya · First Schedule' }]],
  ['dev-2', [{ article: 203, clause: '(2)–(3)' }]],
  ['dev-3', [{ article: 216, clause: '(1)(a)' }]],
  ['dev-4', [{ href: `${constitutionPdf}#page=172`, label: 'Constitution of Kenya · Fourth Schedule' }]],
  ['dev-5', [{ article: 204, clause: '(1)–(2)' }]],
  ['dev-6', [{ article: 179, clause: '(2), (4)' }]],
  ['fin-1', [{ href: 'https://www.kra.go.ke/about-kra?lang=en', label: 'Kenya Revenue Authority · Mandate' }]],
  ['fin-2', [{ article: 228, clause: '(4)–(5)' }]],
  ['fin-3', [{ href: 'https://www.kra.go.ke/individual/filing-paying/types-of-taxes/value-added-tax', label: 'Kenya Revenue Authority · VAT' }]],
  ['fin-4', [{ href: 'https://www.imf.org/external/datamapper/GGXWDG_NGDP@WEO/KEN', label: 'IMF World Economic Outlook · Kenya' }]],
  ['fin-5', [{ article: 229, clause: '(4), (7)' }]],
  ['fin-6', [{ article: 206, clause: '(1)' }]],
  ['rights-1', [{ article: 35, clause: '(1)' }]],
  ['rights-2', [{ article: 83, clause: '(1)' }, { article: 260 }]],
  ['rights-3', [{ article: 27, clause: '(8)' }]],
  ['rights-4', [{ article: 33, clause: '(1)' }]],
  ['rights-5', [{ article: 25 }]],
  ['rights-6', [{ article: 43, clause: '(1)' }]],
  ['acc-1', [{ article: 73 }]],
  ['acc-2', [{ article: 79 }, { href: 'https://eacc.go.ke/default/about-us/', label: 'Ethics and Anti-Corruption Commission · Mandate' }]],
  ['acc-3', [{ article: 104, clause: '(1)–(2)' }]],
  ['acc-4', [{ href: 'https://www.ombudsman.go.ke/mandate', label: 'Commission on Administrative Justice · Mandate' }]],
  ['acc-5', [{ href: 'https://www.issai.org/wp-content/uploads/2020/12/ISSAI-200-English.pdf', label: 'INTOSAI · Financial Audit Principles, paragraph 60' }]],
  ['acc-6', [
    { article: 118, clause: '(1)(b)' },
    { article: 196, clause: '(1)(b)' },
    { article: 201, clause: '(a)' },
    { href: 'https://ombudsman.go.ke/sites/default/files/2023-09/CountyGovernmentsAct17of2012.pdf', label: 'County Governments Act · Section 115' },
  ]],
]);
