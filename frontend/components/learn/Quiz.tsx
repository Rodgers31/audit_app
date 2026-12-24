'use client';

import { Box, Button, Choices, LinkButton, Loading, Page, PageHeader } from '@/components/kit';
import { quizCategories, type QuizCategory, type QuizQuestion } from '@/data/quizData';
import { useLang } from '@/lib/i18n/LangProvider';
import { quizWord, type QuizWord } from '@/lib/i18n/messages/learnQuiz';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import styles from './learn.module.css';
import QuizCitation from './QuizCitation';
import { dailyQuizDay, dailyQuizQuestions, readDailyQuizScore, saveDailyQuizScore } from './quizDaily';
import type { QuizDebtQuestion } from './quizDebtQuestion';
import { shareScore } from './shareScore';

type Topic = 'constitution' | 'government' | 'devolution' | 'finance' | 'rights' | 'accountability';
type Hard = 'all' | QuizQuestion['difficulty'];

interface Round {
  /** The day, for today's questions */
  day?: string;
  topic?: Topic;
  questions: QuizQuestion[];
  index: number;
  answers: number[];
  done: boolean;
  /** Today's score from an earlier visit */
  saved?: number;
}

const HARD = [['all', 'all'], ['easy', 'easy'], ['medium', 'medium'], ['hard', 'hardest']] as const;

const today = (fresh = false): Round => {
  const day = dailyQuizDay();
  const saved = fresh ? undefined : readDailyQuizScore(day)?.score;
  return { day, questions: dailyQuizQuestions(day), index: 0, answers: [], done: saved !== undefined, saved };
};

function shuffled<T>(items: readonly T[]): T[] {
  const list = [...items];
  for (let index = list.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [list[index], list[other]] = [list[other]!, list[index]!];
  }
  return list;
}

