/** Facts on Learn that the 22 December 2026 figures check found wrong or unsourced. */
import { quizReferences } from '@/components/learn/quizReferences';
import { glossaryTerms } from '@/data/glossaryTerms';
import { getAllQuestions } from '@/data/quizData';
import { WORD_GROUPS } from '@/data/simpleWords';

// The three wrong lines sat in the glossary's examples. The word list has no examples now, so none may come back.
test('the wrong glossary lines are gone from the glossary and the word list', () => {
  const words = JSON.stringify([glossaryTerms, WORD_GROUPS]);
  expect(words).not.toMatch(/13\.0 trillion|public_debt/);
  expect(words).not.toMatch(/newly listed|listed firms/);
  expect(words).not.toContain('Tenders above KES 5M');
});

test('all 60 quiz questions name where the answer comes from', () => {
  const questions = getAllQuestions();
  expect(questions).toHaveLength(60);
  expect(questions.filter(({ id }) => !quizReferences.get(id)?.length)).toEqual([]);
  // imf.org refuses readers' automated checks; the Treasury report opens.
  expect(JSON.stringify(quizReferences.get('fin-4'))).toContain('Annual%20Public%20Debt%20Report%202025-2026.pdf#page=32');
});
