'use client';

import { Key, reportHref, TapedNote, TornNote, type SourceProps } from '@/components/kit';
import Guide from '@/components/learn/Guide';
import LawSource from '@/components/learn/LawSource';
import { CountyShares } from '@/components/learn/LearnPictures';
import styles from '@/components/learn/learn.module.css';
import { BUDGET, COUNTY_REPORT, NAIROBI } from '@/data/learnFigures';
import { useLang } from '@/lib/i18n/LangProvider';
import { AUDITOR_GUIDE } from '@/lib/i18n/messages/auditorGuide';
import { BUDGET_GUIDE } from '@/lib/i18n/messages/budgetGuide';
import { COUNTY_GUIDE as WORDS } from '@/lib/i18n/messages/countyMoneyGuide';

const NOTE = { wide: { width: 712, height: 84 }, phone: { width: 326, height: 68 } };
const billion = (kes: number) => (kes / 1e9).toFixed(1);

export default function CountyMoneyGuide({ step }: { step?: string }) {
  const { lang } = useLang();
  const word = (key: Exclude<keyof typeof WORDS, 'metadata'>) => WORDS[key][lang];
  const joined = (first: number, word: 'and' | 'to', last: number) =>
    `${first} ${lang === 'sw' ? { and: 'na', to: 'hadi' }[word] : word} ${last}`;
  const controller = (first: number, join: 'and' | 'to', last: number): SourceProps => ({
    publisher: word('controller'), page: joined(first, join, last), detail: COUNTY_REPORT.year, href: reportHref(COUNTY_REPORT.url, first),
  });

  const parts = [
    { label: word('fromTaxes'), kes: NAIROBI.equitableShare, tone: 'green' },
    { label: word('extra'), kes: NAIROBI.extra, tone: 'greenPale' },
    { label: word('raised'), kes: NAIROBI.raised, tone: 'greenMid' },
    { label: word('leftOver'), kes: NAIROBI.leftOver, tone: 'left' },
  ] as const;
  const partKey = parts.map(({ label, kes, tone }) => ({ label: `${label}, ${billion(kes)}`, tone }));
  const spent = Math.round((NAIROBI.spent / NAIROBI.total) * 100);
  const spentKey = [
    { label: `${word('spent')}, ${spent}`, tone: 'green' },
    { label: `${word('notSpent')}, ${100 - spent}`, tone: 'left' },
  ] as const;

  return (
    <Guide href='/learn/county-money-guide' title={word('title')} line={word('line')} open={step === 'additional' ? 'own-revenue' : step} next={{ above: BUDGET_GUIDE.next[lang], title: AUDITOR_GUIDE.title[lang], href: '/learn/auditor-general-guide' }}
      steps={[
        {
          id: 'national-share', title: word('shareTitle'), figure: word('shareFigure'), caption: word('shareCaption'), text: [word('shareText')],
          picture: <TornNote pieces={[{ share: 1, text: String(BUDGET.equitableShare), tone: 'green' }]} label={word('sharePicture')} {...NOTE} />,
          link: { href: '/budget', label: word('shareLink') },
          sources: [<LawSource key='law' page={122} article={203} />,
            { publisher: BUDGET_GUIDE.treasury[lang], page: BUDGET.source.page, href: reportHref(BUDGET.source.url, BUDGET.source.page) }],
        },
        {
          id: 'county-allocation', title: word('splitTitle'), figure: word('splitFigure'), caption: word('splitCaption'), text: [word('splitText')],
          picture: <CountyShares />,
          link: { href: '/counties', label: word('splitLink') },
          sources: [<LawSource key='law' page={129} article={218} />, controller(59, 'to', 912)],
        },
        {
          id: 'own-revenue', title: word('raiseTitle'), figure: word('raiseFigure'), caption: word('raiseCaption'), text: [word('raiseText')],
          picture: <div className={styles.picture}>
            <TapedNote pieces={parts.map(({ kes, tone }) => ({ share: kes, text: billion(kes), tone }))} label={partKey.map(part => part.label).join('. ')} {...NOTE} />
            <Key items={partKey} />
          </div>,
          link: { href: '/counties/nairobi?tab=budget', label: word('raiseLink') },
          sources: [controller(600, 'and', 601)],
        },
        {
          id: 'spending', title: word('spendTitle'), figure: word('spendFigure'), caption: word('spendCaption'), text: [word('spendText')],
          picture: <div className={styles.picture}>
            <TornNote pieces={[{ share: spent, text: String(spent), tone: 'green' }, { share: 100 - spent, text: String(100 - spent), tone: 'left' }]}
              label={spentKey.map(part => part.label).join('. ')} {...NOTE} />
            <Key items={spentKey} />
          </div>,
          link: { href: '/counties/nairobi?tab=budget', label: word('spendLink') },
          sources: [controller(600, 'to', 605)],
        },
      ]} />
  );
}
