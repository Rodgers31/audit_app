/** Facts on Learn that the 22 December 2026 figures check found wrong or unsourced. */
import { quizReferences } from '@/components/learn/quizReferences';
import { glossaryById } from '@/data/glossaryTerms';
import { getAllQuestions } from '@/data/quizData';

const examples = (id: string) => JSON.stringify(glossaryById.get(id)!.examples);

test('public debt is the total the Treasury publishes, with its date', () => {
  expect(examples('debt')).toContain('KES 13.53 trillion on 30 September 2026');
  // The live figure behind "public_debt" adds up the loan register instead.
  expect(examples('debt')).not.toContain('public_debt');
});

test('no reduced tax rate for newly listed companies', () => {
  expect(examples('taxation')).not.toMatch(/listed|15%/);
});

test('tender limits follow the 2020 regulations', () => {
  expect(examples('procurement')).not.toContain('Tenders above KES 5M');
  expect(examples('procurement')).toMatch(/quotations: up to KES 3 million for goods or services, and KES 5 million for works/);
  expect(examples('procurement')).toMatch(/KES 30 million of goods or works, or KES 20 million of services/);
});

test('all 60 quiz questions name where the answer comes from', () => {
  const questions = getAllQuestions();
  expect(questions).toHaveLength(60);
  expect(questions.filter(({ id }) => !quizReferences.get(id)?.length)).toEqual([]);
  // imf.org refuses readers' automated checks; the Treasury report opens.
  expect(JSON.stringify(quizReferences.get('fin-4'))).toContain('Annual%20Public%20Debt%20Report%202025-2026.pdf#page=32');
});