export default function Quiz({ liveQuestion }: { liveQuestion?: QuizDebtQuestion }) {
  const { lang } = useLang();
  const word = (key: QuizWord, values?: Record<string, string | number>) => quizWord(lang, key, values);
  // The day comes from the reader's clock, so today's questions start in the browser.
  const [round, setRound] = useState<Round | null>(null);
  const [hard, setHard] = useState<Hard>('all');
  const [shareFailed, setShareFailed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    // A tab left open overnight gets the new day's questions, unless a round is under way.
    const check = () => setRound(now => !now || (now.day && now.day !== dailyQuizDay() && (now.done || !now.answers.length)) ? today() : now);
    check();
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, []);

  useLayoutEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    heading.current?.focus();
  }, [round]);

  const go = (next: Round) => { moved.current = true; setShareFailed(false); setRound(next); };
  const forTopic = ({ id, questions }: QuizCategory) => [
    ...(id === 'finance' && liveQuestion && (hard === 'all' || hard === liveQuestion.difficulty) ? [liveQuestion] : []),
    ...shuffled(questions.filter(question => hard === 'all' || question.difficulty === hard)),
  ];

  const current = round?.questions[round.index];
  const total = round?.questions.length ?? 0;
  const score = round ? round.saved ?? round.answers.filter((choice, index) => choice === round.questions[index]?.correctIndex).length : 0;
  const picked = round?.answers[round.index];
  const answered = picked !== undefined;

  function next() {
    if (!round) return;
    if (round.index + 1 < total) return go({ ...round, index: round.index + 1 });
    if (round.day) saveDailyQuizScore({ day: round.day, score });
    go({ ...round, done: true });
  }

  function share() {
    setShareFailed(false);
    shareScore(word('shareCard', { score, total: round?.done ? total : round?.answers.length ?? 0 })).catch(() => setShareFailed(true));
  }

  let body = <Loading title={word('today')} label={word('today')} height={300} />;
  if (round?.done) body = (
    <div className={styles.quiz}>
      <h3 ref={heading} tabIndex={-1}>{word('result', { score, total })}</h3>
      {round.day && <p>{word('comeBack')}</p>}
      <div className={styles.quizNext}>
        <Button kind='main' onClick={() => go(round.day ? today(true) : { ...round, questions: shuffled(round.questions), index: 0, answers: [], done: false })}>{word('again')}</Button>
        {!round.day && <Button onClick={() => go(today())}>{word('backToday')}</Button>}
      </div>
    </div>
  );
  else if (round && current) {
    const language = current.language ?? 'en';
    body = (
      <div className={styles.quiz}>
        <div className={styles.quizTop}>
          <p>{word('position', { current: round.index + 1, total })}</p>
          <div aria-hidden='true'>{round.questions.map((question, index) => <i key={question.id} data-on={index <= round.index ? '' : undefined} />)}</div>
        </div>
        <h3 ref={heading} tabIndex={-1} lang={language}>{current.question}</h3>
        {current.context && <p lang={language}>{current.context}</p>}
        <div role='group' aria-label={word('answers')} className={styles.options}>
          {current.options.map((option, index) => {
            const mark = !answered ? undefined : index === current.correctIndex ? 'right' : index === picked ? 'wrong' : undefined;
            return (
              <button key={option} type='button' data-mark={mark} aria-disabled={answered}
                onClick={() => { if (!answered) setRound({ ...round, answers: [...round.answers, index] }); }}>
                <span lang={language}>{option}</span>
                {mark === 'wrong' && <span>{word('wrong')}</span>}
                {mark === 'right' && <svg width='18' height='18' viewBox='0 0 18 18' fill='none' stroke='currentColor' strokeWidth='2.6' role='img' aria-label={word('right')}><path d='M3 9.5l4 4 8-9' /></svg>}
              </button>
            );
          })}
        </div>
        <div role='status' className={styles.why}>
          {answered && <>
            <span className='sr-only'>{word(picked === current.correctIndex ? 'right' : 'wrong')}. {word('rightAnswer', { answer: current.options[current.correctIndex]! })}</span>
            <p lang={language}>{current.explanation}</p>
            <div><QuizCitation question={current} /></div>
          </>}
        </div>
        {answered && <div className={styles.quizNext}><Button kind='main' onClick={next}>{word(round.index + 1 < total ? 'next' : 'finish')}</Button></div>}
      </div>
    );
  }

  return (
    <Page header={<PageHeader title={word('title')} line={word('line')} crumbs={[{ label: lang === 'sw' ? 'Jifunze' : 'Learn', href: '/learn' }, { label: word('title'), href: '/learn/quiz' }]} />}>
      <div className={styles.quizPage}>
        <Box title={word(round?.topic ?? 'today')} meta={round?.topic ? word(`${round.topic}Line`) : word('daily')}
          foot={<div className={styles.quizFoot}>
            <span>{word('soFar', { score })}</span>
            {round && (round.done || round.answers.length > 0) && <LinkButton onClick={share}>{word('share')}</LinkButton>}
            {shareFailed && <p role='alert'>{word('shareFailed')}</p>}
          </div>}>
          {body}
        </Box>
        <Box title={word('pick')}>
          <ul className={styles.topics}>
            {quizCategories.map(category => {
              const topic = category.id as Topic;
              const questions = forTopic(category);
              return (
                <li key={topic}>
                  <div>
                    <LinkButton disabled={!questions.length} onClick={() => go({ topic, questions, index: 0, answers: [], done: false })}>{word(topic)}</LinkButton>
                    <span>{word(`${topic}Line`)}</span>
                  </div>
                  <span>{word(questions.length === 1 ? 'countOne' : 'count', { count: questions.length })}</span>
                </li>
              );
            })}
          </ul>
          <div className={styles.hard}>
            <p>{word('hard')}</p>
            <Choices label={word('hard')} value={hard} onChange={setHard} options={HARD.map(([value, key]) => ({ value, label: word(key) }))} />
          </div>
        </Box>
      </div>
    </Page>
  );
}
