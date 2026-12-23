import type { Lang } from '../messages';
import { say } from './learnHome';

const QUIZ = {
  title: say('Test what you know', 'Pima unachojua'),
  line: say('Every answer shows where it comes from.', 'Kila jibu linaonyesha linakotoka.'),
  today: say('Today’s questions', 'Maswali ya leo'),
  daily: say('New ones every day', 'Mapya kila siku'),
  position: say('Question {current} of {total}', 'Swali la {current} kati ya {total}'),
  answers: say('Answers', 'Majibu'),
  wrong: say('Not this one', 'Si hili'),
  right: say('Right', 'Sahihi'),
  rightAnswer: say('The answer is {answer}.', 'Jibu ni {answer}.'),
  next: say('Next question', 'Swali linalofuata'),
  finish: say('See your score', 'Ona alama zako'),
  soFar: say('You have {score} right so far.', 'Umepata {score} sahihi hadi sasa.'),
  result: say('You got {score} of {total} right.', 'Umepata {score} kati ya {total}.'),
  comeBack: say('New questions come tomorrow.', 'Maswali mapya yanakuja kesho.'),
  again: say('Play again', 'Jibu tena'),
  backToday: say('Go to today’s questions', 'Nenda kwenye maswali ya leo'),
  share: say('Share your score', 'Shiriki alama zako'),
  shareCard: say('I got {score} of {total} right on Kenya’s Constitution and public money', 'Nilipata {score} kati ya {total} kuhusu Katiba na fedha za umma za Kenya'),
  shareFailed: say('The picture could not be shared.', 'Haikuwezekana kushiriki picha.'),
  pick: say('Pick a topic', 'Chagua mada'),
  count: say('{count} questions', 'Maswali {count}'),
  countOne: say('1 question', 'Swali 1'),
  hard: say('How hard?', 'Ugumu gani?'),
  all: say('Any', 'Wowote'),
  easy: say('Easy', 'Rahisi'),
  medium: say('Medium', 'Wastani'),
  hardest: say('Hard', 'Magumu'),
  constitution: say('The Constitution', 'Katiba'),
  constitutionLine: say('What it says and why', 'Inasema nini na kwa nini'),
  government: say('How government works', 'Jinsi serikali inavyofanya kazi'),
  governmentLine: say('Who makes, runs and judges', 'Nani hutunga, huendesha na huamua'),
  devolution: say('Counties', 'Kaunti'),
  devolutionLine: say('What they do and get', 'Zinafanya nini na zinapata nini'),
  finance: say('Public money', 'Fedha za umma'),
  financeLine: say('Taxes, budgets and debt', 'Kodi, bajeti na deni'),
  rights: say('Your rights', 'Haki zako'),
  rightsLine: say('What the State owes you', 'Serikali inakuwajibikia nini'),
  accountability: say('Holding leaders to account', 'Kuwawajibisha viongozi'),
  accountabilityLine: say('Audits and other checks', 'Ukaguzi na njia nyingine'),
};

export type QuizWord = keyof typeof QUIZ;

export function quizWord(lang: Lang, key: QuizWord, values: Record<string, string | number> = {}): string {
  return Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), QUIZ[key][lang]);
}
