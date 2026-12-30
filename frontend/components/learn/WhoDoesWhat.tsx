'use client';

import { Box, Button, ButtonLink, Page, PageHeader, TextLink, TornNote } from '@/components/kit';
import { ACTIONS, BRANCHES, JOBS, PROBLEMS, STEPS, type Problem } from '@/data/whoDoesWhat';
import { useLang } from '@/lib/i18n/LangProvider';
import { whoWord, type WhoWord } from '@/lib/i18n/messages/government';
import { learnHome } from '@/lib/i18n/messages/learnHome';
import { useState } from 'react';
import Envelope from './Envelope';
import LawSource, { articleHref } from './LawSource';
import styles from './learn.module.css';

const FIRST = 6;
const DISPLAY = { fontFamily: "var(--font-audit-display), 'Arial Narrow', sans-serif", fontWeight: 700 };

const Hundred = ({ fill }: { fill: string }) => <>
  <rect x='5' y='17' width='140' height='58' rx='3' fill={fill} />
  <rect x='10' y='22' width='130' height='48' rx='2' fill='none' stroke='#fff' strokeOpacity='.5' />
  <text x='75' y='55' textAnchor='middle' fill='#fff' style={{ ...DISPLAY, fontSize: 28 }}>100</text>
</>;

/** The note at each step: planned, approved, released, torn up to spend, and checked. */
function StepPicture({ step, approved, checked }: { step: number; approved: string; checked: string }) {
  if (step === 3) return <div aria-hidden='true'><TornNote label='' wide={{ width: 156, height: 56 }} phone={{ width: 156, height: 56 }}
    pieces={[{ share: 25, tone: 'green' }, { share: 48, tone: 'green' }, { share: 27, tone: 'green' }]} /></div>;
  return (
    <svg viewBox='0 0 150 84' aria-hidden='true'>
      {step === 0 && <>
        <rect x='6' y='18' width='138' height='56' rx='3' fill='var(--kit-paper)' stroke='var(--kit-dash)' strokeWidth='1.8' strokeDasharray='6 5' />
        <text x='75' y='55' textAnchor='middle' fill='#8B8472' style={{ ...DISPLAY, fontSize: 28 }}>100</text>
      </>}
      {step === 1 && <>
        <rect x='5' y='17' width='140' height='58' rx='3' fill='var(--kit-green-pale)' />
        <rect x='10' y='22' width='130' height='48' rx='2' fill='none' stroke='#fff' strokeOpacity='.5' />
        <g transform='rotate(-8 75 46)'>
          <rect x='19' y='30' width='112' height='32' rx='3' fill='#FFFEFA' stroke='#174A34' strokeWidth='2.4' />
          <text x='75' y='53' textAnchor='middle' fill='#174A34' style={{ ...DISPLAY, fontSize: approved.length > 10 ? 18 : 21 }}>{approved}</text>
        </g>
      </>}
      {step === 2 && <Hundred fill='var(--kit-green)' />}
      {step === 4 && <>
        <rect x='40' y='4' width='62' height='76' rx='2' fill='var(--kit-paper-back)' stroke='var(--kit-paper-line)' transform='rotate(4 75 44)' />
        <rect x='42' y='4' width='62' height='76' rx='2' fill='var(--kit-paper)' stroke='var(--kit-paper-line)' />
        <path d='M50 16h44M50 24h36M50 32h46' stroke='var(--kit-paper-line)' strokeWidth='4' />
        {/* Wider than the paper, so the word stays readable on a phone. */}
        <g transform='rotate(-8 73 57)'>
          <rect x={checked.length > 8 ? 23 : 36} y='43' width={checked.length > 8 ? 100 : 74} height='27' rx='2' fill='#FFFEFA' stroke='#174A34' strokeWidth='2' />
          <text x='73' y='63' textAnchor='middle' fill='#174A34' style={{ ...DISPLAY, fontSize: 18 }}>{checked}</text>
        </g>
      </>}
    </svg>
  );
}

