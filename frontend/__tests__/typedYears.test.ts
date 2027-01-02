/**
 * A new report reaches readers with no release, so no public page may have a
 * budget year typed into it. The years come from the server, and the typed ones
 * it falls back to stand in `lib/years.ts` alone.
 */
import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import ts from 'typescript';

/** Facts picked by hand from one year's report. Each says the year it is about, and a person changes it. */
const PICKED_BY_HAND = [
  'data/glossaryTerms.ts', 'data/learnFigures.ts', 'data/quizData.ts', 'components/learn/quizReferences.ts',
  'data/pages/audits.ts', 'data/pages/budget.ts', 'data/pages/buildings.ts', 'data/pages/countyNairobi.ts', 'data/pages/failedAccounts.ts',
  'data/pages/ministryFacts.ts', 'data/pages/sources.ts', 'data/pages/unaccounted.ts',
  'lib/i18n/messages/auditorGuide.ts', 'lib/i18n/messages/budgetGuide.ts', 'lib/i18n/messages/countyMoneyGuide.ts', 'lib/i18n/messages/unaccountedFunds.ts',
];
/** Not a choice of year: the one document a check accepts, or an example of how a year is written. */
const NOT_A_CHOICE = ['lib/api/civic.ts', 'lib/api/debt.ts', 'components/InfoTip.tsx'];

/** `2025-26`, `2025/26`, `2025-2026`, `FY 2025_26`. A date, such as 2026-06-30, is not one. */
export const typedYears = (words: string) => Array.from(words.matchAll(/(?<!\d)(20\d\d)(?:[-/_–]|%2F)(20)?(\d\d)(?!\d|-\d)/g))
  .filter(([, first, , second]) => (Number(first) + 1) % 100 === Number(second)).map(([found]) => found);

/** The code of a file without its comments. */
function code(file: string) {
  const source = readFileSync(file, 'utf8');
  return ts.transpileModule(source, { fileName: file, compilerOptions: { removeComments: true, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.Preserve } }).outputText;
}

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'app', 'components', 'data', 'hooks', 'lib'], { encoding: 'utf8' }).split('\n')
  .filter(file => /\.tsx?$/.test(file) && !/(^|\/)admin|kit-preview|\.test\.tsx?$/.test(file));

it('finds a year however it is written, and nothing in a date', () => {
  expect(typedYears("year: '2025-26', '2024/25', FY2025/2026, year=2024%2F25")).toEqual(['2025-26', '2024/25', '2025/2026', '2024%2F25']);
  expect(typedYears('2026-06-30 2020 to 2030 2025-27')).toEqual([]);
});

it('no public page has a year typed into it', () => {
  expect(files.length).toBeGreaterThan(300);
  const allowed = new Set(['lib/years.ts', ...PICKED_BY_HAND, ...NOT_A_CHOICE]);
  const found = files.filter(file => !allowed.has(file)).flatMap(file => typedYears(code(file)).map(year => `${file}: ${year}`));
  expect(found).toEqual([]);
});

it('the list of exceptions has no file that is no longer one', () => {
  const stale = [...PICKED_BY_HAND, ...NOT_A_CHOICE, 'lib/years.ts'].filter(file => !files.includes(file) || !typedYears(code(file)).length);
  expect(stale).toEqual([]);
});
