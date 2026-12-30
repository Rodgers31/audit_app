/** The word list, the quiz, "Who does what" and the questions people ask. */
import PopularQuestions from '@/components/learn/PopularQuestions';
import Quiz from '@/components/learn/Quiz';
import { DAILY_QUIZ_STORAGE_KEY, dailyQuizDay, dailyQuizQuestions } from '@/components/learn/quizDaily';
import { quizReferences } from '@/components/learn/quizReferences';
import SimpleWords from '@/components/learn/SimpleWords';
import WhoDoesWhat from '@/components/learn/WhoDoesWhat';
import { findChapterForArticle } from '@/data/constitution';
import { glossaryTerms } from '@/data/glossaryTerms';
import { getAllQuestions, quizCategories } from '@/data/quizData';
import { WORD_GROUPS } from '@/data/simpleWords';
import { JOBS, PROBLEMS } from '@/data/whoDoesWhat';
import { fireEvent, render, screen, within } from '@testing-library/react';

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/learn');
});

describe('words made simple', () => {
  test('has the 32 words, and every older address still lands on one', () => {
    const { container } = render(<SimpleWords />);
    expect(screen.getByText(/^32 words you will meet/)).toBeInTheDocument();
    expect(WORD_GROUPS.map(group => group.words.length)).toEqual([5, 6, 8, 10, 3]);
    for (const { id } of glossaryTerms) expect(container.querySelector(`#term-${id}`)).not.toBeNull();
    const ids = Array.from(container.querySelectorAll('[id^="term-"]')).map(element => element.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('finds a word by the name reports use', () => {
    render(<SimpleWords />);
    const search = screen.getByRole('searchbox', { name: 'Find a word' });
    fireEvent.change(search, { target: { value: 'adverse' } });
    expect(screen.getAllByRole('term').map(term => term.textContent)).toEqual(['Accounts are wrong']);
    fireEvent.change(search, { target: { value: 'zebra' } });
    expect(screen.queryByRole('term')).not.toBeInTheDocument();
    expect(screen.getByText(/Nothing found for “zebra”/)).toBeInTheDocument();
  });
});

describe('the quiz', () => {
  const options = () => within(screen.getByRole('group', { name: 'Answers' })).getAllByRole('button');

  test('today’s four questions: marks one answer, shows its source, and keeps the score', () => {
    render(<Quiz />);
    const questions = dailyQuizQuestions(dailyQuizDay());
    expect(questions).toHaveLength(4);
    questions.forEach((question, index) => {
      expect(screen.getByText(`Question ${index + 1} of 4`)).toBeInTheDocument();
      const wrong = (question.correctIndex + 1) % 4;
      const pick = index === 0 ? wrong : question.correctIndex;
      fireEvent.click(options()[pick]!);
      fireEvent.click(options()[question.correctIndex]!);
      expect(options()[question.correctIndex]).toHaveAttribute('data-mark', 'right');
      if (index === 0) expect(options()[wrong]).toHaveTextContent('Not this one');
      expect(screen.getByText(question.explanation)).toBeInTheDocument();
      expect(within(screen.getByRole('status')).getAllByRole('link').length).toBeGreaterThan(0);
      expect(screen.getByText(`You have ${index} right so far.`)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: index < 3 ? 'Next question' : 'See your score' }));
    });
    expect(screen.getByRole('heading', { name: 'You got 3 of 4 right.' })).toHaveFocus();
    expect(JSON.parse(localStorage.getItem(DAILY_QUIZ_STORAGE_KEY)!)).toEqual({ day: dailyQuizDay(), score: 3 });
  });

  test('a topic opens its ten questions, and "How hard?" narrows them', () => {
    render(<Quiz />);
    expect(screen.getAllByText('10 questions')).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'Hard' }));
    const hard = quizCategories[0]!.questions.filter(question => question.difficulty === 'hard').length;
    // Some days "The Constitution" is also one of today's answers; the topics are the list.
    const topic = screen.getAllByRole('button', { name: 'The Constitution' }).filter(button => button.closest('li'));
    expect(topic).toHaveLength(1);
    fireEvent.click(topic[0]!);
    expect(screen.getByText(`Question 1 of ${hard}`)).toBeInTheDocument();
  });

  test('all 60 questions have four different answers and a source with its page', () => {
    const questions = getAllQuestions();
    expect(questions).toHaveLength(60);
    expect(Array.from(quizReferences.keys()).sort()).toEqual(questions.map(question => question.id).sort());
    for (const { id, options: answers, correctIndex } of questions) {
      expect(new Set(answers).size).toBe(4);
      expect(answers[correctIndex]).toBeTruthy();
      for (const reference of quizReferences.get(id)!) {
        if ('page' in reference) expect(reference.page).toBeGreaterThan(9);
        if ('article' in reference) expect(findChapterForArticle(reference.article)).toBeDefined();
      }
    }
  });
});

describe('who does what', () => {
  test('a problem names the office, the words of the law and who to ask next', () => {
    render(<WhoDoesWhat />);
    expect(screen.getByRole('button', { name: 'The clinic has no medicine' })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'My passport is late' }));
    expect(screen.getByRole('button', { name: 'The clinic has no medicine' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('heading', { name: 'This is the national government’s job' })).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: 'An envelope addressed to Department of Immigration' }).length).toBeGreaterThan(0);
    expect(screen.getByText('The Constitution lists “Immigration and citizenship” as a national job.')).toBeInTheDocument();
  });

  test('counties are Part 2 of the Fourth Schedule, pages 174 and 175; national is Part 1', () => {
    expect(PROBLEMS).toHaveLength(12);
    for (const { level, page } of PROBLEMS) expect(JOBS[level].pages).toContain(page);
  });
});

test('each question opens with the short answer, its page and a way to the article', () => {
  render(<PopularQuestions />);
  const question = screen.getByText('Can I ask to see public records?').closest('details')!;
  expect(question).toHaveTextContent('Yes. Every citizen can.');
  expect(within(question).getByRole('link', { name: 'Read Article 35', hidden: true })).toHaveAttribute('href', '/learn?article=35#constitution-book');
  expect(document.querySelectorAll('details')).toHaveLength(13);
  expect(document.body).not.toHaveTextContent('{year}');
});
