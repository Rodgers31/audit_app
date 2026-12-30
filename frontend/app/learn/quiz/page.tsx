import type { Metadata } from 'next';
import LiveQuiz from './LiveQuiz';

export const metadata: Metadata = {
  title: 'Test what you know',
  description: 'Four new questions every day about Kenya’s Constitution, government and public money. Every answer shows where it comes from.',
};

export default function QuizPage() {
  return <LiveQuiz />;
}
