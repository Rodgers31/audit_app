import WhoDoesWhat from '@/components/learn/WhoDoesWhat';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Who does what',
  description: 'Which part of Kenya’s government must fix a problem, who to ask next, and how public money gets from plan to spending.',
};

export default function WhoDoesWhatPage() {
  return <WhoDoesWhat />;
}
