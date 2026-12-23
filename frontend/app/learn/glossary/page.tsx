import SimpleWords from '@/components/learn/SimpleWords';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Words made simple',
  description: 'What the words in Kenya’s budget, debt and audit reports mean, in everyday words.',
};

export default function WordsPage() {
  return <SimpleWords />;
}
