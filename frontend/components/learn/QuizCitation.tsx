import { SourceLine, TextLink } from '@/components/kit';
import type { QuizQuestion } from '@/data/quizData';
import { useLang } from '@/lib/i18n/LangProvider';
import { learnCopy } from '@/lib/i18n/messages/learn';
import LawSource from './LawSource';
import { quizReferences } from './quizReferences';

/** Where the answer comes from. */
export default function QuizCitation({ question }: { question: QuizQuestion }) {
  const { lang } = useLang();
  if (question.sourceUrl) return <>
    <SourceLine publisher={learnCopy(lang, 'quizDebtSource')} href={question.sourceUrl} />
    <TextLink href='/debt'>{learnCopy(lang, 'quizDebtSeePage')}</TextLink>
  </>;
  return <>{quizReferences.get(question.id)?.map(reference => 'href' in reference
    ? <SourceLine key={reference.href} publisher={reference.label} href={reference.href} />
    : <LawSource key={JSON.stringify(reference)} {...reference} />)}</>;
}