function Answer({ problem }: { problem: Problem }) {
  const { lang } = useLang();
  const word = (key: WhoWord, values?: Record<string, string | number>) => whoWord(lang, key, values);
  const { level, words, page, item } = problem;
  const lines = [problem.office[0][lang], problem.office[1][lang]] as const;
  const name = lines.join(' ');
  return (
    <div className={styles.answer}>
      <h3>{word(level)}</h3>
      <Envelope to={name} lines={lines} label={word('envelope', { name })} prefix={word('to')} stamp={word(`${level}Stamp`)} national={level === 'national'} />
      <p>{word(`${level}Listed`, { words })}</p>
      <p>{word(`${level}Next`)}</p>
      <div>
        <LawSource page={page} schedule={`${word('fourth')}, ${word('part', { part: level === 'county' ? 2 : 1, item })}`} />
        {level === 'county' ? <LawSource page={111} article={185} /> : <LawSource page={58} article={95} />}
      </div>
      <div>{level === 'county'
        ? <ButtonLink href='/counties'>{word('countySpends')}</ButtonLink>
        : <ButtonLink href='/budget'>{word('ministriesSpend')}</ButtonLink>}</div>
    </div>
  );
}

function WhoseJob() {
  const { lang } = useLang();
  const [picked, setPicked] = useState<string>(PROBLEMS[0]!.id);
  const [all, setAll] = useState(false);
  const rest = PROBLEMS.length - FIRST;
  return (
    <Box flush title={whoWord(lang, 'whose')} line={whoWord(lang, 'whoseLine')} foot={whoWord(lang, 'names')}>
      {/* On a wide screen the answer sits beside the list. On a phone it opens under its problem. */}
      <ul className={styles.problems}>
        {PROBLEMS.map((problem, index) => {
          const open = problem.id === picked;
          return (
            <li key={problem.id} data-later={index >= FIRST && !all ? '' : undefined}>
              <button type='button' aria-expanded={open} aria-controls={`answer-${problem.id}`}
                onClick={() => setPicked(problem.id)}>{problem.problem[lang]}</button>
              <div id={`answer-${problem.id}`} hidden={!open}>{open && <Answer problem={problem} />}</div>
            </li>
          );
        })}
        {!all && <li className={styles.phoneOnly}><Button onClick={() => setAll(true)}>{whoWord(lang, 'more', { count: rest })}</Button></li>}
      </ul>
    </Box>
  );
}

export default function WhoDoesWhat() {
  const { lang } = useLang();
  const word = (key: WhoWord) => whoWord(lang, key);
  return (
    <Page header={<PageHeader title={word('title')} line={word('line')} crumbs={[{ label: lang === 'sw' ? 'Jifunze' : 'Learn', href: '/learn' }, { label: word('title'), href: '/learn/government' }]} />}>
      <WhoseJob />

      <Box title={word('path')} line={word('pathLine')}>
        <ol className={styles.path}>
          {STEPS.map((step, index) => (
            <li key={step.title.en}>
              <div><StepPicture step={index} approved={word('approved')} checked={word('checked')} /></div>
              <div>
                <h3>{index + 1}. {step.title[lang]}</h3>
                <p>{step.line[lang]}</p>
                {step.law ? <LawSource {...step.law} /> : <TextLink href='/budget'>{word('eachMinistry')}</TextLink>}
              </div>
            </li>
          ))}
        </ol>
      </Box>

      <div className={styles.jobs}>
        {(['county', 'national'] as const).map(level => (
          <Box key={level} title={word(`${level}Does`)} foot={<LawSource page={JOBS[level].pages[0]} to={JOBS[level].pages[1]} schedule={word('fourth')} />}>
            <ul>{JOBS[level].items.map(item => <li key={item.en}>{item[lang]}</li>)}</ul>
          </Box>
        ))}
      </div>

      <Box title={word('branches')}>
        <div className={styles.more}>
          {BRANCHES.map(({ article, title, line }) => (
            <div key={article}>
              <h3>{title[lang]}</h3>
              <p>{line[lang]}</p>
              <TextLink href={articleHref(article)}>{learnHome(lang, 'readArticle', { number: article })}</TextLink>
            </div>
          ))}
        </div>
      </Box>

      <Box title={word('youCan')}>
        <ul className={styles.actions}>
          {ACTIONS.map(action => (
            <li key={action.title.en}>
              <div><h3>{action.title[lang]}</h3><p>{action.line[lang]}</p></div>
              {'law' in action ? <LawSource {...action.law} /> : <TextLink href={action.link.href}>{action.link.label[lang]}</TextLink>}
            </li>
          ))}
        </ul>
      </Box>
    </Page>
  );
}
