'use client';

import Quiz from '@/components/learn/Quiz';
import { quizDebtQuestion } from '@/components/learn/quizDebtQuestion';
import { useLang } from '@/lib/i18n/LangProvider';
import { useFiscalSummary } from '@/lib/react-query/useFiscal';

export default function LiveQuiz() {
  const { lang } = useLang();
  const { data } = useFiscalSummary();
  return <Quiz liveQuestion={quizDebtQuestion(data?.current, lang)} />;
}
