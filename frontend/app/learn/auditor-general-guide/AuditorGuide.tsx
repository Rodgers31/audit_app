'use client';

import { reportHref, VerdictFile, type Verdict } from '@/components/kit';
import Guide from '@/components/learn/Guide';
import LawSource from '@/components/learn/LawSource';
import { EightYears, Months } from '@/components/learn/LearnPictures';
import styles from '@/components/learn/learn.module.css';
import { VERDICT_COUNTS } from '@/data/learnFigures';
import { useLang } from '@/lib/i18n/LangProvider';
import { AUDITOR_GUIDE as WORDS } from '@/lib/i18n/messages/auditorGuide';
import { BUDGET_GUIDE } from '@/lib/i18n/messages/budgetGuide';
import { learnHome } from '@/lib/i18n/messages/learnHome';

export default function AuditorGuide({ step }: { step?: string }) {
  const { lang } = useLang();
  const word = (key: Exclude<keyof typeof WORDS, 'metadata'>) => WORDS[key][lang];
  const files: { verdict: Verdict; name: string }[] = [
    { verdict: 'clean', name: 'Makueni' },
    { verdict: 'parts', name: 'Nairobi' },
    { verdict: 'wrong', name: 'Tana River' },
    { verdict: 'unjudged', name: word('noCounty') },
  ];
  const howMany = (count: number) => count === 0 ? word('verdictNone') : count === 1 ? word('verdictOne') : word('verdictMany').replace('{count}', String(count));

  return (
    <Guide href='/learn/auditor-general-guide' title={word('title')} line={word('line')} open={step} next={{ above: word('finished'), title: word('quiz'), href: '/learn/quiz' }}
      steps={[
        {
          id: 'office', title: word('officeTitle'), figure: word('officeFigure'), caption: word('officeCaption'), text: [word('officeText')],
          picture: <EightYears label={word('officePicture')} />,
          link: { href: '/learn?article=229#constitution-book', label: word('officeLink') }, sources: [<LawSource key='law' page={135} article={229} />],
        },
        {
          id: 'reporting', title: word('reportTitle'), figure: word('reportFigure'), caption: word('reportCaption'), text: [word('reportText')],
          picture: <Months who='auditor' label={word('reportPicture')} />,
          link: { href: '/audits', label: word('reportLink') }, sources: [<LawSource key='law' page={135} article={229} />],
        },
        {
          id: 'opinion', title: word('verdictTitle'), figure: word('verdictFigure'), caption: word('verdictCaption'), text: [word('verdictText')],
          picture: <ul className={styles.verdicts}>
            {files.map(({ verdict, name }) => (
              <li key={verdict}>
                <VerdictFile verdict={verdict} above={learnHome(lang, 'accountsOf')} name={name} year={VERDICT_COUNTS.year} size='small' />
                <b>{howMany(VERDICT_COUNTS[verdict])}</b>
              </li>
            ))}
          </ul>,
          link: { href: '/counties', label: word('verdictLink') },
          sources: [{ publisher: BUDGET_GUIDE.auditor[lang], page: lang === 'sw' ? '685 hadi 687' : '685 to 687', detail: VERDICT_COUNTS.year, href: reportHref(VERDICT_COUNTS.source.url, VERDICT_COUNTS.source.page) }],
        },
        {
          id: 'action', title: word('actTitle'), figure: word('actFigure'), caption: word('actCaption'), text: [word('actText')],
          picture: <Months who='leaders' label={word('actPicture')} />,
          link: { href: '/learn/government', label: word('actLink') }, sources: [<LawSource key='law' page={136} article={229} />],
        },
      ]} />
  );
}
