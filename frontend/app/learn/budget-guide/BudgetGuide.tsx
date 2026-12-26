'use client';

import { Key, reportHref, TapedNote, TornNote, VerdictFile, type SourceProps, type Tone } from '@/components/kit';
import Guide from '@/components/learn/Guide';
import styles from '@/components/learn/learn.module.css';
import { BUDGET, DEBT, OF_100, VERDICT_COUNTS } from '@/data/learnFigures';
import { useLang } from '@/lib/i18n/LangProvider';
import { BUDGET_GUIDE as WORDS } from '@/lib/i18n/messages/budgetGuide';
import { COUNTY_GUIDE } from '@/lib/i18n/messages/countyMoneyGuide';
import { learnHome } from '@/lib/i18n/messages/learnHome';

type Word = keyof typeof WORDS;
const NOTE = { wide: { width: 712, height: 84 }, phone: { width: 326, height: 68 } };

export default function BudgetGuide({ step }: { step?: string }) {
  const { lang } = useLang();
  const word = (key: Exclude<Word, 'metadata'>) => WORDS[key][lang];
  const treasury: SourceProps = { publisher: word('treasury'), page: BUDGET.source.page, href: reportHref(BUDGET.source.url, BUDGET.source.page) };

  /** One note and the key under it, from the same pieces, so the two can't disagree. */
  function note(kind: 'torn' | 'taped', pieces: { word: Exclude<Word, 'metadata'>; share: number; tone: Tone }[], gap?: { word: 'missing'; share: number }) {
    const items = [...pieces.map(piece => ({ label: `${word(piece.word)}, ${piece.share}`, tone: piece.tone as Tone | undefined, dashed: false })),
      ...(gap ? [{ label: `${word(gap.word)}, ${gap.share}`, tone: undefined, dashed: true }] : [])];
    const label = items.map(item => item.label).join('. ');
    const drawn = pieces.map(({ share, tone }) => ({ share, tone, text: String(share) }));
    return <div className={styles.picture}>
      {kind === 'torn'
        ? <TornNote pieces={drawn} label={label} {...NOTE} />
        : <TapedNote pieces={drawn} gap={gap && { share: gap.share, text: String(gap.share) }} label={label} {...NOTE} />}
      <Key items={items} />
    </div>;
  }

  const { out, in: into } = OF_100;
  const income = [
    { word: 'taxes', share: into.tax, tone: 'green' },
    { word: 'fees', share: into.ministryFees, tone: 'greenMid' },
    { word: 'other', share: into.other, tone: 'greenPale' },
  ] satisfies { word: Word; share: number; tone: Tone }[];

  return (
    <Guide href='/learn/budget-guide' title={word('title')} line={word('line')} open={step} next={{ above: word('next'), title: COUNTY_GUIDE.title[lang], href: '/learn/county-money-guide' }}
      steps={[
        {
          id: 'spending', title: word('spendTitle'), figure: word('spendFigure'), caption: word('spendCaption'), text: [word('spendText')],
          picture: note('torn', [
            { word: 'interest', share: out.interest, tone: 'red' },
            { word: 'running', share: out.running, tone: 'green' },
            { word: 'development', share: out.development, tone: 'greenMid' },
            { word: 'counties', share: out.counties, tone: 'greenPale' },
          ]),
          link: { href: '/budget', label: word('spendLink') }, sources: [treasury],
        },
        {
          id: 'revenue', title: word('taxTitle'), figure: word('taxFigure'), caption: word('taxCaption'), text: [word('taxText')],
          picture: note('taped', income, { word: 'missing', share: into.missing }),
          link: { href: '/budget', label: word('taxLink') }, sources: [treasury],
        },
        {
          id: 'financing', title: word('borrowTitle'), figure: word('borrowFigure'), caption: word('borrowCaption'), text: [word('borrowText')],
          picture: note('taped', [...income, { word: 'borrowing', share: into.missing, tone: 'red' }]),
          link: { href: '/debt', label: word('borrowLink') },
          sources: [treasury, { publisher: word('bulletin'), page: DEBT.source.page, detail: word('bulletinDate'), href: reportHref(DEBT.source.url, DEBT.source.page) }],
        },
        {
          id: 'counties', title: word('countyTitle'), figure: word('countyFigure'), caption: word('countyCaption'), text: [word('countyText')],
          picture: note('torn', [
            { word: 'stays', share: 100 - out.counties, tone: 'left' },
            { word: 'toCounties', share: out.counties, tone: 'green' },
          ]),
          link: { href: '/counties', label: word('countyLink') }, sources: [treasury],
        },
        {
          id: 'audit', title: word('auditTitle'), text: [word('auditText'), word('auditWait')],
          picture: <div className={styles.files}>
            <VerdictFile verdict='clean' above={learnHome(lang, 'accountsOf')} name='Makueni' year={VERDICT_COUNTS.year} size='small' />
            <VerdictFile verdict='wrong' above={learnHome(lang, 'accountsOf')} name='Tana River' year={VERDICT_COUNTS.year} size='small' />
          </div>,
          link: { href: '/audits', label: word('auditLink') },
          sources: [{ publisher: word('auditor'), page: lang === 'sw' ? '685 hadi 687' : '685 to 687', detail: VERDICT_COUNTS.year, href: reportHref(VERDICT_COUNTS.source.url, VERDICT_COUNTS.source.page) }],
        },
      ]} />
  );
}
