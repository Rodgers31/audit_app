import type { Metadata } from 'next';
import LearnPageClient from './LearnPageClient';

export const metadata: Metadata = {
  title: 'Learn',
  description: 'Read all 264 articles of the Constitution of Kenya, in the official text and in plain words. Then see how public money works, in three short guides.',
};

export default function LearnPage() {
  return <LearnPageClient />;
}
